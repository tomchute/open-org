import { describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../../../test/helpers/app.js";
import controlCentre from "../control-centre/index.js";
import { insertPerson } from "../registry/people.js";
import { setDiscordServerId, setSetting } from "../settings/settings.js";
import status from "./index.js";
import { buildStatus } from "./status.js";

const NOW = "2026-12-05T10:30:00.000Z";

async function app(): Promise<TestApp> {
  return buildTestApp({ modules: [controlCentre, status], now: NOW });
}

function setSync(t: TestApp, row: { attempt: string | null; success: string | null; status: string | null; message: string | null }): void {
  t.db
    .prepare("INSERT OR REPLACE INTO job_runs (job, last_attempt_at, last_success_at, last_status, last_message) VALUES ('directory-sync', ?, ?, ?, ?)")
    .run(row.attempt, row.success, row.status, row.message);
}

async function panelText(t: TestApp, role: "admin" | "board" | "team" = "admin"): Promise<string> {
  const res = await t.as(role).get("/panels/status");
  expect(res.status).toBe(200);
  return res.text();
}

function noCalls(t: TestApp): void {
  expect(t.fakes.discord.calls).toEqual([]);
  expect(t.fakes.claude.calls).toEqual([]);
  expect(t.fakes.googleDirectory.calls).toEqual([]);
  expect(t.fakes.googleSignIn.calls).toEqual([]);
}

describe("status panel", () => {
  it("AC-8.3 the Google line is Not set up before the first sync", async () => {
    const t = await app();
    const text = await panelText(t);
    expect(text).toMatch(/Google<\/strong>: Not set up/);
    expect(buildStatus({ db: t.db, config: t.config, clock: t.clock }).google.state).toBe("not_set_up");
  });

  it("AC-8.3 the Google line is Connected after a successful sync, with the last attempt time", async () => {
    const t = await app();
    setSync(t, { attempt: "2026-12-05T09:00:00.000Z", success: "2026-12-05T09:00:00.000Z", status: "ok", message: "ok" });
    const text = await panelText(t);
    expect(text).toMatch(/Google<\/strong>: Connected/);
    expect(text).toContain("2026-12-05 09:00 (UTC)");
  });

  it("AC-8.3 the Google line is Problem with the stored reason after a failed sync", async () => {
    const t = await app();
    setSync(t, { attempt: "2026-12-05T09:00:00.000Z", success: null, status: "failed", message: "Google refused the service account" });
    const text = await panelText(t);
    expect(text).toMatch(/Google<\/strong>: Problem: Google refused the service account/);
  });

  it("AC-8.3 the Discord line is Not set up with no server", async () => {
    const t = await app();
    await t.as("admin").post("/status/check", {});
    expect(await panelText(t)).toMatch(/Discord<\/strong>: Not set up/);
  });

  it("AC-8.3 the Discord line is Connected when the fake accepts the server", async () => {
    const t = await app();
    setDiscordServerId(t.db, "123456789012345678", t.clock.now());
    await t.as("admin").post("/status/check", {});
    expect(await panelText(t)).toMatch(/Discord<\/strong>: Connected/);
  });

  for (const [reason, text] of [
    ["invalid_token", "Discord rejected the bot token"],
    ["guild_unreachable", "The bot cannot reach the configured server"],
    ["unreachable", "Cannot reach Discord from this server"],
  ] as const) {
    it(`AC-8.3 the Discord line is Problem when the fake refuses with ${reason}`, async () => {
      const t = await app();
      setDiscordServerId(t.db, "123456789012345678", t.clock.now());
      t.fakes.discord.setConnection({ ok: false, reason });
      await t.as("admin").post("/status/check", {});
      expect(await panelText(t)).toContain(`Discord</strong>: Problem: ${text}`);
    });
  }

  it("AC-8.3 the Claude line is Not set up before any check and with no key", async () => {
    const t = await app();
    expect(await panelText(t)).toMatch(/Claude<\/strong>: Not set up/);
    const t2 = await buildTestApp({ modules: [controlCentre, status], config: { anthropic: { model: "model-example-0" } } });
    await t2.as("admin").post("/status/check", {});
    expect(await panelText(t2)).toMatch(/Claude<\/strong>: Not set up/);
    expect(t2.fakes.claude.calls).toEqual([]);
  });

  it("AC-8.3 the Claude line is Connected when the fake accepts the key", async () => {
    const t = await app();
    await t.as("admin").post("/status/check", {});
    expect(await panelText(t)).toMatch(/Claude<\/strong>: Connected/);
  });

  it("AC-8.3 the Claude line is Problem when the fake refuses the key", async () => {
    const t = await app();
    t.fakes.claude.respondWith({ ok: false, reason: "invalid_key" });
    await t.as("admin").post("/status/check", {});
    expect(await panelText(t)).toContain("Claude</strong>: Problem: Claude rejected this key");
  });

  it("AC-8.4 the panel shows the last successful sync time and, when the latest attempt failed, the time and reason of that attempt", async () => {
    const t = await app();
    setSync(t, { attempt: "2026-12-05T10:00:00.000Z", success: "2026-12-04T08:15:00.000Z", status: "failed", message: "Directory unreachable" });
    const text = await panelText(t);
    expect(text).toContain("Last directory sync: 2026-12-04 08:15 (UTC)");
    expect(text).toContain("Last attempt failed at 2026-12-05 10:00 (UTC): Directory unreachable");
    const api = (await (await t.as("admin").get("/api/status")).json()) as ReturnType<typeof buildStatus>;
    expect(api.lastSync).toEqual({
      lastSuccessAt: "2026-12-04T08:15:00.000Z",
      lastAttempt: { at: "2026-12-05T10:00:00.000Z", ok: false, reason: "Directory unreachable" },
    });
    setSync(t, { attempt: "2026-12-05T11:00:00.000Z", success: "2026-12-05T11:00:00.000Z", status: "ok", message: "ok" });
    expect(await panelText(t)).not.toContain("attempt failed");
  });

  it("AC-8.5 with 10 active, 2 inactive, 4 linked active and 1 linked inactive people the panel shows 4 of 10 people have linked Discord", async () => {
    const t = await app();
    const ids: number[] = [];
    for (let i = 1; i <= 12; i++) {
      const p = insertPerson(t.db, { email: `p${i}@example.org`, displayName: `P ${i}`, role: i === 1 ? "admin" : "team" }, NOW);
      ids.push(p.id);
      if (i > 10) t.db.prepare("UPDATE people SET active = 0 WHERE id = ?").run(p.id);
    }
    const link = (personId: number, verified: number, n: number) =>
      t.db
        .prepare(
          "INSERT INTO linked_accounts (person_id, tool, username, external_id, verified, source, created_at, updated_at) VALUES (?, 'discord', ?, ?, ?, 'self', ?, ?)",
        )
        .run(personId, `u${n}`, `${1000 + n}`, verified, NOW, NOW);
    for (const i of [2, 3, 4, 5]) link(ids[i]!, 1, i);
    link(ids[10]!, 1, 11); // inactive
    link(ids[6]!, 0, 7); // active but unverified: not counted
    expect(await panelText(t)).toContain("4 of 10 people have linked Discord");
    expect(buildStatus({ db: t.db, config: t.config, clock: t.clock }).discordLinked).toEqual({ linked: 4, active: 10 });
  });

  it("AC-8.6 Check now re-checks Discord and Claude, not Google, and updates the lines; Board and Team members get 403 and the fakes record no call", async () => {
    const t = await app();
    setDiscordServerId(t.db, "123456789012345678", t.clock.now());
    for (const role of ["board", "team"] as const) {
      expect((await t.as(role).post("/status/check", {})).status).toBe(403);
    }
    expect((await t.anonymous.post("/status/check", {})).status).toBe(401);
    noCalls(t);
    t.fakes.claude.respondWith({ ok: false, reason: "unreachable" });
    const res = await t.as("admin").post("/status/check", {});
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    expect(t.fakes.discord.calls.map((c) => c.method)).toEqual(["checkConnection"]);
    expect(t.fakes.claude.calls).toHaveLength(1);
    expect(t.fakes.googleDirectory.calls).toEqual([]);
    const text = await panelText(t);
    expect(text).toMatch(/Discord<\/strong>: Connected/);
    expect(text).toContain("Claude</strong>: Problem: Cannot reach Claude");
  });

  it("AC-8.6 loading the panel and GET /api/status make no call to the Discord, Claude or Google fakes", async () => {
    const t = await app();
    setDiscordServerId(t.db, "123456789012345678", t.clock.now());
    const admin = t.as("admin");
    expect((await admin.get("/")).status).toBe(200);
    expect((await admin.get("/panels/status")).status).toBe(200);
    expect((await admin.get("/api/status")).status).toBe(200);
    noCalls(t);
  });

  it("AC-8.7 GET /api/status is 403 for Board and Team members and 401 signed out", async () => {
    const t = await app();
    expect((await t.as("board").get("/api/status")).status).toBe(403);
    expect((await t.as("team").get("/api/status")).status).toBe(403);
    expect((await t.anonymous.get("/api/status")).status).toBe(401);
    expect((await t.as("admin").get("/api/status")).status).toBe(200);
  });

  it("AC-8.7 the home page for Board and Team members has no status text and a direct request for the panel is 403", async () => {
    const t = await app();
    for (const role of ["board", "team"] as const) {
      const page = await (await t.as(role).get("/")).text();
      expect(page).not.toContain("Check now");
      expect(page).not.toContain("have linked Discord");
      expect((await t.as(role).get("/panels/status")).status).toBe(403);
    }
    const admin = await (await t.as("admin").get("/")).text();
    expect(admin).toContain("Check now");
    expect(admin.indexOf('id="panel-status"')).toBeLessThan(admin.indexOf('id="panel-help"'));
  });

  it("times in the panel use the configured time zone", async () => {
    const t = await app();
    setSetting(t.db, "time_zone", "Asia/Tokyo", t.clock.now());
    setSync(t, { attempt: "2026-12-05T09:00:00.000Z", success: "2026-12-05T09:00:00.000Z", status: "ok", message: "ok" });
    expect(await panelText(t)).toContain("2026-12-05 18:00 (Asia/Tokyo)");
  });

  it("B-13 a connected Google line shows when the last sync succeeded, and says so when a newer attempt has not finished", async () => {
    const t = await app();
    setSync(t, { attempt: "2026-12-05T10:00:00.000Z", success: "2026-12-05T10:00:00.000Z", status: "ok", message: "Synced 3 people" });
    expect(buildStatus({ db: t.db, config: t.config, clock: t.clock }).google).toEqual({ state: "connected", message: "Connected", checkedAt: "2026-12-05T10:00:00.000Z" });

    // A newer attempt has started (or the process died mid-sync): the line still shows the SUCCESS time, with a note.
    setSync(t, { attempt: "2026-12-05T10:20:00.000Z", success: "2026-12-05T10:00:00.000Z", status: "ok", message: "Synced 3 people" });
    expect(buildStatus({ db: t.db, config: t.config, clock: t.clock }).google).toEqual({
      state: "connected",
      message: "Connected; a newer sync has not finished",
      checkedAt: "2026-12-05T10:00:00.000Z",
    });
    expect(await panelText(t)).toContain("2026-12-05 10:00 (UTC)");
    expect(await panelText(t)).not.toContain("10:20");
  });
});
