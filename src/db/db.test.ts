import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, type Db } from "./connection.js";
import { defaultMigrationsDir, migrate } from "./migrate.js";
import { makeTempDbFile, makeTestDb } from "../../test/helpers/db.js";

const NOW = "2026-01-01T00:00:00.000Z";
const dirs: string[] = [];
const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tmpDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-mig-"));
  dirs.push(dir);
  for (const [name, sql] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), sql);
  return dir;
}

function addPerson(db: Db, email: string, opts: { googleId?: string | null; active?: number } = {}): number {
  const r = db
    .prepare(
      "INSERT INTO people (google_id, email, display_name, active, created_at, updated_at) VALUES (?, ?, 'Test Person', ?, ?, ?)",
    )
    .run(opts.googleId ?? null, email, opts.active ?? 1, NOW, NOW);
  return Number(r.lastInsertRowid);
}

function link(db: Db, personId: number, tool: string, externalId: string): void {
  db.prepare(
    "INSERT INTO linked_accounts (person_id, tool, username, external_id, source, created_at, updated_at) VALUES (?, ?, 'user', ?, 'admin', ?, ?)",
  ).run(personId, tool, externalId, NOW, NOW);
}

const tableNames = (db: Db): string[] =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(
    (r) => r.name,
  );

describe("migrations", () => {
  it("migrations apply once, in name order, and a second run changes nothing", () => {
    const db = openDatabase(":memory:");
    const dir = tmpDir({
      "0002_b.sql": "CREATE TABLE b (id INTEGER);",
      "0001_a.sql": "CREATE TABLE a (id INTEGER);",
    });
    expect(migrate(db, dir)).toEqual(["0001_a.sql", "0002_b.sql"]);
    const before = tableNames(db);
    expect(migrate(db, dir)).toEqual([]);
    expect(tableNames(db)).toEqual(before);
    const rows = db.prepare("SELECT name FROM schema_migrations ORDER BY name").all();
    expect(rows).toEqual([{ name: "0001_a.sql" }, { name: "0002_b.sql" }]);

    const dup = tmpDir({ "0001_a.sql": "SELECT 1;", "0001_b.sql": "SELECT 1;" });
    expect(() => migrate(openDatabase(":memory:"), dup)).toThrow(/0001/);
  });

  it("a migration file with a lower number than one already applied is still applied on the next run, and each file is recorded by name", () => {
    const db = openDatabase(":memory:");
    const dir = tmpDir({ "0001_a.sql": "CREATE TABLE a (id INTEGER);", "0200_c.sql": "CREATE TABLE c (id INTEGER);" });
    migrate(db, dir);
    fs.writeFileSync(path.join(dir, "0150_b.sql"), "CREATE TABLE b (id INTEGER);");
    expect(migrate(db, dir)).toEqual(["0150_b.sql"]);
    expect(tableNames(db)).toContain("b");
    expect(db.prepare("SELECT name FROM schema_migrations ORDER BY name").all()).toEqual([
      { name: "0001_a.sql" },
      { name: "0150_b.sql" },
      { name: "0200_c.sql" },
    ]);
  });

  it("a failing migration names the file and records nothing for it", () => {
    const db = openDatabase(":memory:");
    const dir = tmpDir({ "0001_ok.sql": "CREATE TABLE ok (id INTEGER);", "0002_bad.sql": "CREATE TABLE half (id INTEGER); NOT SQL;" });
    expect(() => migrate(db, dir)).toThrow(/0002_bad\.sql/);
    expect(db.prepare("SELECT name FROM schema_migrations").all()).toEqual([{ name: "0001_ok.sql" }]);
    expect(tableNames(db)).not.toContain("half");
  });

  it("the real migrations directory applies and creates every Phase 1 table", () => {
    const db = makeTestDb();
    expect(tableNames(db)).toEqual(
      expect.arrayContaining([
        "activity_log",
        "control_links",
        "job_runs",
        "linked_accounts",
        "oauth_attempts",
        "people",
        "schema_migrations",
        "sessions",
        "settings",
        "status_checks",
      ]),
    );
    expect(fs.existsSync(path.join(defaultMigrationsDir(), "0001_core.sql"))).toBe(true);
  });
});

