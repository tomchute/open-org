import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import { SENTINELS } from "../../../test/helpers/config.js";
import type { Db } from "../../db/connection.js";
import { secretValues } from "../../config/index.js";
import { captureSink, createLogger } from "../../log.js";
import type { DirectoryUser } from "../../ports/google-directory.js";
import { DirectoryError, type Ports } from "../../ports/index.js";
import registry from "../registry/index.js";
import { countActiveAdmins, findByDirectoryId, findByEmail, getPerson, insertPerson, listPeople, setRole } from "../registry/people.js";
import directorySync, { createDirectorySyncModule } from "./index.js";
import { runSync, REASONS, MAX_PAGES, type SyncResult } from "./service.js";

function user(n: number, over: Partial<DirectoryUser> = {}): DirectoryUser {
  return { id: `gid-${n}`, primaryEmail: `user${n}@example.org`, fullName: `User ${n}`, suspended: false, archived: false, ...over };
}
const many = (n: number) => Array.from({ length: n }, (_, i) => user(i + 1));

function dumpPeople(db: Db): unknown {
  return {
    people: db.prepare("SELECT * FROM people ORDER BY id").all(),
    activity: db.prepare("SELECT * FROM activity_log ORDER BY id").all(),
    sessions: db.prepare("SELECT * FROM sessions ORDER BY id_hash").all(),
  };
}

function job(db: Db) {
  return db.prepare("SELECT * FROM job_runs WHERE job = 'directory-sync'").get() as
    | { last_attempt_at: string | null; last_success_at: string | null; last_status: string | null; last_message: string | null }
    | undefined;
}

async function setup(now = "2026-01-05T09:00:00.000Z") {
  const t = await buildTestApp({ modules: [directorySync, registry], now });
  const sink = captureSink();
  const log = createLogger({ redact: secretValues(t.config), sink, now: () => t.clock.now() });
  const run = () => runSync({ db: t.db, ports: t.fakes.ports, clock: t.clock, log });
  return { t, run, lines: sink.lines };
}

function ok(r: SyncResult) {
  if (!r.ok) throw new Error(`expected ok, got: ${r.reason}`);
  return r.counts;
}

