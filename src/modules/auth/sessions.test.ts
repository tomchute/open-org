import { describe, expect, it } from "vitest";
import { exampleConfig } from "../../../test/helpers/config.js";
import { makeTestDb } from "../../../test/helpers/db.js";
import { insertPerson, setActive, setRole } from "../registry/people.js";
import { cookieOptions, createSession, destroySession, loadSession } from "./sessions.js";

const T0 = "2026-01-01T00:00:00.000Z";
const config = exampleConfig();

function setup() {
  const db = makeTestDb();
  const admin = insertPerson(db, { email: "ada@example.org", displayName: "Ada", role: "admin" }, T0);
  const team = insertPerson(db, { email: "tam@example.org", displayName: "Tam", role: "team" }, T0);
  return { db, admin, team };
}
const plus = (iso: string, ms: number) => new Date(new Date(iso).getTime() + ms).toISOString();
const HOUR = 3_600_000;

describe("sessions", () => {
  it("the database holds a keyed hash of the session ID and never the ID itself", () => {
    const { db, team } = setup();
    const { cookieValue, csrfToken } = createSession(db, config, team.id, T0);
    const rows = db.prepare("SELECT * FROM sessions").all() as { id_hash: string; csrf_token: string }[];
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(cookieValue);
    expect(rows[0]!.id_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]!.csrf_token).toBe(csrfToken);
    // A different secret gives a different hash, so a stolen table cannot be matched without the secret.
    const other = createSession(db, { sessionSecret: "another-secret" }, team.id, T0);
    expect(loadSession(db, { sessionSecret: "another-secret" }, cookieValue, T0)).toBeUndefined();
    expect(loadSession(db, config, other.cookieValue, T0)).toBeUndefined();
  });

  it("AC-2.5 an open session is rejected on the next request once its person is inactive, and the row is deleted", () => {
    const { db, team } = setup();
    const { cookieValue } = createSession(db, config, team.id, T0);
    expect(loadSession(db, config, cookieValue, T0)?.actor.personId).toBe(team.id);
    db.prepare("UPDATE people SET active = 0 WHERE id = ?").run(team.id);
    expect(loadSession(db, config, cookieValue, T0)).toBeUndefined();
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
    // setActive also ends sessions at once.
    const again = createSession(db, config, team.id, T0);
    setActive(db, team.id, true, null, T0);
    const live = createSession(db, config, team.id, T0);
    setActive(db, team.id, false, "left", T0);
    expect(loadSession(db, config, live.cookieValue, T0)).toBeUndefined();
    expect(loadSession(db, config, again.cookieValue, T0)).toBeUndefined();
  });

  it("AC-2.8 after destroySession the old cookie value is rejected", () => {
    const { db, team } = setup();
    const { cookieValue } = createSession(db, config, team.id, T0);
    destroySession(db, config, cookieValue);
    expect(loadSession(db, config, cookieValue, T0)).toBeUndefined();
    expect(() => destroySession(db, config, "not-a-session")).not.toThrow();
    expect(() => destroySession(db, config, undefined)).not.toThrow();
  });

  it("AC-6.2 a role change in the registry is seen on the very next loadSession without a new sign-in", () => {
    const { db, admin, team } = setup();
    const { cookieValue } = createSession(db, config, team.id, T0);
    expect(loadSession(db, config, cookieValue, T0)?.actor.role).toBe("team");
    setRole(db, admin.id, team.id, "board", T0);
    expect(loadSession(db, config, cookieValue, T0)?.actor.role).toBe("board");
    setRole(db, admin.id, team.id, "team", T0);
    expect(loadSession(db, config, cookieValue, T0)?.actor.role).toBe("team");
  });

  it("sessions expire after 8 idle hours and after 7 days using the fake clock", () => {
    const { db, team } = setup();
    const idle = createSession(db, config, team.id, T0);
    expect(loadSession(db, config, idle.cookieValue, plus(T0, 7 * HOUR))).toBeDefined();
    // Activity at 7h pushes the idle limit out, so 14h after creation it is still alive.
    expect(loadSession(db, config, idle.cookieValue, plus(T0, 14 * HOUR))).toBeDefined();
    expect(loadSession(db, config, idle.cookieValue, plus(T0, 14 * HOUR + 8 * HOUR))).toBeUndefined();

    const long = createSession(db, config, team.id, T0);
    for (let step = 1; step < 28; step += 1) {
      expect(loadSession(db, config, long.cookieValue, plus(T0, step * 6 * HOUR))).toBeDefined();
    }
    expect(loadSession(db, config, long.cookieValue, plus(T0, 7 * 24 * HOUR - 1))).toBeDefined();
    expect(loadSession(db, config, long.cookieValue, plus(T0, 7 * 24 * HOUR))).toBeUndefined();
    expect(db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
  });

  it("two sessions for one person have different IDs and different CSRF tokens", () => {
    const { db, team } = setup();
    const a = createSession(db, config, team.id, T0);
    const b = createSession(db, config, team.id, T0);
    expect(a.cookieValue).not.toBe(b.cookieValue);
    expect(a.csrfToken).not.toBe(b.csrfToken);
    expect(a.cookieValue.length).toBeGreaterThanOrEqual(43);
    expect(cookieOptions).toEqual({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  });

  it("a malformed or missing cookie value never reaches the database as a session", () => {
    const { db } = setup();
    expect(loadSession(db, config, undefined, T0)).toBeUndefined();
    expect(loadSession(db, config, "", T0)).toBeUndefined();
    expect(loadSession(db, config, "x".repeat(43), T0)).toBeUndefined();
  });
});
