import { describe, expect, it } from "vitest";
import { openDatabase, type Db } from "../../db/connection.js";
import type { DirectoryUser } from "../../ports/google-directory.js";
import { makeTempDbFile, makeTestDb } from "../../../test/helpers/db.js";
import { attachSubject, findByDirectoryId, findByEmail, getPerson, insertPerson, listPeople, setRole } from "../registry/people.js";
import { linkDiscord } from "../registry/linked-accounts.js";
import { CONFLICT_MESSAGE, reconcile, ReconcileError } from "./reconcile.js";

const T0 = "2026-01-05T09:00:00.000Z";
const T1 = "2026-01-05T10:00:00.000Z";

function user(n: number, over: Partial<DirectoryUser> = {}): DirectoryUser {
  return { id: `gid-${n}`, primaryEmail: `user${n}@example.org`, fullName: `User ${n}`, suspended: false, archived: false, ...over };
}

function dump(db: Db): unknown {
  return {
    people: db.prepare("SELECT * FROM people ORDER BY id").all(),
    links: db.prepare("SELECT * FROM linked_accounts ORDER BY id").all(),
    sessions: db.prepare("SELECT * FROM sessions ORDER BY id_hash").all(),
    activity: db.prepare("SELECT * FROM activity_log ORDER BY id").all(),
  };
}

function addSession(db: Db, personId: number): void {
  db.prepare("INSERT INTO sessions (id_hash, person_id, csrf_token, created_at, last_seen_at, expires_at) VALUES (?, ?, 'c', ?, ?, ?)").run(
    `hash-${personId}`,
    personId,
    T0,
    T0,
    "2027-01-01T00:00:00.000Z",
  );
}

function activeEmailDuplicates(db: Db): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM (SELECT email FROM people WHERE active = 1 GROUP BY email HAVING COUNT(*) > 1)").get() as { n: number };
  return row.n;
}

