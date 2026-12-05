import type { Db } from "../../db/connection.js";
import type { DirectoryUser } from "../../ports/google-directory.js";
import {
  attachDirectoryId,
  findByDirectoryId,
  findByEmail,
  getPerson,
  insertPerson,
  listPeople,
  setActive,
  updateDirectoryFields,
  type Person,
} from "../registry/people.js";

export interface SyncCounts {
  created: number;
  updated: number;
  deactivated: number;
  reactivated: number;
  unchanged: number;
}

export interface ReconcileHooks {
  /** Called after each person is handled, with a running count from 1. A test throws from it to fail mid-apply. */
  afterStep?(n: number): void;
  /** Emails of people a sync must not deactivate for being absent from the snapshot (the first Admin). */
  keepActiveEmails?: string[];
}

/** Thrown inside the transaction, so the whole sync rolls back. The message is plain text for the Admin. */
export class ReconcileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReconcileError";
  }
}

export const CONFLICT_MESSAGE = "The directory contains conflicting email addresses";

interface Entry {
  user: DirectoryUser;
  person: Person | undefined;
  active: boolean;
}

/**
 * Makes the registry match a COMPLETE directory snapshot, in one transaction. The caller must have read every
 * page successfully and checked the snapshot is not empty: this function trusts that and deactivates people
 * who are missing from it. Only registry service functions write to `people`.
 */
export function reconcile(db: Db, snapshot: DirectoryUser[], now: string, hooks: ReconcileHooks = {}): SyncCounts {
  const run = db.transaction((): SyncCounts => {
    const counts: SyncCounts = { created: 0, updated: 0, deactivated: 0, reactivated: 0, unchanged: 0 };
    let step = 0;
    const done = () => hooks.afterStep?.(++step);

    // One entry per directory ID (a repeated ID keeps its last appearance).
    const byId = new Map<string, DirectoryUser>();
    for (const u of snapshot) byId.set(String(u.id), { ...u, id: String(u.id), primaryEmail: u.primaryEmail.trim() });

    // Resolve each directory user to a record: by directory ID first (D-17), then by email for a record that has
    // no directory ID yet (the first Admin, AC-3.11). The sign-in subject is never used here.
    const entries: Entry[] = [];
    for (const user of byId.values()) {
      let person = findByDirectoryId(db, user.id);
      if (!person) {
        const byEmail = findByEmail(db, user.primaryEmail);
        if (byEmail && byEmail.googleId === null) {
          attachDirectoryId(db, byEmail.id, user.id, now);
          person = getPerson(db, byEmail.id);
        }
      }
      entries.push({ user, person, active: !user.suspended && !user.archived });
    }

    // Phase A: every deactivation first, so no active email is still held when a newcomer needs it.
    for (const e of entries) {
      if (e.active || !e.person || !e.person.active) continue;
      setActive(db, e.person.id, false, e.user.suspended ? "suspended" : "archived", now);
      counts.deactivated++;
      done();
    }
    const keep = new Set((hooks.keepActiveEmails ?? []).map((m) => m.trim().toLowerCase()));
    const claimedEmails = new Set(entries.filter((e) => e.active).map((e) => e.user.primaryEmail.toLowerCase()));
    for (const p of listPeople(db)) {
      if (!p.active || p.googleId === null || byId.has(p.googleId) || keep.has(p.email.toLowerCase())) continue;
      setActive(db, p.id, false, claimedEmails.has(p.email.toLowerCase()) ? "email_reused" : "deleted", now);
      counts.deactivated++;
      done();
    }

    // Phase B: bring fields, activity and newcomers in line. An entry waits while another active record holds its
    // email (a swap that unwinds in order); if a pass makes no progress the emails conflict and everything rolls back.
    let pending = entries;
    while (pending.length > 0) {
      const waiting: Entry[] = [];
      for (const e of pending) {
        if (!e.active) {
          if (e.person) {
            // Flagged and already inactive, or just deactivated above: only keep the fields current.
            if (updateDirectoryFields(db, e.person.id, { email: e.user.primaryEmail, displayName: e.user.fullName }, now)) counts.updated++;
            else if (e.person.active === false) counts.unchanged++;
          } else counts.unchanged++;
          done();
          continue;
        }
        const holder = findByEmail(db, e.user.primaryEmail, { activeOnly: true });
        if (holder && holder.id !== e.person?.id) {
          waiting.push(e);
          continue;
        }
        if (e.person) {
          const wrote = updateDirectoryFields(db, e.person.id, { email: e.user.primaryEmail, displayName: e.user.fullName }, now);
          const current = getPerson(db, e.person.id) as Person;
          let reactivated = false;
          if (!current.active) {
            setActive(db, current.id, true, null, now);
            counts.reactivated++;
            reactivated = true;
          }
          if (wrote) counts.updated++;
          if (!wrote && !reactivated) counts.unchanged++;
        } else {
          insertPerson(db, { email: e.user.primaryEmail, displayName: e.user.fullName, googleId: e.user.id }, now);
          counts.created++;
        }
        done();
      }
      if (waiting.length === pending.length) throw new ReconcileError(CONFLICT_MESSAGE);
      pending = waiting;
    }
    return counts;
  });
  return run();
}
