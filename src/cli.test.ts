import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { runCli, KEEP_BACKUPS, RESTORE_WARNING, type Io } from "./cli.js";
import { openDatabase } from "./db/connection.js";
import { defaultMigrationsDir, migrate } from "./db/migrate.js";
import { SENTINELS } from "../test/helpers/config.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-cli-"));
  dirs.push(d);
  return d;
}

function capture(): Io & { out_: string[]; err_: string[]; all: string[] } {
  const out_: string[] = [];
  const err_: string[] = [];
  const all: string[] = [];
  return {
    out_,
    err_,
    all,
    out: (l) => {
      out_.push(l);
      all.push(`out:${l}`);
    },
    err: (l) => {
      err_.push(l);
      all.push(`err:${l}`);
    },
  };
}

function makeData(people: number): string {
  const dir = tmp();
  const db = openDatabase(path.join(dir, "openorg.db"));
  migrate(db, defaultMigrationsDir());
  for (let i = 1; i <= people; i++) {
    db.prepare("INSERT INTO people (email, display_name, active, created_at, updated_at) VALUES (?, ?, 1, 'x', 'x')").run(`p${i}@example.org`, `P${i}`);
  }
  db.close();
  return dir;
}

function countPeople(dataDir: string): number {
  const db = new Database(path.join(dataDir, "openorg.db"), { readonly: true });
  try {
    return (db.prepare("SELECT count(*) AS n FROM people").get() as { n: number }).n;
  } finally {
    db.close();
  }
}

