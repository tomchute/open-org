import type { Config } from "../../config/index.js";
import type { Db } from "../../db/connection.js";
import type { Clock } from "../../ports/clock.js";
import { getDiscordStatus } from "../discord/status.js";
import { getClaudeStatus } from "../settings/claude.js";
import { getTimeZone } from "../settings/settings.js";

export interface Line {
  state: "connected" | "not_set_up" | "problem";
  message: string;
  checkedAt: string | null;
}

export interface StatusView {
  google: Line;
  discord: Line;
  claude: Line;
  lastSync: { lastSuccessAt: string | null; lastAttempt: { at: string; ok: boolean; reason?: string } | null };
  discordLinked: { linked: number; active: number };
}

interface JobRow {
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_status: string | null;
  last_message: string | null;
}

const SYNC_JOB = "directory-sync";

/** Everything the Status panel and `GET /api/status` show. Reads the database only: no port is touched. */
export function buildStatus(deps: { db: Db; config: Config; clock: Clock }): StatusView {
  const { db } = deps;
  const row = db
    .prepare("SELECT last_attempt_at, last_success_at, last_status, last_message FROM job_runs WHERE job = ?")
    .get(SYNC_JOB) as JobRow | undefined;

  const attemptAt = row?.last_attempt_at ?? null;
  const failed = row !== undefined && attemptAt !== null && row.last_status === "failed";
  const succeeded = row !== undefined && attemptAt !== null && row.last_status === "ok";

  let google: Line;
  if (failed) google = { state: "problem", message: row.last_message ?? "The last sync failed", checkedAt: attemptAt };
  else if (succeeded) google = { state: "connected", message: "Connected", checkedAt: attemptAt };
  else google = { state: "not_set_up", message: "Not synced yet", checkedAt: null };

  const lastAttempt =
    row !== undefined && attemptAt !== null && row.last_status !== null
      ? failed
        ? { at: attemptAt, ok: false, reason: row.last_message ?? "The last sync failed" }
        : { at: attemptAt, ok: succeeded }
      : null;

  const counts = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM people WHERE active = 1) AS active,
         (SELECT COUNT(*) FROM people p WHERE p.active = 1 AND EXISTS (
            SELECT 1 FROM linked_accounts l WHERE l.person_id = p.id AND l.tool = 'discord' AND l.verified = 1)) AS linked`,
    )
    .get() as { active: number; linked: number };

  return {
    google,
    discord: getDiscordStatus(db),
    claude: getClaudeStatus(db),
    lastSync: { lastSuccessAt: row?.last_success_at ?? null, lastAttempt },
    discordLinked: { linked: counts.linked, active: counts.active },
  };
}

/** A time in the configured zone, for example `2026-12-05 14:30 (Europe/London)`. Falls back to UTC on a bad zone. */
export function formatTime(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const render = (tz: string): string => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const p = (t: string): string => parts.find((x) => x.type === t)?.value ?? "";
    return `${p("year")}-${p("month")}-${p("day")} ${p("hour")}:${p("minute")} (${tz})`;
  };
  try {
    return render(timeZone);
  } catch {
    return render("UTC");
  }
}

export function statusTimeZone(db: Db): string {
  return getTimeZone(db);
}
