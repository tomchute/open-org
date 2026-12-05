import { describe, expect, it } from "vitest";
import { discordStateFrom } from "../helpers/discord-link.js";
import { DirectoryError } from "../../src/ports/index.js";
import type { DmFailure } from "../../src/ports/discord.js";
import { findByEmail } from "../../src/modules/registry/people.js";
import type { Role } from "../../src/web/types.js";
import { buildTestApp, type TestClient } from "../helpers/app.js";
import { SENTINELS } from "../helpers/config.js";
import { signIn, startSignIn } from "../helpers/sign-in.js";
import fs from "node:fs";
import { unlistedWildcardRoutes } from "../helpers/routes.js";
import os from "node:os";
import path from "node:path";
import { runCli } from "../../src/cli.js";
import { DATABASE_FILE } from "../../src/db/backup.js";
import { openDatabase } from "../../src/db/connection.js";
import { defaultMigrationsDir, migrate } from "../../src/db/migrate.js";
import { run } from "../../src/main.js";
import { makeFakes } from "../fakes/index.js";

/**
 * Secret sweep. Every response the assembled application gives during the whole file is recorded (body,
 * every header, redirect location) next to every log line, and none may contain any sentinel secret in
 * any encoding a page or a header could plausibly carry it.
 */

const SERVER_ID = "123456789012345678";

const t = await buildTestApp({ realAuth: true });

interface Recorded {
  what: string;
  status: number;
  headers: [string, string][];
  body: string;
}
const recorded: Recorded[] = [];
const realFetch = t.app.fetch.bind(t.app);
t.app.fetch = async (req: Request) => {
  const res = await realFetch(req);
  const copy = res.clone();
  const headers: [string, string][] = [];
  copy.headers.forEach((v, k) => headers.push([k, v]));
  recorded.push({ what: `${req.method} ${new URL(req.url).pathname}`, status: res.status, headers, body: await copy.text() });
  return res;
};

/** Every form a secret might take on the wire: raw, URL-encoded, JSON-escaped, and the distinctive core. */
function needlesFor(secret: string): string[] {
  const out = new Set<string>([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1), secret.replace(/\n/g, "\\n")]);
  for (const line of secret.split("\n")) if (line.length > 10 && !line.startsWith("-----")) out.add(line);
  return [...out];
}
const NEEDLES: { name: string; needle: string }[] = [
  ...Object.entries(SENTINELS).flatMap(([name, secret]) => needlesFor(secret).map((needle) => ({ name, needle }))),
  { name: "privateKey", needle: "BEGIN PRIVATE KEY" },
  { name: "anthropicApiKey", needle: "sk-ant-" },
];

/** Everything written to stderr and stdout by start-up and the command line during the sweep (B-6). */
const consoleLines: string[] = [];

function leaks(): string[] {
  const found: string[] = [];
  consoleLines.forEach((line, i) => {
    for (const { name, needle } of NEEDLES) if (line.includes(needle)) found.push(`console line ${i} contains ${name}`);
  });
  for (const r of recorded) {
    for (const { name, needle } of NEEDLES) {
      if (r.body.includes(needle)) found.push(`${r.what} body contains ${name}`);
      for (const [k, v] of r.headers) if (v.includes(needle) || k.includes(needle)) found.push(`${r.what} header ${k} contains ${name}`);
    }
  }
  t.logLines.forEach((line, i) => {
    for (const { name, needle } of NEEDLES) if (line.includes(needle)) found.push(`log line ${i} contains ${name}`);
  });
  return [...new Set(found)];
}

// ---- the journey -------------------------------------------------------------------------------------
const user = (id: string, email: string, name: string) => ({ id, primaryEmail: email, fullName: name, suspended: false, archived: false });
t.fakes.googleDirectory.setUsers([
  user("d1", "first.admin@example.org", "First Admin"),
  user("d2", "board.person@example.org", "Board Person"),
  user("d3", "team.person@example.org", "Team Person"),
]);
const admin = await signIn(t, { email: "first.admin@example.org" });
await admin.post("/sync/run", {});
const boardId = findByEmail(t.db, "board.person@example.org")!.id;
await admin.post(`/people/${boardId}/role`, { role: "board" });
const board = await signIn(t, { email: "board.person@example.org" });
const team = await signIn(t, { email: "team.person@example.org" });
const clients: Record<Role, TestClient> = { admin, board, team };

