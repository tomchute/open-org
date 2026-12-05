import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/cli.js";
import { openDatabase, type Db } from "../../src/db/connection.js";
import { defaultMigrationsDir, migrate } from "../../src/db/migrate.js";
import type { DirectoryUser } from "../../src/ports/google-directory.js";
import { buildTestApp, type TestApp } from "../helpers/app.js";
import { exampleConfig, SENTINELS } from "../helpers/config.js";
import { signIn, type SignedInClient } from "../helpers/sign-in.js";

const GUILD = "9000000000000000001";
const FIRST_ADMIN = "first.admin@example.org";

const dirs: string[] = [];
const dbs: Db[] = [];
afterEach(() => {
  for (const d of dbs.splice(0)) {
    try {
      d.close();
    } catch {
      // already closed
    }
  }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-restore-"));
  dirs.push(d);
  return d;
}

function openAt(dataDir: string): Db {
  const db = openDatabase(path.join(dataDir, "openorg.db"));
  dbs.push(db);
  migrate(db, defaultMigrationsDir());
  return db;
}

const directory: DirectoryUser[] = [
  { id: "gid-1", primaryEmail: FIRST_ADMIN, fullName: "First Admin", suspended: false, archived: false },
  { id: "gid-2", primaryEmail: "bea@example.org", fullName: "Bea Example", suspended: false, archived: false },
  { id: "gid-3", primaryEmail: "carl@example.org", fullName: "Carl Example", suspended: false, archived: false },
  { id: "gid-4", primaryEmail: "dina@example.org", fullName: "Dina Example", suspended: false, archived: false },
  { id: "gid-5", primaryEmail: "eli@example.org", fullName: "Eli Example", suspended: false, archived: false },
];

interface PersonJson {
  email: string;
  role: string;
  active: boolean;
  links: { tool: string; username: string; externalId: string }[];
}

async function people(admin: SignedInClient): Promise<PersonJson[]> {
  const res = await admin.get("/api/people", { headers: { accept: "application/json" } });
  expect(res.status).toBe(200);
  return ((await res.json()) as { people: PersonJson[] }).people.sort((a, b) => a.email.localeCompare(b.email));
}

const SECRETS = [
  SENTINELS.googleClientSecret,
  "SENTINEL-service-account-key-0002",
  SENTINELS.discordBotToken,
  SENTINELS.discordClientSecret,
  SENTINELS.anthropicApiKey,
  SENTINELS.sessionSecret,
];

function expectNoSecret(label: string, bytes: Buffer): void {
  const text = bytes.toString("latin1");
  for (const secret of SECRETS) expect(text.includes(secret), `${label} contains a secret`).toBe(false);
}

describe("backup and restore, end to end", () => {
  it("AC-1.3 after backup and restore into an empty data directory the same Admin signs in and the 5 people (the first Admin among them), their roles, the Discord link, the link and the time zone are all present, and the Claude test succeeds without any key stored", async () => {
    // ---- Install A: a database on disk, real sign-in, fake services.
    const dataA = tmp();
    const dbA = openAt(dataA);
    const config = exampleConfig({ dataDir: dataA });
    const a: TestApp = await buildTestApp({ realAuth: true, db: dbA, config, now: "2026-12-05T09:00:00Z" });

    const admin = await signIn(a, { email: FIRST_ADMIN, name: "First Admin" });
    a.fakes.googleDirectory.setUsers(directory);
    expect((await admin.post("/sync/run", {}, { headers: { accept: "application/json" } })).status).toBe(200);

    // The first Admin is one of the five, not a sixth; the sync gave them their directory ID.
    const synced = await people(admin);
    expect(synced).toHaveLength(5);
    expect(synced.find((p) => p.email === FIRST_ADMIN)?.role).toBe("admin");
    expect(synced.filter((p) => p.active)).toHaveLength(5);

    // Make Carl a Board member, so roles are not all the default.
    const carl = (dbA.prepare("select id from people where email = 'carl@example.org'").get() as { id: number }).id;
    expect((await admin.post(`/people/${carl}/role`, { role: "board" }, { headers: { accept: "application/json" } })).status).toBe(200);

    // The Discord server, then Bea links her own Discord account.
    a.fakes.discord.setBotGuilds([GUILD]);
    expect((await admin.post("/settings/discord/server", { serverId: GUILD }, { headers: { accept: "application/json" } })).status).toBe(200);
    a.fakes.discord.setIdentity("code-bea", { id: "1001", username: "bea-on-discord" });
    a.fakes.discord.setMembers(GUILD, ["1001"]);
    const bea = await signIn(a, { email: "bea@example.org", name: "Bea Example" });
    const start = await bea.post("/link/discord/start");
    expect(start.status).toBe(303);
    const state = new URL(start.headers.get("location") as string).searchParams.get("state");
    const linked = await bea.get(`/link/discord/callback?code=code-bea&state=${state}`);
    expect(linked.status).toBe(303);

    // The Admin sends the test message to Bea.
    const beaId = (dbA.prepare("select id from people where email = 'bea@example.org'").get() as { id: number }).id;
    const sent = await admin.post("/settings/discord/test-message", { personId: String(beaId) }, { headers: { accept: "application/json" } });
    expect(sent.status).toBe(200);
    expect(a.fakes.discord.directMessages).toHaveLength(1);
    expect(a.fakes.discord.directMessages[0]?.userId).toBe("1001");

    // A link on the Control Centre and a time zone.
    const added = await admin.post("/links", { label: "Board papers", url: "https://drive.example.org/folders/board", kind: "drive" }, { headers: { accept: "application/json" } });
    expect(added.status).toBe(201);
    const saved = await admin.put("/api/settings", { timeZone: "Europe/London", workingDays: ["Monday", "Tuesday", "Wednesday", "Thursday"] }, { format: "json" });
    expect(saved.status).toBe(200);

    // The Claude test uses the key from the environment.
    const claudeA = await admin.post("/settings/claude/test", {}, { headers: { accept: "application/json" } });
    expect(await claudeA.json()).toMatchObject({ state: "connected" });
    expect(a.fakes.claude.calls[0]?.args[0]).toEqual({ apiKey: SENTINELS.anthropicApiKey, model: "model-example-0" });

    const beforePeople = await people(admin);
    expect(beforePeople).toHaveLength(5);

    // ---- Back up the LIVE database with the documented command.
    const out: string[] = [];
    const err: string[] = [];
    const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l) };
    expect(await runCli(["backup"], { OPEN_ORG_DATA_DIR: dataA }, io)).toBe(0);
    expect(err).toEqual([]);
    const backupFile = out[0] as string;
    expect(backupFile.startsWith(path.join(dataA, "backups") + path.sep)).toBe(true);

    // Secrets are on neither the database, its wal file nor the backup (AC-1.6).
    expectNoSecret("database file", fs.readFileSync(path.join(dataA, "openorg.db")));
    const wal = path.join(dataA, "openorg.db-wal");
    if (fs.existsSync(wal)) expectNoSecret("wal file", fs.readFileSync(wal));
    expectNoSecret("backup file", fs.readFileSync(backupFile));
    dbA.close();
    expectNoSecret("database file after close", fs.readFileSync(path.join(dataA, "openorg.db")));

    // ---- Restore into an empty data directory, with the stop-first warning.
    const dataB = path.join(tmp(), "new-server-data");
    const restoreOut: string[] = [];
    const restoreErr: string[] = [];
    const code = await runCli(["restore", backupFile], { OPEN_ORG_DATA_DIR: dataB }, { out: (l) => restoreOut.push(l), err: (l) => restoreErr.push(l) });
    expect(code).toBe(0);
    expect(restoreErr[0]).toBe("Make sure Open Org is stopped before restoring.");
    expect(fs.existsSync(path.join(dataB, "openorg.db"))).toBe(true);

    // ---- Install B: the restored file, the same configuration, fresh fakes.
    const dbB = openAt(dataB);
    const b = await buildTestApp({ realAuth: true, db: dbB, config: exampleConfig({ dataDir: dataB }), now: "2026-12-05T10:00:00Z" });
    const adminB = await signIn(b, { email: FIRST_ADMIN, name: "First Admin" });

    const afterPeople = await people(adminB);
    expect(afterPeople).toHaveLength(5);
    expect(afterPeople.map((p) => [p.email, p.role, p.active])).toEqual(beforePeople.map((p) => [p.email, p.role, p.active]));
    expect(afterPeople.find((p) => p.email === FIRST_ADMIN)?.role).toBe("admin");
    expect(afterPeople.find((p) => p.email === "carl@example.org")?.role).toBe("board");
    expect(afterPeople.find((p) => p.email === "bea@example.org")?.links).toEqual([expect.objectContaining({ tool: "discord", externalId: "1001", username: "bea-on-discord" })]);

    // AC-6.6: saved settings survive.
    const settings = (await (await adminB.get("/api/settings", { headers: { accept: "application/json" } })).json()) as { timeZone: string; workingDays: string[] };
    expect(settings.timeZone).toBe("Europe/London");
    expect(settings.workingDays).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday"]);
    const linksPage = await adminB.get("/links");
    expect(linksPage.status).toBe(200);
    expect(await linksPage.text()).toContain("Board papers");
    const savedServer = dbB.prepare("select value from settings where key like '%discord%'").all();
    expect(savedServer.length).toBeGreaterThan(0);

    // The Claude test works against the fake using the key from the environment; nothing was stored.
    const claudeB = await adminB.post("/settings/claude/test", {}, { headers: { accept: "application/json" } });
    expect(await claudeB.json()).toMatchObject({ state: "connected" });
    expect(b.fakes.claude.calls[0]?.args[0]).toEqual({ apiKey: SENTINELS.anthropicApiKey, model: "model-example-0" });

    // The restored database holds no secret either.
    dbB.close();
    expectNoSecret("restored database", fs.readFileSync(path.join(dataB, "openorg.db")));
  });

  it("AC-1.6 no sentinel secret is found in the database file, its wal file or the backup archive after sign-in, sync, link, test message and Claude test", async () => {
    const dataDir = tmp();
    const db = openAt(dataDir);
    const t = await buildTestApp({ realAuth: true, db, config: exampleConfig({ dataDir }) });
    const admin = await signIn(t, { email: FIRST_ADMIN, name: "First Admin" });
    t.fakes.googleDirectory.setUsers(directory);
    await admin.post("/sync/run", {}, { headers: { accept: "application/json" } });
    t.fakes.discord.setBotGuilds([GUILD]);
    await admin.post("/settings/discord/server", { serverId: GUILD });
    t.fakes.discord.setIdentity("code-x", { id: "2002", username: "carl-d" });
    t.fakes.discord.setMembers(GUILD, ["2002"]);
    const carl = await signIn(t, { email: "carl@example.org", name: "Carl Example" });
    const start = await carl.post("/link/discord/start");
    const state = new URL(start.headers.get("location") as string).searchParams.get("state");
    await carl.get(`/link/discord/callback?code=code-x&state=${state}`);
    const carlId = (db.prepare("select id from people where email = 'carl@example.org'").get() as { id: number }).id;
    await admin.post("/settings/discord/test-message", { personId: String(carlId) });
    await admin.post("/settings/claude/test", {});
    expect(t.fakes.discord.directMessages).toHaveLength(1);
    expect(t.fakes.claude.calls).toHaveLength(1);

    const io = { out: () => undefined, err: () => undefined };
    expect(await runCli(["backup", "--out", path.join(dataDir, "archive.db")], { OPEN_ORG_DATA_DIR: dataDir }, io)).toBe(0);

    // The sentinels were really in play: the logs saw them redacted, and the Claude call received the key.
    expect(t.fakes.claude.calls[0]?.args[0]).toMatchObject({ apiKey: SENTINELS.anthropicApiKey });
    for (const line of t.logLines) for (const secret of SECRETS) expect(line.includes(secret)).toBe(false);

    for (const name of ["openorg.db", "openorg.db-wal", "openorg.db-shm", "archive.db"]) {
      const file = path.join(dataDir, name);
      if (fs.existsSync(file)) expectNoSecret(name, fs.readFileSync(file));
    }
    db.close();
    expectNoSecret("openorg.db after close", fs.readFileSync(path.join(dataDir, "openorg.db")));
  });
  it("AC-6.6 saved settings survive the restore", async () => {
    const dataA = tmp();
    const dbA = openAt(dataA);
    const a = await buildTestApp({ realAuth: true, db: dbA, config: exampleConfig({ dataDir: dataA }) });
    const admin = await signIn(a, { email: FIRST_ADMIN, name: "First Admin" });
    const saved = await admin.put("/api/settings", { timeZone: "Pacific/Auckland", workingDays: ["Tuesday", "Friday"] }, { format: "json" });
    expect(saved.status).toBe(200);
    const io = { out: () => undefined, err: () => undefined };
    expect(await runCli(["backup", "--out", path.join(dataA, "settings.db")], { OPEN_ORG_DATA_DIR: dataA }, io)).toBe(0);
    dbA.close();

    const dataB = tmp();
    expect(await runCli(["restore", path.join(dataA, "settings.db")], { OPEN_ORG_DATA_DIR: dataB }, io)).toBe(0);
    const b = await buildTestApp({ realAuth: true, db: openAt(dataB), config: exampleConfig({ dataDir: dataB }) });
    const adminB = await signIn(b, { email: FIRST_ADMIN, name: "First Admin" });
    const settings = await adminB.get("/api/settings", { headers: { accept: "application/json" } });
    expect(await settings.json()).toEqual({ timeZone: "Pacific/Auckland", workingDays: ["Tuesday", "Friday"] });
  });
});
