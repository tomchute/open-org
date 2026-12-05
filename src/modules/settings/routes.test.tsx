import { afterEach, describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import { SENTINELS } from "../../../test/helpers/config.js";
import { makeTempDbFile } from "../../../test/helpers/db.js";
import settings from "./index.js";

/** A form post with repeated fields (the test client sends one value per name). */
function postForm(client: { request: (p: string, i?: RequestInit) => Promise<Response> }, path: string, fields: [string, string][]) {
  return client.request(path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
}

const pages = ["/settings", "/settings/general", "/settings/claude"];

describe("settings routes", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
  });

  it("AC-6.8 GET /settings, GET and PUT /api/settings, POST /settings/claude/test and GET /settings/claude return 403 to Board and Team members and 401 signed out", async () => {
    const t = await buildTestApp({ modules: [settings] });
    const calls: [string, (c: typeof t.anonymous) => Promise<Response>][] = [
      ["GET /settings", (c) => c.get("/settings")],
      ["GET /settings/general", (c) => c.get("/settings/general")],
      ["POST /settings/general", (c) => c.post("/settings/general", { timeZone: "UTC", workingDays: "Monday" })],
      ["GET /settings/claude", (c) => c.get("/settings/claude")],
      ["POST /settings/claude/test", (c) => c.post("/settings/claude/test", {})],
      ["GET /api/settings", (c) => c.get("/api/settings")],
      ["PUT /api/settings", (c) => c.put("/api/settings", { timeZone: "UTC", workingDays: ["Monday"] }, { format: "json" })],
    ];
    for (const [label, call] of calls) {
      expect(await call(t.as("board")).then((r) => [label, r.status]), label).toEqual([label, 403]);
      expect(await call(t.as("team")).then((r) => [label, r.status]), label).toEqual([label, 403]);
      const anon = (await call(t.anonymous)).status;
      // the shell redirects a signed-out page GET to /login and answers everything else 401
      expect(anon, label).toBe(label.startsWith("GET /settings") ? 302 : 401);
      expect((await call(t.as("admin"))).status, label).toBeLessThan(400);
    }
    expect(t.fakes.claude.calls).toHaveLength(1); // only the Admin's test press
  });

  it("AC-5.6 only an Admin can run the Claude test and the fake records no call for the others", async () => {
    const t = await buildTestApp({ modules: [settings] });
    for (const role of ["board", "team"] as const) {
      expect((await t.as(role).post("/settings/claude/test", {})).status).toBe(403);
    }
    expect((await t.anonymous.post("/settings/claude/test", {})).status).toBe(401);
    expect(t.fakes.claude.calls).toEqual([]);
    const res = await t.as("admin").post("/settings/claude/test", {});
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/settings/claude?msg=tested");
    expect(t.fakes.claude.calls).toHaveLength(1);
  });

  it("AC-5.3 the Claude page and every settings response contain no key, offer no key field, and a POST carrying apiKey changes nothing and the fake still receives the environment key", async () => {
    const t = await buildTestApp({ modules: [settings] });
    const admin = t.as("admin");
    for (const p of pages) {
      const html = await (await admin.get(p)).text();
      expect(html).not.toContain(SENTINELS.anthropicApiKey);
      expect(html).not.toMatch(/name="apiKey"|name="api_key"|type="password"/i);
    }
    const res = await admin.post("/settings/claude/test", { apiKey: "sk-ant-ATTACKER-9999" });
    expect(res.status).toBe(303);
    expect(t.fakes.claude.calls).toEqual([{ method: "testKey", args: [{ apiKey: SENTINELS.anthropicApiKey, model: "model-example-0" }] }]);
    const jsonRes = await admin.post("/settings/claude/test", { apiKey: "sk-ant-ATTACKER-9999" }, { format: "json" });
    expect(JSON.stringify(await jsonRes.text())).not.toContain("sk-ant");
    expect(JSON.stringify(t.db.prepare("SELECT * FROM settings").all())).not.toContain("sk-ant");
    expect(t.logLines.join("\n")).not.toContain("sk-ant");
    const api = await (await admin.get("/api/settings")).text();
    expect(api).not.toContain("sk-ant");
  });

  it("AC-6.9 the secrets table shows Present or Missing for each of the six secrets and the read-only domain, base URL and first-Admin email; with sentinel values set no sentinel appears in any settings page", async () => {
    const t = await buildTestApp({ modules: [settings] });
    const html = await (await t.as("admin").get("/settings")).text();
    expect((html.match(/<td>Present<\/td>/g) ?? []).length).toBe(6);
    expect(html).not.toContain("<td>Missing</td>");
    expect(html).toContain("example.org");
    expect(html).toContain("http://localhost:3000");
    expect(html).toContain("first.admin@example.org");
    for (const label of ["Google service account key", "Discord bot token", "Discord client secret", "Google client secret", "Claude (Anthropic) key", "Session secret"]) {
      expect(html).toContain(label);
    }
    for (const p of pages) {
      const body = await (await t.as("admin").get(p)).text();
      for (const s of Object.values(SENTINELS)) expect(body).not.toContain(s);
      expect(body).not.toContain("SENTINEL");
    }
    const noKey = await buildTestApp({ modules: [settings], config: { anthropic: {} } });
    const missing = await (await noKey.as("admin").get("/settings")).text();
    expect(missing).toContain("<td>Missing</td>");
    expect((missing.match(/<td>Present<\/td>/g) ?? []).length).toBe(5);
  });

  it("AC-6.5 an invalid time zone or an empty working-day list is refused with a reason and the previous value stays", async () => {
    const t = await buildTestApp({ modules: [settings] });
    const admin = t.as("admin");
    expect((await postForm(admin, "/settings/general", [["timeZone", "Europe/London"], ["workingDays", "Tuesday"], ["workingDays", "Thursday"]])).status).toBe(303);
    const bad = await admin.post("/settings/general", { timeZone: "Mars/Base", workingDays: "Monday" });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toMatch(/not a time zone name/);
    const empty = await admin.post("/settings/general", { timeZone: "Europe/Paris" });
    expect(empty.status).toBe(400);
    expect(await empty.text()).toMatch(/at least one working day/);
    const put = await admin.put("/api/settings", { timeZone: "Mars/Base", workingDays: ["Monday"] }, { format: "json" });
    expect(put.status).toBe(400);
    const putEmpty = await admin.put("/api/settings", { timeZone: "UTC", workingDays: [] }, { format: "json" });
    expect(putEmpty.status).toBe(400);
    expect(await (await admin.get("/api/settings")).json()).toEqual({ timeZone: "Europe/London", workingDays: ["Tuesday", "Thursday"] });
  });

  it("AC-6.5 hostile values are escaped when a refused form is shown again", async () => {
    const t = await buildTestApp({ modules: [settings] });
    const res = await t.as("admin").post("/settings/general", { timeZone: '"><script>alert(1)</script>', workingDays: "Monday" });
    const html = await res.text();
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;script&gt;");
  });

  it("a state-changing request without the CSRF token is refused", async () => {
    const t = await buildTestApp({ modules: [settings] });
    const res = await t.as("admin").post("/settings/general", { timeZone: "UTC", workingDays: "Monday" }, { raw: true });
    expect(res.status).toBe(403);
    expect((await t.as("admin").post("/settings/claude/test", {}, { raw: true })).status).toBe(403);
    expect(t.fakes.claude.calls).toEqual([]);
  });

  it("AC-6.6 saved settings are visible after the module is recreated on the same database", async () => {
    const f = makeTempDbFile();
    cleanups.push(f.cleanup);
    const first = await buildTestApp({ modules: [settings], db: f.db });
    expect((await first.as("admin").put("/api/settings", { timeZone: "Europe/London", workingDays: ["Monday", "Friday"] }, { format: "json" })).status).toBe(200);
    const second = await buildTestApp({ modules: [settings], db: f.db });
    expect(await (await second.as("admin").get("/api/settings")).json()).toEqual({ timeZone: "Europe/London", workingDays: ["Monday", "Friday"] });
    const html = await (await second.as("admin").get("/settings/general")).text();
    expect(html).toContain('value="Europe/London"');
  });

  it("opening /settings and /settings/claude makes no call to the Claude or Discord fakes", async () => {
    const t = await buildTestApp({ modules: [settings] });
    for (const p of pages) expect((await t.as("admin").get(p)).status).toBe(200);
    expect(t.fakes.claude.calls).toEqual([]);
    expect(t.fakes.discord.calls).toEqual([]);
  });

  it("AC-5.1 the Claude page states Not connected when the key is missing", async () => {
    const t = await buildTestApp({ modules: [settings], config: { anthropic: { model: "model-example-0" } } });
    const admin = t.as("admin");
    await admin.post("/settings/claude/test", {});
    const html = await (await admin.get("/settings/claude")).text();
    expect(html).toContain("Not connected: no key set for this install");
    expect(t.fakes.claude.calls).toEqual([]);
  });

  it("AC-5.4 the Claude page shows the plain failure text after a failed test", async () => {
    const t = await buildTestApp({ modules: [settings] });
    t.fakes.claude.respondWith({ ok: false, reason: "invalid_key" });
    const admin = t.as("admin");
    await admin.post("/settings/claude/test", {});
    const html = await (await admin.get("/settings/claude")).text();
    expect(html).toContain("Claude rejected this key. The key is probably wrong or revoked.");
    t.fakes.claude.respondWith({ ok: false, reason: "unreachable" });
    await admin.post("/settings/claude/test", {});
    expect(await (await admin.get("/settings/claude")).text()).toContain("Cannot reach Claude from this server");
  });

  it("B-17 the Google key's test button says it runs a sync, which changes data", async () => {
    const t = await buildTestApp({ modules: [settings] });
    const html = await (await t.as("admin").get("/settings")).text();
    expect(html).toContain("Sync now (tests the key)");
    expect(html).toMatch(/action="\/sync\/run"[\s\S]*?Sync now \(tests the key\)/);
  });
});
