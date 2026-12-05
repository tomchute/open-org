import type { Db } from "../../db/connection.js";
import type { Logger } from "../../log.js";
import type { Clock } from "../../ports/clock.js";
import type { DirectoryUser } from "../../ports/google-directory.js";
import { DirectoryError, type Ports } from "../../ports/index.js";
import { reconcile, ReconcileError, type SyncCounts } from "./reconcile.js";

export type SyncResult = { ok: true; counts: SyncCounts } | { ok: false; reason: string };

export interface SyncDeps {
  db: Db;
  ports: Pick<Ports, "googleDirectory">;
  clock: Clock;
  log: Logger;
  /** Never deactivated by a sync that does not list them. */
  firstAdminEmail?: string;
}

export const JOB = "directory-sync";
export const MAX_PAGES = 100;

export const REASONS = {
  auth: "Google refused the directory request. Check the service account's domain-wide delegation and the delegated admin email.",
  unreachable: "Cannot reach Google from this server.",
  unknown: "Google returned an unexpected answer.",
  unfinished: "The directory read did not finish",
  empty: "The directory returned no users; nothing was changed",
  noneActive: "The directory returned no active users; nothing was changed",
  apply: "The sync could not be applied; nothing was changed",
} as const;

/** One in-flight run per database: the schedule and "Sync now" both come through here (AC-3.7). */
const inFlight = new WeakMap<Db, Promise<SyncResult>>();

export function runSync(deps: SyncDeps): Promise<SyncResult> {
  const running = inFlight.get(deps.db);
  if (running) return running;
  const promise = doSync(deps).finally(() => {
    inFlight.delete(deps.db);
  });
  inFlight.set(deps.db, promise);
  return promise;
}

function recordAttempt(db: Db, at: string): void {
  db.prepare(
    `INSERT INTO job_runs (job, last_attempt_at) VALUES (?, ?)
     ON CONFLICT (job) DO UPDATE SET last_attempt_at = excluded.last_attempt_at`,
  ).run(JOB, at);
}

function recordFailure(db: Db, reason: string): void {
  db.prepare("UPDATE job_runs SET last_status = 'failed', last_message = ? WHERE job = ?").run(reason, JOB);
}

function recordSuccess(db: Db, at: string, message: string): void {
  db.prepare("UPDATE job_runs SET last_status = 'ok', last_success_at = ?, last_message = ? WHERE job = ?").run(at, message, JOB);
}

function summary(c: SyncCounts): string {
  const total = c.created + c.updated + c.reactivated + c.unchanged;
  return `Synced ${total} people: ${c.created} new, ${c.updated} updated, ${c.deactivated} deactivated, ${c.reactivated} reactivated.`;
}

/** Reads every page. Nothing touches the registry until this returns a complete list. */
async function readDirectory(ports: SyncDeps["ports"]): Promise<DirectoryUser[]> {
  const users: DirectoryUser[] = [];
  const seenTokens = new Set<string>();
  let pageToken: string | undefined;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await ports.googleDirectory.listUsersPage(pageToken === undefined ? {} : { pageToken });
    users.push(...result.users);
    if (result.nextPageToken === undefined || result.nextPageToken === "") return users;
    if (seenTokens.has(result.nextPageToken)) break; // the directory is repeating itself
    seenTokens.add(result.nextPageToken);
    pageToken = result.nextPageToken;
  }
  throw new ReconcileError(REASONS.unfinished);
}

function reasonFor(err: unknown): string {
  if (err instanceof DirectoryError) return REASONS[err.kind];
  if (err instanceof ReconcileError) return err.message;
  return REASONS.unknown;
}

async function doSync(deps: SyncDeps): Promise<SyncResult> {
  const { db, log } = deps;
  const stamp = () => deps.clock.now().toISOString();
  const fail = (reason: string): SyncResult => {
    try {
      recordFailure(db, reason);
    } catch {
      // The reason is still returned and logged.
    }
    log.error("Directory sync failed", { reason });
    return { ok: false, reason };
  };

  try {
    recordAttempt(db, stamp());
  } catch {
    return { ok: false, reason: REASONS.apply };
  }

  let snapshot: DirectoryUser[];
  try {
    snapshot = await readDirectory(deps.ports);
  } catch (err) {
    return fail(reasonFor(err));
  }
  if (snapshot.length === 0) return fail(REASONS.empty);
  if (!snapshot.some((u) => !u.suspended && !u.archived)) return fail(REASONS.noneActive);

  try {
    const now = stamp();
    const counts = reconcile(db, snapshot, now, {
      keepActiveEmails: deps.firstAdminEmail === undefined ? [] : [deps.firstAdminEmail],
    });
    recordSuccess(db, now, summary(counts));
    log.info("Directory sync finished", { ...counts });
    return { ok: true, counts };
  } catch (err) {
    return fail(err instanceof ReconcileError ? err.message : REASONS.apply);
  }
}
