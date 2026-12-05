import { describe, expect, it } from "vitest";
import { makeTestDb } from "../../test/helpers/db.js";
import { consumeAttempt, createAttempt, purgeExpiredAttempts } from "./oauth-attempts.js";

const T0 = new Date("2026-01-05T09:00:00.000Z");
const minutes = (n: number): Date => new Date(T0.getTime() + n * 60_000);

describe("oauth attempts", () => {
  it("an OAuth attempt state is single use, expires after 10 minutes and cannot be consumed for another purpose", () => {
    const db = makeTestDb();

    const a = createAttempt(db, "google", { nonce: "n1", codeVerifier: "v1" }, T0);
    expect(a.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.expiresAt).toBe(minutes(10).toISOString());
    expect(consumeAttempt(db, a.state, "google", minutes(1))).toMatchObject({ nonce: "n1", codeVerifier: "v1", purpose: "google" });
    expect(consumeAttempt(db, a.state, "google", minutes(1))).toBeUndefined();

    const b = createAttempt(db, "google", {}, T0);
    expect(consumeAttempt(db, b.state, "google", minutes(10))).toBeUndefined();
    const b2 = createAttempt(db, "google", {}, T0);
    expect(consumeAttempt(db, b2.state, "google", new Date(minutes(10).getTime() - 1))).toBeDefined();

    const person = db
      .prepare("insert into people (email, display_name, role, active, created_at, updated_at) values ('p@example.org', 'P', 'team', 1, ?, ?)")
      .run(T0.toISOString(), T0.toISOString()).lastInsertRowid as number;
    const c = createAttempt(db, "discord", { personId: person }, T0);
    expect(consumeAttempt(db, c.state, "google", minutes(1))).toBeUndefined();
    expect(consumeAttempt(db, c.state, "discord", minutes(1))).toMatchObject({ personId: person });

    expect(consumeAttempt(db, "never-issued", "google", minutes(1))).toBeUndefined();
  });

  it("states are unique and expired attempts can be purged", () => {
    const db = makeTestDb();
    const states = new Set(Array.from({ length: 20 }, () => createAttempt(db, "google", {}, T0).state));
    expect(states.size).toBe(20);
    expect(purgeExpiredAttempts(db, minutes(5))).toBe(0);
    expect(purgeExpiredAttempts(db, minutes(11))).toBe(20);
  });
});
