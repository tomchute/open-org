import { describe, expect, it } from "vitest";
import { makeTestDb } from "../../../test/helpers/db.js";
import { recent } from "./history.js";
import {
  attachDirectoryId,
  attachSubject,
  countActiveAdmins,
  findByDirectoryId,
  findByEmail,
  getPerson,
  grantAdmin,
  insertPerson,
  RegistryError,
  setActive,
  setRole,
  updateDirectoryFields,
} from "./people.js";
import { linkDiscord, listLinks } from "./linked-accounts.js";

const T0 = "2026-01-01T00:00:00.000Z";
const T1 = "2026-01-02T00:00:00.000Z";

describe("people", () => {
  it("AC-7.1 an update that tries to change an existing directory ID fails and the stored value is unchanged", () => {
    const db = makeTestDb();
    const p = insertPerson(db, { email: "a@example.org", displayName: "A", googleId: "1001" }, T0);
    expect(() => db.prepare("UPDATE people SET google_id = '2002' WHERE id = ?").run(p.id)).toThrow(/immutable/);
    expect(getPerson(db, p.id)?.googleId).toBe("1001");
    attachDirectoryId(db, p.id, "3003", T1);
    expect(getPerson(db, p.id)?.googleId).toBe("1001");
    expect(findByDirectoryId(db, "1001")?.id).toBe(p.id);
  });

  it("attachDirectoryId fills a null directory ID once", () => {
    const db = makeTestDb();
    const p = insertPerson(db, { email: "a@example.org", displayName: "A" }, T0);
    attachDirectoryId(db, p.id, "1001", T1);
    expect(getPerson(db, p.id)?.googleId).toBe("1001");
  });

  it("AC-6.3 the only active Admin cannot be demoted or deactivated by an Admin action, and can once a second Admin exists", () => {
    const db = makeTestDb();
    const a = insertPerson(db, { email: "a@example.org", displayName: "A", role: "admin" }, T0);
    const b = insertPerson(db, { email: "b@example.org", displayName: "B" }, T0);
    expect(() => setRole(db, a.id, a.id, "team", T1)).toThrowError(expect.objectContaining({ code: "last_admin", status: 409 }));
    expect(() => setActive(db, a.id, false, "x", T1, a.id)).toThrowError(expect.objectContaining({ code: "last_admin" }));
    expect(getPerson(db, a.id)).toMatchObject({ role: "admin", active: true });
    setRole(db, a.id, b.id, "admin", T1);
    expect(countActiveAdmins(db)).toBe(2);
    setRole(db, b.id, a.id, "team", T1);
    expect(getPerson(db, a.id)?.role).toBe("team");
    expect(() => setActive(db, b.id, false, "x", T1, b.id)).toThrow(RegistryError);
    // the sync passes no actor and may deactivate anyone
    setActive(db, b.id, false, "left", T1);
    expect(countActiveAdmins(db)).toBe(0);
  });

  it("AC-7.9 deactivating a person deletes their sessions and keeps their links; reactivating restores them without re-verification", () => {
    const db = makeTestDb();
    const p = insertPerson(db, { email: "p@example.org", displayName: "P" }, T0);
    linkDiscord(db, { personId: p.id, discordId: "1001", username: "pat" }, T0);
    db.prepare("INSERT INTO sessions (id_hash, person_id, csrf_token, created_at, last_seen_at, expires_at) VALUES ('h', ?, 'c', ?, ?, ?)").run(p.id, T0, T0, T1);
    setActive(db, p.id, false, "left the directory", T1);
    expect(getPerson(db, p.id)).toMatchObject({ active: false, inactiveReason: "left the directory" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
    expect(listLinks(db, p.id)).toHaveLength(1);
    expect(() => linkDiscord(db, { personId: p.id, discordId: "2002", username: "x" }, T1)).toThrow();
    setActive(db, p.id, true, null, T1);
    expect(getPerson(db, p.id)).toMatchObject({ active: true, inactiveReason: null });
    expect(listLinks(db, p.id)[0]).toMatchObject({ externalId: "1001", verified: true });
    expect(recent(db, p.id).map((h) => h.kind)).toEqual(["person.activated", "person.deactivated", "link.added"]);
  });

  it("AC-7.11 every role change records actor and time and recent() returns the newest 20", () => {
    const db = makeTestDb();
    const a = insertPerson(db, { email: "a@example.org", displayName: "A", role: "admin" }, T0);
    const p = insertPerson(db, { email: "p@example.org", displayName: "P" }, T0);
    const roles = ["board", "team"] as const;
    for (let i = 0; i < 24; i++) setRole(db, a.id, p.id, roles[i % 2] as "board" | "team", `2026-02-01T00:00:${String(i).padStart(2, "0")}.000Z`);
    const entries = recent(db, p.id);
    expect(entries).toHaveLength(20);
    expect(entries[0]).toMatchObject({ kind: "role.changed", actorId: a.id, at: "2026-02-01T00:00:23.000Z", detail: { from: "board", to: "team" } });
    grantAdmin(db, p.id, T1, "recovery");
    expect(recent(db, p.id)[0]).toMatchObject({ kind: "admin.granted", actorId: null, detail: { why: "recovery" } });
  });

  it("updateDirectoryFields leaves updated_at untouched when nothing changed", () => {
    const db = makeTestDb();
    const p = insertPerson(db, { email: "a@example.org", displayName: "A" }, T0);
    expect(updateDirectoryFields(db, p.id, { email: "a@example.org", displayName: "A" }, T1)).toBe(false);
    expect(getPerson(db, p.id)?.updatedAt).toBe(T0);
    expect(updateDirectoryFields(db, p.id, { email: "a@example.org", displayName: "Ann" }, T1)).toBe(true);
    expect(getPerson(db, p.id)).toMatchObject({ displayName: "Ann", updatedAt: T1 });
  });

  it("AC-2.10 attachSubject stores the subject once and refuses a different one", () => {
    const db = makeTestDb();
    const p = insertPerson(db, { email: "a@example.org", displayName: "A", googleId: "1001" }, T0);
    attachSubject(db, p.id, "sub-999", T1);
    attachSubject(db, p.id, "sub-999", T1);
    expect(getPerson(db, p.id)?.googleSub).toBe("sub-999");
    expect(() => attachSubject(db, p.id, "sub-111", T1)).toThrowError(expect.objectContaining({ code: "subject_mismatch" }));
    expect(getPerson(db, p.id)).toMatchObject({ googleId: "1001", googleSub: "sub-999" });
  });

  it("findByEmail is case-insensitive and activeOnly ignores inactive people", () => {
    const db = makeTestDb();
    const p = insertPerson(db, { email: "Ada@Example.org", displayName: "A" }, T0);
    expect(findByEmail(db, "ada@example.ORG")?.id).toBe(p.id);
    setActive(db, p.id, false, "left", T1);
    expect(findByEmail(db, "ada@example.org")?.id).toBe(p.id);
    expect(findByEmail(db, "ada@example.org", { activeOnly: true })).toBeUndefined();
  });
});