describe("schema rules", () => {
  it("AC-7.1 the directory ID cannot be changed once set", () => {
    const db = makeTestDb();
    const withId = addPerson(db, "a@example.org", { googleId: "g-1" });
    expect(() => db.prepare("UPDATE people SET google_id = 'g-2' WHERE id = ?").run(withId)).toThrow(/immutable/);
    expect(() => db.prepare("UPDATE people SET google_id = NULL WHERE id = ?").run(withId)).toThrow(/immutable/);
    expect((db.prepare("SELECT google_id FROM people WHERE id = ?").get(withId) as { google_id: string }).google_id).toBe("g-1");
    const without = addPerson(db, "b@example.org");
    db.prepare("UPDATE people SET google_id = 'g-3' WHERE id = ?").run(without);
    expect((db.prepare("SELECT google_id FROM people WHERE id = ?").get(without) as { google_id: string }).google_id).toBe("g-3");
    // updating other columns is still allowed
    db.prepare("UPDATE people SET display_name = 'New' WHERE id = ?").run(withId);
  });

  it("AC-3.3 two active people cannot share an email (any letter case) while an inactive one may", () => {
    const db = makeTestDb();
    addPerson(db, "a@example.org");
    expect(() => addPerson(db, "A@Example.ORG")).toThrow(/UNIQUE/);
    expect(() => addPerson(db, "a@example.org", { active: 0 })).not.toThrow();
    expect(() => addPerson(db, "a@example.org", { active: 0 })).not.toThrow();
  });

  it("AC-7.5 the same external ID cannot belong to two people for one tool, but the same value under two tools is allowed", () => {
    const db = makeTestDb();
    const p1 = addPerson(db, "a@example.org");
    const p2 = addPerson(db, "b@example.org");
    link(db, p1, "discord", "55");
    expect(() => link(db, p2, "discord", "55")).toThrow(/UNIQUE/);
    expect(() => link(db, p2, "trello", "55")).not.toThrow();
    const hit = db.prepare("SELECT person_id FROM linked_accounts WHERE tool = ? AND external_id = ?");
    expect(hit.all("discord", "55")).toEqual([{ person_id: p1 }]);
    expect(hit.all("trello", "55")).toEqual([{ person_id: p2 }]);
  });

  it("AC-7.6 a person cannot hold two linked accounts for one tool", () => {
    const db = makeTestDb();
    const p = addPerson(db, "a@example.org");
    link(db, p, "wordpress", "7");
    expect(() => link(db, p, "wordpress", "8")).toThrow(/UNIQUE/);
    expect(() => link(db, p, "trello", "8")).not.toThrow();
  });

  it("rejects a tool name that is not lower-case or is too long", () => {
    const db = makeTestDb();
    const p = addPerson(db, "a@example.org");
    expect(() => link(db, p, "Discord", "1")).toThrow(/CHECK/);
    expect(() => link(db, p, "a".repeat(33), "1")).toThrow(/CHECK/);
  });

  it("a 19-digit Discord ID round-trips unchanged", () => {
    const db = makeTestDb();
    const p = addPerson(db, "a@example.org");
    const id = "1234567890123456789";
    link(db, p, "discord", id);
    const row = db.prepare("SELECT external_id FROM linked_accounts WHERE person_id = ?").get(p) as { external_id: unknown };
    expect(row.external_id).toBe(id);
    expect(typeof row.external_id).toBe("string");
  });

  it("foreign keys are enforced and journal mode is WAL", () => {
    const tmp = makeTempDbFile();
    cleanups.push(tmp.cleanup);
    expect(tmp.db.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(tmp.db.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(() =>
      tmp.db
        .prepare(
          "INSERT INTO linked_accounts (person_id, tool, username, external_id, source, created_at, updated_at) VALUES (999, 'discord', 'u', '1', 'self', ?, ?)",
        )
        .run(NOW, NOW),
    ).toThrow(/FOREIGN KEY/);
    // cascade: deleting a person removes their links
    const p = addPerson(tmp.db, "a@example.org");
    link(tmp.db, p, "discord", "1");
    tmp.db.prepare("DELETE FROM people WHERE id = ?").run(p);
    expect(tmp.db.prepare("SELECT count(*) AS n FROM linked_accounts").get()).toEqual({ n: 0 });
  });
});