// Discord: set the server, let the board member link an account, send the test message.
t.fakes.discord.setBotGuilds([SERVER_ID]);
t.fakes.discord.setMembers(SERVER_ID, ["2001", "2002"]);
await admin.post("/settings/discord/server", { serverId: SERVER_ID });
async function linkDiscord(client: TestClient, id: string, username: string): Promise<void> {
  const start = await client.post("/link/discord/start", {});
  const state = await discordStateFrom(start);
  const code = `dcode-${id}`;
  t.fakes.discord.setIdentity(code, { id, username });
  await client.get(`/link/discord/callback?state=${encodeURIComponent(state)}&code=${code}`);
}
await linkDiscord(board, "2001", "board_user");
await linkDiscord(team, "2002", "team_user");
await admin.post("/settings/discord/test-message", { personId: boardId });
await admin.post("/settings/discord/check", {});
await admin.post("/settings/claude/test", {});
await admin.post("/status/check", {});
for (const p of ["/", "/settings", "/settings/general", "/settings/claude", "/settings/discord", "/people", `/people/${boardId}`, "/me", "/help", "/api/settings", "/api/status", "/api/people", "/api/me"]) {
  await admin.get(p, { headers: { accept: p.startsWith("/api") ? "application/json" : "text/html" } });
}

// Forced failures from each fake, each carrying a sentinel in its raw message to prove it is not echoed.
const raw = (what: string) => `${what} ${SENTINELS.privateKey} ${SENTINELS.anthropicApiKey} ${SENTINELS.discordBotToken} ${SENTINELS.googleClientSecret}`;
for (const kind of ["auth", "unreachable", "unknown"] as const) {
  t.fakes.googleDirectory.failAlways(new DirectoryError(kind, raw(`directory ${kind}`)));
  await admin.post("/sync/run", {});
  await admin.post("/sync/run", {}, { format: "json", headers: { accept: "application/json" } });
}
t.fakes.googleDirectory.failAlways(undefined);
t.fakes.googleDirectory.listUsersPage = () => Promise.reject(new Error(raw("directory crash")));
await admin.post("/sync/run", {});
for (const reason of ["invalid_token", "guild_unreachable", "unreachable"] as const) {
  t.fakes.discord.setConnection({ ok: false, reason });
  await admin.post("/settings/discord/check", {});
  await admin.post("/status/check", {});
}
t.fakes.discord.checkConnection = () => Promise.reject(new Error(raw("discord check crash")));
await admin.post("/settings/discord/check", {});
await admin.post("/status/check", {});
for (const reason of ["dm_closed", "missing_permission", "invalid_token", "unreachable", "unknown"] as DmFailure[]) {
  t.fakes.discord.failDmWith(reason);
  await admin.post("/settings/discord/test-message", { personId: boardId });
}
t.fakes.discord.sendDirectMessage = () => Promise.reject(new Error(raw("discord dm crash")));
await admin.post("/settings/discord/test-message", { personId: boardId });
t.fakes.discord.exchangeIdentity = () => Promise.reject(new Error(raw("discord exchange crash")));
await linkDiscord(await signIn(t, { email: "team.person@example.org" }), "2003", "x");
for (const reason of ["invalid_key", "rate_limited", "overloaded", "unreachable", "unknown"] as const) {
  t.fakes.claude.respondWith({ ok: false, reason });
  await admin.post("/settings/claude/test", {});
  await admin.post("/status/check", {});
}
t.fakes.claude.testKey = () => Promise.reject(new Error(raw("claude crash")));
await admin.post("/settings/claude/test", {});
await admin.post("/status/check", {});
const throwaway = await signIn(t, { email: "team.person@example.org" });
// Sign-in failures: an unknown code, a throwing exchange, a refused domain.
const failing = await startSignIn(t);
t.fakes.googleSignIn.exchangeCode = () => Promise.reject(new Error(raw("google exchange crash")));
await t.anonymous.get(`/auth/google/callback?state=${encodeURIComponent(failing.state)}&code=bad`, { headers: { cookie: failing.loginCookie } });
await t.anonymous.get("/auth/google/callback?error=access_denied");
await t.anonymous.get("/auth/google/callback");