describe("runCli", () => {
  it("the CLI backup command writes under backups, prints the path, and keeps only the newest 14", async () => {
    const dir = makeData(2);
    const io = capture();
    let t = Date.parse("2026-12-05T10:00:00Z");
    const now = () => new Date((t += 1000));
    for (let i = 0; i < 17; i++) expect(await runCli(["backup"], { OPEN_ORG_DATA_DIR: dir }, io, now)).toBe(0);

    const files = fs.readdirSync(path.join(dir, "backups")).sort();
    expect(files).toHaveLength(KEEP_BACKUPS);
    expect(files[0]).toBe("openorg-2026-12-05T10-00-04Z.db");
    expect(files.at(-1)).toBe("openorg-2026-12-05T10-00-17Z.db");
    expect(io.out_).toHaveLength(17);
    expect(io.out_.at(-1)).toBe(path.join(dir, "backups", files.at(-1)!));
    expect(io.err_).toEqual([]);

    const out = path.join(tmp(), "named.db");
    expect(await runCli(["backup", "--out", out], { OPEN_ORG_DATA_DIR: dir }, capture())).toBe(0);
    expect(fs.existsSync(out)).toBe(true);
    expect(fs.readdirSync(path.join(dir, "backups"))).toHaveLength(KEEP_BACKUPS);
  });

  it("a backup with no database in the data directory fails plainly and creates nothing", async () => {
    const dir = tmp();
    const io = capture();
    expect(await runCli(["backup"], { OPEN_ORG_DATA_DIR: dir }, io)).toBe(1);
    expect(io.err_.join("\n")).toContain("There is no database to back up");
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("AC-1.3 the restore command prints the stop-Open-Org-first warning before it restores", async () => {
    const src = makeData(3);
    const backupPath = path.join(src, "b.db");
    expect(await runCli(["backup", "--out", backupPath], { OPEN_ORG_DATA_DIR: src }, capture())).toBe(0);

    const target = makeData(1);
    const io = capture();
    expect(await runCli(["restore", backupPath], { OPEN_ORG_DATA_DIR: target }, io)).toBe(0);
    expect(RESTORE_WARNING).toBe("Make sure Open Org is stopped before restoring.");
    expect(io.all[0]).toBe("err:Make sure Open Org is stopped before restoring.");
    expect(io.all.length).toBeGreaterThan(1);
    expect(countPeople(target)).toBe(3);
    expect(fs.readdirSync(target).some((n) => n.startsWith("pre-restore-"))).toBe(true);
  });

  it("restore with a missing or corrupt file fails with exit 1 and a plain message, and without a file argument it is a usage error", async () => {
    const target = makeData(1);
    const io = capture();
    expect(await runCli(["restore", path.join(target, "nope.db")], { OPEN_ORG_DATA_DIR: target }, io)).toBe(1);
    expect(io.err_.join("\n")).toContain("The restore failed: The backup file was not found.");
    expect(countPeople(target)).toBe(1);
    const usage = capture();
    expect(await runCli(["restore"], { OPEN_ORG_DATA_DIR: target }, usage)).toBe(2);
  });

  it("AC-1.2 check-config lists every missing variable by name, prints no value and exits 1; an unknown command exits 2", async () => {
    const io = capture();
    const env = { GOOGLE_CLIENT_SECRET: SENTINELS.googleClientSecret, OPEN_ORG_SESSION_SECRET: SENTINELS.sessionSecret, OPEN_ORG_BASE_URL: "http://example.org" };
    expect(await runCli(["check-config"], env, io)).toBe(1);
    const text = io.all.join("\n");
    for (const name of [
      "OPEN_ORG_WORKSPACE_DOMAIN",
      "OPEN_ORG_FIRST_ADMIN_EMAIL",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_SERVICE_ACCOUNT_KEY",
      "GOOGLE_DELEGATED_ADMIN_EMAIL",
      "DISCORD_BOT_TOKEN",
      "DISCORD_CLIENT_ID",
      "DISCORD_CLIENT_SECRET",
    ]) {
      expect(io.err_).toContain(`Missing: ${name}`);
    }
    expect(io.err_.some((l) => l.startsWith("Invalid: OPEN_ORG_BASE_URL"))).toBe(true);
    expect(text).not.toContain(SENTINELS.googleClientSecret);
    expect(text).not.toContain(SENTINELS.sessionSecret);
    expect(text).not.toContain("http://example.org");
    expect(io.out_).toEqual([]);

    const bad = capture();
    expect(await runCli(["frobnicate"], {}, bad)).toBe(2);
    expect(bad.err_.join("\n")).toContain("Usage:");
    expect(await runCli([], {}, capture())).toBe(2);
  });

  it("B-6 a backup or restore failure that carries a secret in its message prints it redacted", async () => {
    const dir = tmp();
    // A destination whose parent is a file: the error names the path, and the path holds a secret on purpose.
    const blocker = path.join(makeData(1), "backups-blocker");
    fs.writeFileSync(blocker, "x");
    const secretDir = path.join(blocker, SENTINELS.discordBotToken);
    const env = { OPEN_ORG_DATA_DIR: makeData(1), DISCORD_BOT_TOKEN: SENTINELS.discordBotToken, OPEN_ORG_SESSION_SECRET: SENTINELS.sessionSecret };
    const io = capture();
    expect(await runCli(["backup", "--out", path.join(secretDir, "x.db")], env, io)).toBe(1);
    expect(io.err_.join("\n")).toContain("The backup failed:");
    expect(io.err_.join("\n")).toContain("[redacted]");
    expect(io.all.join("\n")).not.toContain(SENTINELS.discordBotToken);

    // Restore: the data directory is a file whose name holds the secret.
    const fileAsDir = path.join(dir, SENTINELS.sessionSecret);
    fs.writeFileSync(fileAsDir, "x");
    const backup = path.join(dir, "b.db");
    expect(await runCli(["backup", "--out", backup], { OPEN_ORG_DATA_DIR: makeData(1) }, capture())).toBe(0);
    const io2 = capture();
    expect(await runCli(["restore", backup], { ...env, OPEN_ORG_DATA_DIR: fileAsDir }, io2)).toBe(1);
    expect(io2.err_.join("\n")).toContain("The restore failed:");
    expect(io2.all.join("\n")).not.toContain(SENTINELS.sessionSecret);
  });

  it("B-18 check-config reports an unedited .env.example placeholder as invalid, by variable name and without echoing it", async () => {
    const env = {
      OPEN_ORG_BASE_URL: "https://open-org.example.org",
      OPEN_ORG_WORKSPACE_DOMAIN: "example.org",
      OPEN_ORG_FIRST_ADMIN_EMAIL: "first.admin@example.org",
      GOOGLE_CLIENT_ID: "client-id-example",
      GOOGLE_CLIENT_SECRET: "replace-with-the-oauth-client-secret",
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: "svc@project-example.iam.example.test", private_key: "replace-with-the-private-key" }),
      GOOGLE_DELEGATED_ADMIN_EMAIL: "directory.admin@example.org",
      DISCORD_BOT_TOKEN: SENTINELS.discordBotToken,
      DISCORD_CLIENT_ID: "1001",
      DISCORD_CLIENT_SECRET: SENTINELS.discordClientSecret,
      OPEN_ORG_SESSION_SECRET: SENTINELS.sessionSecret,
    };
    const io = capture();
    expect(await runCli(["check-config"], env, io)).toBe(1);
    expect(io.err_).toEqual([
      "Invalid: GOOGLE_CLIENT_SECRET: still the placeholder from .env.example; replace it with your own value",
      "Invalid: GOOGLE_SERVICE_ACCOUNT_KEY: still the placeholder from .env.example; replace it with your own value",
    ]);
    expect(io.all.join("\n")).not.toContain("replace-with-the");
    const fixed = capture();
    expect(await runCli(["check-config"], { ...env, GOOGLE_CLIENT_SECRET: SENTINELS.googleClientSecret, GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: "svc@project-example.iam.example.test", private_key: SENTINELS.privateKey }) }, fixed)).toBe(0);
  });
});