describe("runSync", () => {
  it("AC-3.1 runSync over a fake directory of 250 users with page size 100 creates 250 records, and a second run changes nothing", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(250), 100);
    expect(ok(await run())).toMatchObject({ created: 250 });
    expect(t.fakes.googleDirectory.calls).toHaveLength(3); // paging followed to the end
    expect(listPeople(t.db)).toHaveLength(250);
    const before = dumpPeople(t.db);
    t.clock.advance(3_600_000);
    expect(ok(await run())).toEqual({ created: 0, updated: 0, deactivated: 0, reactivated: 0, unchanged: 250 });
    expect(dumpPeople(t.db)).toEqual(before);
  });

  it("a new starter appears after a sync; a leaver becomes inactive; the same Google user returning is active again with the same record", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(3));
    ok(await run());
    const leaver = findByDirectoryId(t.db, "gid-3")!;
    t.fakes.googleDirectory.setUsers([user(1), user(2), user(4)]);
    ok(await run());
    expect(findByDirectoryId(t.db, "gid-4")).toMatchObject({ active: true, role: "team" });
    expect(getPerson(t.db, leaver.id)).toMatchObject({ active: false, inactiveReason: "deleted" });
    t.fakes.googleDirectory.setUsers([user(1), user(2), user(3), user(4)]);
    ok(await run());
    expect(getPerson(t.db, leaver.id)).toMatchObject({ active: true, inactiveReason: null });
    expect(listPeople(t.db)).toHaveLength(4);
  });

  it("AC-3.5 a directory failing on page 2 leaves the registry exactly as before, records failed with a plain reason and the last success time does not move", async () => {
    const { t, run, lines } = await setup();
    t.fakes.googleDirectory.setUsers(many(250), 100);
    ok(await run());
    const successAt = job(t.db)!.last_success_at;
    expect(successAt).toBe("2026-01-05T09:00:00.000Z");
    const before = dumpPeople(t.db);
    t.clock.advance(3_600_000);
    // The directory now lacks 150 people, but page 2 of 2 fails: nobody may be deactivated.
    t.fakes.googleDirectory.setUsers(many(200), 100);
    t.fakes.googleDirectory.failOnPage(2, new DirectoryError("unknown", "boom"));
    const result = await run();
    expect(result).toEqual({ ok: false, reason: REASONS.unknown });
    expect(dumpPeople(t.db)).toEqual(before);
    expect(job(t.db)).toMatchObject({
      last_status: "failed",
      last_message: REASONS.unknown,
      last_success_at: successAt,
      last_attempt_at: "2026-01-05T10:00:00.000Z",
    });
    expect(lines.some((l) => l.includes(REASONS.unknown))).toBe(true);
  });

  it("AC-3.5 an auth error from the directory produces the delegation message and changes nothing", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(5));
    ok(await run());
    const before = dumpPeople(t.db);
    t.fakes.googleDirectory.failAlways(new DirectoryError("auth", "secret detail"));
    const result = await run();
    expect(result).toEqual({
      ok: false,
      reason: "Google refused the directory request. Check the service account's domain-wide delegation and the delegated admin email.",
    });
    expect(dumpPeople(t.db)).toEqual(before);
    t.fakes.googleDirectory.failAlways(new DirectoryError("unreachable"));
    expect(await run()).toEqual({ ok: false, reason: "Cannot reach Google from this server." });
    expect(dumpPeople(t.db)).toEqual(before);
  });

  it("AC-3.6 a directory returning zero users is a failure and nobody is deactivated", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(5));
    ok(await run());
    const before = dumpPeople(t.db);
    t.fakes.googleDirectory.setUsers([]);
    expect(await run()).toEqual({ ok: false, reason: "The directory returned no users; nothing was changed" });
    expect(dumpPeople(t.db)).toEqual(before);
    expect(job(t.db)).toMatchObject({ last_status: "failed", last_message: "The directory returned no users; nothing was changed" });
  });

  it("AC-3.6 a directory listing only suspended users deactivates nobody", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(3));
    ok(await run());
    const before = dumpPeople(t.db);
    t.fakes.googleDirectory.setUsers(many(3).map((u) => ({ ...u, suspended: true })));
    expect((await run()).ok).toBe(false);
    expect(dumpPeople(t.db)).toEqual(before);
  });

  it("a directory that never ends is stopped at the page cap and changes nothing", async () => {
    const { t } = await setup();
    t.fakes.googleDirectory.setUsers(many(3));
    ok(await runSync({ db: t.db, ports: t.fakes.ports, clock: t.clock, log: createLogger({ redact: [], sink: captureSink() }) }));
    const before = dumpPeople(t.db);
    let calls = 0;
    const endless: Pick<Ports, "googleDirectory"> = {
      googleDirectory: {
        listUsersPage: () => Promise.resolve({ users: [user(1)], nextPageToken: `t${++calls}` }),
      },
    };
    const repeating: Pick<Ports, "googleDirectory"> = {
      googleDirectory: { listUsersPage: () => Promise.resolve({ users: [user(1)], nextPageToken: "same" }) },
    };
    const log = createLogger({ redact: [], sink: captureSink() });
    expect(await runSync({ db: t.db, ports: endless, clock: t.clock, log })).toEqual({ ok: false, reason: REASONS.unfinished });
    expect(calls).toBe(MAX_PAGES);
    expect(await runSync({ db: t.db, ports: repeating, clock: t.clock, log })).toEqual({ ok: false, reason: REASONS.unfinished });
    expect(dumpPeople(t.db)).toEqual(before);
  });

  it("a failure that is not a DirectoryError is reported plainly and changes nothing", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(3));
    ok(await run());
    const before = dumpPeople(t.db);
    const broken: Pick<Ports, "googleDirectory"> = { googleDirectory: { listUsersPage: () => Promise.reject(new Error("socket hang up")) } };
    const log = createLogger({ redact: [], sink: captureSink() });
    expect(await runSync({ db: t.db, ports: broken, clock: t.clock, log })).toEqual({ ok: false, reason: REASONS.unknown });
    expect(dumpPeople(t.db)).toEqual(before);
  });

  it("a snapshot with conflicting emails fails whole with a plain reason", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(2));
    ok(await run());
    const before = dumpPeople(t.db);
    t.fakes.googleDirectory.setUsers([user(1, { primaryEmail: "user2@example.org" }), user(2, { primaryEmail: "user1@example.org" })]);
    expect(await run()).toEqual({ ok: false, reason: "The directory contains conflicting email addresses" });
    expect(dumpPeople(t.db)).toEqual(before);
  });

  it("AC-3.7 with a shortened interval and the fake clock, advancing the clock runs one sync per interval, and the start-up sync runs once at start", async () => {
    const t = await buildTestApp({ modules: [createDirectorySyncModule(), registry], config: { syncIntervalMinutes: 5 } });
    t.fakes.googleDirectory.setUsers(many(3), 100);
    const flush = () => new Promise((r) => setTimeout(r, 0));
    await t.app.start();
    await flush();
    expect(t.fakes.googleDirectory.calls).toHaveLength(1);
    expect(t.clock.activeTimers).toBe(1);
    t.clock.advance(4 * 60_000);
    await flush();
    expect(t.fakes.googleDirectory.calls).toHaveLength(1);
    t.clock.advance(60_000);
    await flush();
    expect(t.fakes.googleDirectory.calls).toHaveLength(2);
    t.clock.advance(5 * 60_000);
    await flush();
    expect(t.fakes.googleDirectory.calls).toHaveLength(3);
    expect(listPeople(t.db).filter((p) => p.googleId !== null)).toHaveLength(3);
    await t.app.stop();
    expect(t.clock.activeTimers).toBe(0);
    t.clock.advance(60 * 60_000);
    await flush();
    expect(t.fakes.googleDirectory.calls).toHaveLength(3);
  });

  it("AC-3.7 a start-up sync that fails does not stop the app starting", async () => {
    const t = await buildTestApp({ modules: [createDirectorySyncModule(), registry] });
    t.fakes.googleDirectory.failAlways(new DirectoryError("unreachable"));
    await expect(t.app.start()).resolves.toBeUndefined();
    await new Promise((r) => setTimeout(r, 0));
    expect(job(t.db)?.last_status).toBe("failed");
    await t.app.stop();
  });

  it("AC-3.7 two overlapping runs read the directory once and both calls receive the same result", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(250), 100);
    const a = run();
    const b = run();
    const [ra, rb] = await Promise.all([a, b]);
    expect(rb).toBe(ra);
    expect(ra.ok).toBe(true);
    expect(t.fakes.googleDirectory.calls).toHaveLength(3);
    expect(listPeople(t.db)).toHaveLength(250);
    // After it finishes, a new run is a new run.
    await run();
    expect(t.fakes.googleDirectory.calls).toHaveLength(6);
  });

  it("AC-8.4 job_runs holds the last attempt time, the last success time and, after a failure, its reason", async () => {
    const { t, run } = await setup();
    expect(job(t.db)).toBeUndefined();
    t.fakes.googleDirectory.setUsers(many(3));
    ok(await run());
    expect(job(t.db)).toMatchObject({
      last_attempt_at: "2026-01-05T09:00:00.000Z",
      last_success_at: "2026-01-05T09:00:00.000Z",
      last_status: "ok",
      last_message: "Synced 3 people: 3 new, 0 updated, 0 deactivated, 0 reactivated.",
    });
    t.clock.advance(3_600_000);
    t.fakes.googleDirectory.failAlways(new DirectoryError("auth"));
    await run();
    expect(job(t.db)).toMatchObject({
      last_attempt_at: "2026-01-05T10:00:00.000Z",
      last_success_at: "2026-01-05T09:00:00.000Z",
      last_status: "failed",
      last_message: REASONS.auth,
    });
    t.clock.advance(3_600_000);
    t.fakes.googleDirectory.failAlways(undefined);
    ok(await run());
    expect(job(t.db)).toMatchObject({ last_success_at: "2026-01-05T11:00:00.000Z", last_status: "ok" });
  });

  it("AC-3.10 sync passes through the directory port only; no Calendar or Drive call exists", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(3));
    ok(await run());
    expect(t.fakes.googleDirectory.calls.every((c) => c.method === "listUsersPage")).toBe(true);
    expect(t.fakes.googleSignIn.calls).toEqual([]);
    expect(t.fakes.discord.calls).toEqual([]);
    expect(t.fakes.claude.calls).toEqual([]);
    // The Ports type has no Calendar or Drive member to call.
    expect(Object.keys(t.fakes.ports).sort()).toEqual(["claude", "clock", "discord", "googleDirectory", "googleSignIn"]);
  });

  it("AC-3.9 a sync can leave no active Admin", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(2));
    ok(await run());
    const adminPerson = findByDirectoryId(t.db, "gid-1")!;
    setRole(t.db, adminPerson.id, adminPerson.id, "admin", "2026-01-05T09:00:00.000Z");
    expect(countActiveAdmins(t.db)).toBe(1);
    t.fakes.googleDirectory.setUsers([user(1, { suspended: true }), user(2)]);
    ok(await run());
    expect(countActiveAdmins(t.db)).toBe(0); // plan 05's ensureFirstAdmin re-grants at the next sign-in
  });

  it("A-2 the first-Admin email is deactivated by a sync that does not list it, and a later sync still works", async () => {
    const { t, run } = await setup();
    const first = insertPerson(t.db, { email: t.config.firstAdminEmail, displayName: "First", googleId: "gid-first", role: "admin" }, "2026-01-05T09:00:00.000Z");
    t.fakes.googleDirectory.setUsers(many(3));
    ok(await run());
    expect(getPerson(t.db, first.id)).toMatchObject({ active: false, role: "admin" });
    // The address is later given to a new person under a new Google ID: the sync must still make progress.
    t.fakes.googleDirectory.setUsers([...many(3), user(77, { primaryEmail: t.config.firstAdminEmail })]);
    expect(ok(await run())).toMatchObject({ created: 1 });
    expect(findByEmail(t.db, t.config.firstAdminEmail)).toMatchObject({ googleId: "gid-77", active: true });
  });

  it("AC-2.5 a person deactivated by a sync has no session afterwards", async () => {
    const { t, run } = await setup();
    t.fakes.googleDirectory.setUsers(many(3));
    ok(await run());
    const p = findByDirectoryId(t.db, "gid-2")!;
    t.db
      .prepare("INSERT INTO sessions (id_hash, person_id, csrf_token, created_at, last_seen_at, expires_at) VALUES ('h', ?, 'c', 'a', 'a', '2027-01-01T00:00:00.000Z')")
      .run(p.id);
    t.fakes.googleDirectory.setUsers([user(1), user(2, { suspended: true }), user(3)]);
    ok(await run());
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE person_id = ?").get(p.id)).toEqual({ n: 0 });
  });

  it("the service-account key never appears in any log line, result, error or database row", async () => {
    const { t, run, lines } = await setup();
    const secrets = [SENTINELS.privateKey, "SENTINEL-service-account-key-0002", t.config.google.serviceAccountKey.client_email];
    t.fakes.googleDirectory.setUsers(many(3));
    const results: SyncResult[] = [await run()];
    t.fakes.googleDirectory.failAlways(new DirectoryError("auth", `rejected ${secrets.join(" ")}`));
    results.push(await run());
    t.fakes.googleDirectory.failAlways(undefined);
    t.fakes.googleDirectory.failOnPage(1, new DirectoryError("unknown", `failed ${secrets.join(" ")}`));
    results.push(await run());
    const everything = JSON.stringify({
      results,
      lines,
      appLines: t.logLines,
      tables: ["people", "job_runs", "activity_log", "settings", "status_checks"].map((n) => t.db.prepare(`SELECT * FROM ${n}`).all()),
    });
    for (const s of secrets) expect(everything).not.toContain(s);
  });
});