describe("reconcile", () => {
  it("AC-3.1 a directory of 250 users yields 250 records and an identical second run creates nothing and leaves updated_at unchanged on every record", () => {
    const db = makeTestDb();
    const users = Array.from({ length: 250 }, (_, i) => user(i + 1));
    const first = reconcile(db, users, T0);
    expect(first).toEqual({ created: 250, updated: 0, deactivated: 0, reactivated: 0, unchanged: 0 });
    expect(listPeople(db)).toHaveLength(250);
    const before = dump(db);
    const second = reconcile(db, users, T1);
    expect(second).toEqual({ created: 0, updated: 0, deactivated: 0, reactivated: 0, unchanged: 250 });
    expect(dump(db)).toEqual(before);
  });

  it("AC-3.2 a new user creates exactly one Team member; a removed user and a suspended user become inactive with their record and links kept", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2), user(3)], T0);
    const gone = findByDirectoryId(db, "gid-2")!;
    const suspended = findByDirectoryId(db, "gid-3")!;
    linkDiscord(db, { personId: gone.id, discordId: "111", username: "gone" }, T0);
    addSession(db, gone.id);
    const counts = reconcile(db, [user(1), user(3, { suspended: true }), user(4)], T1);
    expect(counts).toMatchObject({ created: 1, deactivated: 2 });
    const starter = findByDirectoryId(db, "gid-4")!;
    expect(starter.role).toBe("team");
    expect(listPeople(db).filter((p) => p.email === "user4@example.org")).toHaveLength(1);
    expect(getPerson(db, gone.id)).toMatchObject({ active: false, inactiveReason: "deleted" });
    expect(getPerson(db, suspended.id)).toMatchObject({ active: false, inactiveReason: "suspended" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM linked_accounts WHERE person_id = ?").get(gone.id)).toEqual({ n: 1 });
    // An archived user is the same.
    reconcile(db, [user(1), user(3, { suspended: true }), user(4, { archived: true })], "2026-01-05T11:00:00.000Z");
    expect(findByDirectoryId(db, "gid-4")).toMatchObject({ active: false, inactiveReason: "archived" });
  });

  it("AC-3.3 an email change on the same directory ID keeps record, role and links; a reused email under a different directory ID creates a new record and marks the old one inactive, and two active records never share an email", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    const p1 = findByDirectoryId(db, "gid-1")!;
    const p2 = findByDirectoryId(db, "gid-2")!;
    setRole(db, p2.id, p1.id, "board", T0);
    linkDiscord(db, { personId: p1.id, discordId: "201", username: "u1" }, T0);

    reconcile(db, [user(1, { primaryEmail: "renamed@example.org", fullName: "Renamed" }), user(2)], T1);
    const renamed = getPerson(db, p1.id)!;
    expect(renamed).toMatchObject({ email: "renamed@example.org", displayName: "Renamed", role: "board", active: true });
    expect(db.prepare("SELECT COUNT(*) AS n FROM linked_accounts WHERE person_id = ?").get(p1.id)).toEqual({ n: 1 });

    // Person 2 is removed from the directory; a different directory ID now holds their email.
    reconcile(db, [user(1, { primaryEmail: "renamed@example.org", fullName: "Renamed" }), user(9, { primaryEmail: "user2@example.org" })], "2026-01-05T11:00:00.000Z");
    expect(getPerson(db, p2.id)).toMatchObject({ active: false, inactiveReason: "email_reused" });
    const fresh = findByDirectoryId(db, "gid-9")!;
    expect(fresh).toMatchObject({ email: "user2@example.org", role: "team", active: true });
    expect(fresh.id).not.toBe(p2.id);
    expect(activeEmailDuplicates(db)).toBe(0);
  });

  it("AC-3.3 a swap of emails between two existing people is refused whole with a plain reason", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    const before = dump(db);
    let caught: unknown;
    try {
      reconcile(db, [user(1, { primaryEmail: "user2@example.org" }), user(2, { primaryEmail: "user1@example.org" })], T1);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ReconcileError);
    expect((caught as Error).message).toBe(CONFLICT_MESSAGE);
    expect(dump(db)).toEqual(before);
  });

  it("AC-3.3 a chain of email moves that can be ordered is applied", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    reconcile(db, [user(1, { primaryEmail: "free@example.org" }), user(2, { primaryEmail: "user1@example.org" })], T1);
    expect(findByDirectoryId(db, "gid-1")?.email).toBe("free@example.org");
    expect(findByDirectoryId(db, "gid-2")?.email).toBe("user1@example.org");
  });

  it("AC-3.4 a returning user is active again with their previous role and links", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    const p = findByDirectoryId(db, "gid-2")!;
    setRole(db, findByDirectoryId(db, "gid-1")!.id, p.id, "board", T0);
    linkDiscord(db, { personId: p.id, discordId: "301", username: "u2" }, T0);
    reconcile(db, [user(1), user(2, { suspended: true })], T1);
    expect(getPerson(db, p.id)?.active).toBe(false);
    const counts = reconcile(db, [user(1), user(2)], "2026-01-05T11:00:00.000Z");
    expect(counts.reactivated).toBe(1);
    expect(getPerson(db, p.id)).toMatchObject({ active: true, role: "board", inactiveReason: null });
    expect(db.prepare("SELECT COUNT(*) AS n FROM linked_accounts WHERE person_id = ?").get(p.id)).toEqual({ n: 1 });
    expect(listPeople(db)).toHaveLength(2);
  });

  it("AC-3.4 a user absent for one run and listed again is reactivated, not duplicated", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    reconcile(db, [user(1)], T1);
    expect(findByDirectoryId(db, "gid-2")?.active).toBe(false);
    reconcile(db, [user(1), user(2)], "2026-01-05T11:00:00.000Z");
    expect(listPeople(db)).toHaveLength(2);
    expect(findByDirectoryId(db, "gid-2")?.active).toBe(true);
  });

  it("AC-3.11 a first-Admin record without a directory ID is matched by email, receives the directory ID and keeps its Admin role, and no second record exists", () => {
    const db = makeTestDb();
    const admin = insertPerson(db, { email: "First.Admin@example.org", displayName: "First", googleSub: "sub-777", role: "admin" }, T0);
    const counts = reconcile(db, [user(1, { id: "gid-admin", primaryEmail: "first.admin@example.org", fullName: "First Admin" }), user(2)], T1);
    expect(counts.created).toBe(1);
    expect(listPeople(db)).toHaveLength(2);
    expect(getPerson(db, admin.id)).toMatchObject({ googleId: "gid-admin", role: "admin", active: true, googleSub: "sub-777", displayName: "First Admin" });
  });

  it("the directory ID is matched without assuming it equals the sign-in subject", () => {
    const db = makeTestDb();
    const p = insertPerson(db, { email: "a@example.org", displayName: "A", googleId: "dir-1", googleSub: "different-sub" }, T0);
    reconcile(db, [user(1, { id: "dir-1", primaryEmail: "a2@example.org" })], T1);
    // Matched by directory ID although the stored subject differs. The subject is cleared because the address
    // changed (A-3); the old expectation that it stayed was the behaviour A-3 reports as a defect.
    expect(getPerson(db, p.id)).toMatchObject({ email: "a2@example.org", googleSub: null, googleId: "dir-1" });
    expect(listPeople(db)).toHaveLength(1);
  });

  it("AC-1.5 a failure thrown after the 3rd of 10 applied people leaves the database exactly as before (compared row by row), and a file-backed database reopened afterwards passes integrity_check and shows the old state", () => {
    const f = makeTempDbFile();
    try {
      const old = Array.from({ length: 10 }, (_, i) => user(i + 1));
      reconcile(f.db, old, T0);
      addSession(f.db, findByDirectoryId(f.db, "gid-1")!.id);
      const before = dump(f.db);
      const changed = old.map((u, i) => ({ ...u, fullName: `Changed ${i}`, primaryEmail: `changed${i}@example.org` }));
      const steps: number[] = [];
      expect(() =>
        reconcile(f.db, changed, T1, {
          afterStep: (n) => {
            steps.push(n);
            if (n === 3) throw new Error("simulated failure");
          },
        }),
      ).toThrow("simulated failure");
      expect(steps).toEqual([1, 2, 3]);
      expect(dump(f.db)).toEqual(before);
      f.db.close();
      const reopened = openDatabase(f.path);
      expect(reopened.pragma("integrity_check")).toEqual([{ integrity_check: "ok" }]);
      expect(dump(reopened)).toEqual(before);
      reopened.close();
    } finally {
      f.cleanup();
    }
  });

  it("a deactivated person's sessions are deleted", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    const p = findByDirectoryId(db, "gid-2")!;
    addSession(db, p.id);
    reconcile(db, [user(1)], T1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE person_id = ?").get(p.id)).toEqual({ n: 0 });
  });

  it("an unknown suspended directory user is not created", () => {
    const db = makeTestDb();
    const counts = reconcile(db, [user(1), user(2, { suspended: true }), user(3, { archived: true })], T0);
    expect(counts.created).toBe(1);
    expect(listPeople(db)).toHaveLength(1);
  });

  it("a person without a directory ID is not deactivated by absence", () => {
    const db = makeTestDb();
    const local = insertPerson(db, { email: "local@example.org", displayName: "Local", role: "admin" }, T0);
    reconcile(db, [user(1)], T1);
    expect(getPerson(db, local.id)).toMatchObject({ active: true, googleId: null });
  });

  it("A-2 a first-Admin address that comes back under a new Google ID does not stop the sync: the old record is email_reused and the new one is created", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    const old = findByDirectoryId(db, "gid-1")!;
    setRole(db, old.id, old.id, "admin", T0);
    // The account was deleted and re-created (or the address was given to someone else): same email, new ID.
    const counts = reconcile(db, [user(9, { primaryEmail: "user1@example.org" }), user(2)], T1);
    expect(counts).toMatchObject({ created: 1, deactivated: 1 });
    expect(getPerson(db, old.id)).toMatchObject({ active: false });
    expect(findByEmail(db, "user1@example.org")).toMatchObject({ googleId: "gid-9", active: true, role: "team" });
  });

  it("A-2 a first Admin deleted from the directory is deactivated like anyone else and loses their session", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    const p = findByDirectoryId(db, "gid-1")!;
    setRole(db, p.id, p.id, "admin", T0);
    addSession(db, p.id);
    reconcile(db, [user(2)], T1);
    expect(getPerson(db, p.id)?.active).toBe(false);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE person_id = ?").get(p.id)).toEqual({ n: 0 });
  });

  it("A-3 when the directory changes a person's email, the stored sign-in subject and sessions are dropped, and role and links stay", () => {
    const db = makeTestDb();
    reconcile(db, [user(1), user(2)], T0);
    const x = findByDirectoryId(db, "gid-1")!;
    setRole(db, x.id, x.id, "board", T0);
    // Someone else signed in to X's record on the old address before the sync ran, so their subject is stored here.
    attachSubject(db, x.id, "someone-elses-sub", T0);
    addSession(db, x.id);
    reconcile(db, [user(1, { primaryEmail: "x.renamed@example.org" }), user(2)], T1);
    expect(getPerson(db, x.id)).toMatchObject({ email: "x.renamed@example.org", role: "board", googleSub: null, active: true });
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE person_id = ?").get(x.id)).toEqual({ n: 0 });
    // The subject is free again: the rightful person can sign in and have theirs stored.
    attachSubject(db, x.id, "x-real-sub", T1);
    expect(getPerson(db, x.id)?.googleSub).toBe("x-real-sub");
  });

  it("A-3 a change of display name alone keeps the stored subject and sessions", () => {
    const db = makeTestDb();
    reconcile(db, [user(1)], T0);
    const x = findByDirectoryId(db, "gid-1")!;
    attachSubject(db, x.id, "x-sub", T0);
    addSession(db, x.id);
    reconcile(db, [user(1, { fullName: "User One Renamed" })], T1);
    expect(getPerson(db, x.id)).toMatchObject({ displayName: "User One Renamed", googleSub: "x-sub" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE person_id = ?").get(x.id)).toEqual({ n: 1 });
  });
});
