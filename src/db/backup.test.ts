import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { backupDatabase, restoreDatabase } from "./backup.js";
import { openDatabase, type Db } from "./connection.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";

const NOW = "2026-01-01T00:00:00.000Z";
const dirs: string[] = [];
const dbs: Db[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) {
    try {
      db.close();
    } catch {
      // already closed
    }
  }
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-backup-"));
  dirs.push(d);
  return d;
}

function liveDb(dir: string, migrations = defaultMigrationsDir()): Db {
  const db = openDatabase(path.join(dir, "openorg.db"));
  dbs.push(db);
  migrate(db, migrations);
  return db;
}

function addPerson(db: Db, n: number): void {
  db.prepare("INSERT INTO people (email, display_name, active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)").run(
    `person${n}@example.org`,
    `Person ${n}`,
    NOW,
    NOW,
  );
}

function rows(file: string, sql: string): unknown[] {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

describe("backupDatabase", () => {
  it("AC-1.3 a backup taken while a writer is mid-transaction passes integrity_check and holds a consistent snapshot", async () => {
    const dir = tmp();
    const db = liveDb(dir);
    for (let i = 1; i <= 5; i++) addPerson(db, i);
    // A second connection, as the running app would be, holds an open write transaction.
    const writer = openDatabase(path.join(dir, "openorg.db"));
    dbs.push(writer);
    writer.exec("BEGIN IMMEDIATE");
    addPerson(writer, 6);

    const dest = path.join(dir, "out", "copy.db");
    await backupDatabase(db, dest);
    writer.exec("COMMIT");

    expect(fs.readdirSync(path.join(dir, "out"))).toEqual(["copy.db"]);
    expect(rows(dest, "PRAGMA integrity_check")).toEqual([{ integrity_check: "ok" }]);
    expect(rows(dest, "SELECT email FROM people ORDER BY id")).toHaveLength(5);
    expect(rows(path.join(dir, "openorg.db"), "SELECT email FROM people")).toHaveLength(6);
  });
});

describe("restoreDatabase", () => {
  it("AC-1.3 restore into an empty data directory reproduces every row of the source database", async () => {
    const src = tmp();
    const db = liveDb(src);
    for (let i = 1; i <= 7; i++) addPerson(db, i);
    db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('time_zone', 'Europe/London', ?)").run(NOW);
    const backup = path.join(src, "b.db");
    await backupDatabase(db, backup);

    const target = path.join(tmp(), "fresh-data");
    await restoreDatabase({ backupFile: backup, dataDir: target, migrationsDir: defaultMigrationsDir() });

    const file = path.join(target, "openorg.db");
    expect(rows(file, "SELECT * FROM people ORDER BY id")).toEqual(rows(path.join(src, "openorg.db"), "SELECT * FROM people ORDER BY id"));
    expect(rows(file, "SELECT key, value FROM settings")).toEqual([{ key: "time_zone", value: "Europe/London" }]);
    expect(rows(file, "PRAGMA integrity_check")).toEqual([{ integrity_check: "ok" }]);
  });

  it("AC-1.3 restore refuses a corrupt backup and a missing file and leaves the live database untouched", async () => {
    const dir = tmp();
    const db = liveDb(dir);
    addPerson(db, 1);
    db.close();
    const before = fs.readFileSync(path.join(dir, "openorg.db"));

    const corrupt = path.join(tmp(), "corrupt.db");
    fs.writeFileSync(corrupt, "this is not a database, it is just some text".repeat(50));
    await expect(restoreDatabase({ backupFile: corrupt, dataDir: dir, migrationsDir: defaultMigrationsDir() })).rejects.toThrow(/damaged/);

    // A real database with a damaged page is also refused.
    const good = tmp();
    const gdb = liveDb(good);
    for (let i = 1; i <= 200; i++) addPerson(gdb, i);
    const gfile = path.join(good, "g.db");
    await backupDatabase(gdb, gfile);
    const bytes = fs.readFileSync(gfile);
    for (let i = 4096 * 2; i < bytes.length && i < 4096 * 2 + 200; i++) bytes[i] = 0xff;
    fs.writeFileSync(gfile, bytes);
    await expect(restoreDatabase({ backupFile: gfile, dataDir: dir, migrationsDir: defaultMigrationsDir() })).rejects.toThrow();

    await expect(restoreDatabase({ backupFile: path.join(dir, "nope.db"), dataDir: dir, migrationsDir: defaultMigrationsDir() })).rejects.toThrow(/not found/);

    expect(fs.readFileSync(path.join(dir, "openorg.db")).equals(before)).toBe(true);
    expect(fs.readdirSync(dir).filter((n) => n.startsWith("pre-restore") || n.endsWith(".restoring"))).toEqual([]);
  });

  it("AC-1.3 restore moves the old database and any wal and shm files aside and leaves no stale wal or shm", async () => {
    const src = tmp();
    const sdb = liveDb(src);
    addPerson(sdb, 1);
    const backup = path.join(src, "b.db");
    await backupDatabase(sdb, backup);

    const dir = tmp();
    const old = liveDb(dir);
    addPerson(old, 10);
    addPerson(old, 11);
    old.close();
    // Leave wal and shm files behind, as a crashed instance would.
    fs.writeFileSync(path.join(dir, "openorg.db-wal"), "stale wal");
    fs.writeFileSync(path.join(dir, "openorg.db-shm"), "stale shm");

    await restoreDatabase({ backupFile: backup, dataDir: dir, migrationsDir: defaultMigrationsDir(), now: new Date("2026-12-05T10:15:00Z") });

    expect(fs.existsSync(path.join(dir, "openorg.db-wal"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "openorg.db-shm"))).toBe(false);
    const aside = path.join(dir, "pre-restore-2026-12-05T10-15-00Z");
    expect(fs.readdirSync(aside).sort()).toEqual(["openorg.db", "openorg.db-shm", "openorg.db-wal"]);
    expect(rows(path.join(aside, "openorg.db"), "SELECT email FROM people")).toHaveLength(2);
    expect(rows(path.join(dir, "openorg.db"), "SELECT email FROM people")).toEqual([{ email: "person1@example.org" }]);
  });

  it("AC-1.3 restoring a backup made at an older schema version applies later migrations on open", async () => {
    const migrations = tmp();
    fs.copyFileSync(path.join(defaultMigrationsDir(), "0001_core.sql"), path.join(migrations, "0001_core.sql"));
    const src = tmp();
    const db = liveDb(src, migrations);
    addPerson(db, 1);
    const backup = path.join(src, "old.db");
    await backupDatabase(db, backup);

    fs.writeFileSync(path.join(migrations, "9999_later.sql"), "CREATE TABLE later_feature (id INTEGER PRIMARY KEY);");
    const target = tmp();
    await restoreDatabase({ backupFile: backup, dataDir: target, migrationsDir: migrations });

    const file = path.join(target, "openorg.db");
    expect(rows(file, "SELECT name FROM sqlite_master WHERE name = 'later_feature'")).toHaveLength(1);
    expect(rows(file, "SELECT name FROM schema_migrations ORDER BY name")).toEqual([{ name: "0001_core.sql" }, { name: "9999_later.sql" }]);
    expect(rows(file, "SELECT email FROM people")).toHaveLength(1);
  });

  it("B-4 restore refuses a SQLite file that is not an Open Org backup, says so, and changes nothing", async () => {
    const dir = tmp();
    const live = liveDb(dir);
    addPerson(live, 1);
    live.close();
    const before = fs.readFileSync(path.join(dir, "openorg.db"));

    const otherDir = tmp();
    const other = new Database(path.join(otherDir, "other.db"));
    other.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES ('some other app');");
    other.close();
    await expect(restoreDatabase({ backupFile: path.join(otherDir, "other.db"), dataDir: dir, migrationsDir: defaultMigrationsDir() })).rejects.toThrow(
      /not an Open Org backup/,
    );

    // An empty SQLite file, and one with a migrations table but no people table, are refused too.
    new Database(path.join(otherDir, "empty.db")).close();
    await expect(restoreDatabase({ backupFile: path.join(otherDir, "empty.db"), dataDir: dir, migrationsDir: defaultMigrationsDir() })).rejects.toThrow(
      /not an Open Org backup/,
    );
    const half = new Database(path.join(otherDir, "half.db"));
    half.exec("CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL); INSERT INTO schema_migrations VALUES ('0001_core.sql', 'x');");
    half.close();
    await expect(restoreDatabase({ backupFile: path.join(otherDir, "half.db"), dataDir: dir, migrationsDir: defaultMigrationsDir() })).rejects.toThrow(
      /not an Open Org backup/,
    );

    expect(fs.readFileSync(path.join(dir, "openorg.db")).equals(before)).toBe(true);
    expect(fs.readdirSync(dir).sort()).toEqual(["openorg.db", "openorg.db-shm", "openorg.db-wal"].filter((n) => fs.existsSync(path.join(dir, n))).sort());
    expect(fs.readdirSync(dir).filter((n) => n.startsWith("pre-restore") || n.endsWith(".restoring"))).toEqual([]);
  });

  it("B-4 restore refuses a backup that records a migration this version does not have, and says to update Open Org", async () => {
    const src = tmp();
    const sdb = liveDb(src);
    addPerson(sdb, 1);
    sdb.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES ('0099_from_a_newer_version.sql', ?)").run(NOW);
    const backup = path.join(src, "newer.db");
    await backupDatabase(sdb, backup);

    const dir = tmp();
    const live = liveDb(dir);
    addPerson(live, 5);
    live.close();
    const before = fs.readFileSync(path.join(dir, "openorg.db"));
    await expect(restoreDatabase({ backupFile: backup, dataDir: dir, migrationsDir: defaultMigrationsDir() })).rejects.toThrow(/newer version/);
    expect(fs.readFileSync(path.join(dir, "openorg.db")).equals(before)).toBe(true);
    expect(fs.readdirSync(dir).filter((n) => n.startsWith("pre-restore") || n.endsWith(".restoring"))).toEqual([]);
  });

  it("B-4 / B-15 a backup that needs a migration which fails leaves the live database untouched and in place", async () => {
    const migrations = tmp();
    fs.copyFileSync(path.join(defaultMigrationsDir(), "0001_core.sql"), path.join(migrations, "0001_core.sql"));
    const src = tmp();
    const sdb = liveDb(src, migrations);
    addPerson(sdb, 1);
    const backup = path.join(src, "old.db");
    await backupDatabase(sdb, backup);
    fs.writeFileSync(path.join(migrations, "0002_broken.sql"), "NOT SQL;");

    const dir = tmp();
    const live = liveDb(dir);
    addPerson(live, 7);
    live.close();
    const before = fs.readFileSync(path.join(dir, "openorg.db"));
    await expect(restoreDatabase({ backupFile: backup, dataDir: dir, migrationsDir: migrations })).rejects.toThrow(/0002_broken/);
    expect(fs.readFileSync(path.join(dir, "openorg.db")).equals(before)).toBe(true);
    expect(fs.readdirSync(dir).filter((n) => n.endsWith(".restoring"))).toEqual([]);
  });

  it("B-15 stopping part-way, after the old database is copied aside and before the swap, leaves the old database in place and usable", async () => {
    const src = tmp();
    const sdb = liveDb(src);
    addPerson(sdb, 1);
    const backup = path.join(src, "b.db");
    await backupDatabase(sdb, backup);

    const dir = tmp();
    const live = liveDb(dir);
    addPerson(live, 10);
    addPerson(live, 11);
    live.close();
    await expect(
      restoreDatabase({
        backupFile: backup,
        dataDir: dir,
        migrationsDir: defaultMigrationsDir(),
        afterAside: () => {
          throw new Error("simulated kill");
        },
      }),
    ).rejects.toThrow(/simulated kill/);
    expect(fs.existsSync(path.join(dir, "openorg.db"))).toBe(true);
    expect(rows(path.join(dir, "openorg.db"), "SELECT email FROM people")).toHaveLength(2);
    expect(fs.readdirSync(dir).filter((n) => n.endsWith(".restoring"))).toEqual([]);
  });
});