// Start-up and command-line failures that carry every sentinel in their messages, with stderr captured.
{
  const sweepEnv = (dataDir: string): Record<string, string> => ({
    OPEN_ORG_BASE_URL: "https://open-org.example.org",
    OPEN_ORG_WORKSPACE_DOMAIN: "example.org",
    OPEN_ORG_FIRST_ADMIN_EMAIL: "first.admin@example.org",
    GOOGLE_CLIENT_ID: "client-id-example",
    GOOGLE_CLIENT_SECRET: SENTINELS.googleClientSecret,
    GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: "svc@project-example.iam.example.test", private_key: SENTINELS.privateKey }),
    GOOGLE_DELEGATED_ADMIN_EMAIL: "directory.admin@example.org",
    DISCORD_BOT_TOKEN: SENTINELS.discordBotToken,
    DISCORD_CLIENT_ID: "1001",
    DISCORD_CLIENT_SECRET: SENTINELS.discordClientSecret,
    OPEN_ORG_SESSION_SECRET: SENTINELS.sessionSecret,
    ANTHROPIC_API_KEY: SENTINELS.anthropicApiKey,
    OPEN_ORG_DATA_DIR: dataDir,
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-sweep-"));
  const everything = `${SENTINELS.privateKey} ${SENTINELS.anthropicApiKey} ${SENTINELS.discordBotToken} ${SENTINELS.googleClientSecret} ${SENTINELS.discordClientSecret} ${SENTINELS.sessionSecret}`;
  const sink = { out: (l: string) => consoleLines.push(l), err: (l: string) => consoleLines.push(l) };
  // A module whose start() fails with every secret in its message.
  const started = await run(sweepEnv(path.join(dir, "data")), sink, {
    ports: makeFakes().ports,
    listen: false,
    modules: [{ id: "explodes", register() {}, start: () => Promise.reject(new Error(`start failed ${everything}`)) }],
  });
  if (started.exitCode === 0) await started.stop();
  // A database that cannot be opened, the path of which names a secret.
  const blocker = path.join(dir, "blocker");
  fs.writeFileSync(blocker, "x");
  await run(sweepEnv(path.join(blocker, SENTINELS.sessionSecret)), sink, { ports: makeFakes().ports, listen: false });
  // Command-line failures whose messages name a secret.
  fs.mkdirSync(path.join(dir, "d1"));
  const d1 = openDatabase(path.join(dir, "d1", DATABASE_FILE));
  migrate(d1, defaultMigrationsDir());
  d1.close();
  await runCli(["backup", "--out", path.join(blocker, SENTINELS.discordBotToken, "x.db")], sweepEnv(path.join(dir, "d1")), sink);
  await runCli(["restore", path.join(dir, `${SENTINELS.googleClientSecret}.db`)], sweepEnv(path.join(dir, "d2")), sink);
  await runCli(["restore", path.join(blocker)], sweepEnv(path.join(blocker, SENTINELS.anthropicApiKey)), sink);
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---- the sweep proper --------------------------------------------------------------------------------
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const seen = new Set<string>();
const routes = t.app.hono.routes.filter((r) => {
  if (!METHODS.has(r.method) || r.path.includes("*")) return false;
  const k = `${r.method} ${r.path}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});
const fill = (p: string): string =>
  p.replace(":slug", "start").replace("/panels/:id", "/panels/status").replace("/links/:id", "/links/1").replace("/people/:id", `/people/${boardId}`).replace(":tool", "discord");

const BUTTONS = ["/sync/run", "/settings/discord/check", "/settings/discord/test-message", "/settings/claude/test", "/status/check"];
for (const who of ["anonymous", "board", "team", "admin"] as const) {
  for (const r of routes) {
    if (r.path === "/logout") continue; // would end the shared session; its response holds no data
    const client = who === "anonymous" ? t.anonymous : clients[who];
    const path = fill(r.path);
    const accept = r.path.startsWith("/api") ? { accept: "application/json" } : { accept: "text/html" };
    if (r.method === "GET") await client.get(path, { headers: accept });
    else if (r.method === "PUT" || r.method === "PATCH") await client.request(path, { method: r.method, headers: { ...accept, "content-type": "application/json" }, body: "{}" });
    else await client.post(path, BUTTONS.includes(r.path) ? { personId: boardId } : {}, { headers: accept });
  }
  // JSON flavour of every /api route
  for (const r of routes.filter((x) => x.method === "GET" && x.path.startsWith("/api"))) {
    const client = who === "anonymous" ? t.anonymous : clients[who];
    await client.get(fill(r.path) + (r.path === "/api/registry/lookup" ? "?tool=discord&id=2001" : ""), { headers: { accept: "application/json" } });
  }
}
// the logout response itself, with a throw-away session
await throwaway.post("/logout", {});

describe("secrets", () => {
  it("the journey exercised every kind of request: pages, APIs, tests, link flow and failures", () => {
    const seenPaths = new Set(recorded.map((r) => r.what));
    for (const p of ["GET /settings", "GET /api/settings", "GET /api/status", "POST /settings/claude/test", "POST /settings/discord/test-message", "GET /link/discord/callback", "POST /sync/run", "POST /status/check", "GET /auth/google/callback"]) {
      expect(seenPaths.has(p), p).toBe(true);
    }
    expect(recorded.length).toBeGreaterThan(200);
    expect(t.fakes.claude.calls.length).toBeGreaterThan(0);
    expect(t.fakes.discord.directMessages.length).toBeGreaterThan(0);
    expect(t.logLines.length).toBeGreaterThan(0);
    // The start-up and command-line failures printed something, so the console check below has text to look at.
    expect(consoleLines.some((l) => l.startsWith("Open Org could not start:"))).toBe(true);
    expect(consoleLines.some((l) => l.startsWith("The backup failed:"))).toBe(true);
    expect(consoleLines.some((l) => l.startsWith("The restore failed:"))).toBe(true);
  });

  it("the sentinels are really in use: the fakes were given them as configuration", () => {
    expect(t.config.anthropic.apiKey).toBe(SENTINELS.anthropicApiKey);
    expect(t.config.discord.botToken).toBe(SENTINELS.discordBotToken);
    expect(t.config.sessionSecret).toBe(SENTINELS.sessionSecret);
    const sent = t.fakes.claude.calls.map((c) => JSON.stringify(c.args)).join("");
    expect(sent).toContain(SENTINELS.anthropicApiKey);
  });

  it("the sweep sees console output too: a planted secret in a stderr line is found", () => {
    consoleLines.push(`Open Org could not start: ${SENTINELS.sessionSecret}`);
    const found = leaks();
    consoleLines.pop();
    expect(found.some((f) => /^console line \d+ contains sessionSecret$/.test(f))).toBe(true);
  });

  it("the sweep can see a secret: a planted one in a body and a header is found", () => {
    recorded.push({ what: "PLANT /x", status: 200, headers: [["x-leak", SENTINELS.discordBotToken]], body: `key ${SENTINELS.privateKey}` });
    const found = leaks();
    recorded.pop();
    expect(found).toContain("PLANT /x body contains privateKey");
    expect(found).toContain("PLANT /x header x-leak contains discordBotToken");
  });

  it("AC-6.10 no secret appears in any response, header, redirect or log line for any role", () => {
    expect(leaks()).toEqual([]);
  });

  it("AC-4.9 the Discord bot token and client secret appear in no response and no log line", () => {
    expect(leaks().filter((l) => /discord/i.test(l))).toEqual([]);
  });

  it("AC-5.2 the Anthropic key appears in no page, API response or log line, including every error case", () => {
    expect(leaks().filter((l) => /anthropic/i.test(l))).toEqual([]);
  });

  it("AC-6.9 the settings pages show a status for each secret and never a value", async () => {
    const page = await (await admin.get("/settings")).text();
    expect(page).toMatch(/Present|Missing/);
    expect(leaks()).toEqual([]);
  });

  it("B-16 the sweep visits every route: none is on ALL or under a wildcard unless it is a known middleware entry", () => {
    expect(unlistedWildcardRoutes(t.app.hono.routes)).toEqual([]);
  });

  it("no registered route returns the service-account key to any actor", () => {
    expect(leaks().filter((l) => /privateKey/.test(l))).toEqual([]);
  });

  it("no redirect location carries a secret", () => {
    const bad = recorded.filter((r) => r.headers.some(([k, v]) => k === "location" && NEEDLES.some((n) => v.includes(n.needle))));
    expect(bad.map((r) => r.what)).toEqual([]);
  });
});
