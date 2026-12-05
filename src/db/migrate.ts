import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./connection.js";

const MIGRATION_FILE = /^(\d{4})_[A-Za-z0-9_-]+\.sql$/;

/** The migrations directory next to this file, from `src` or from `dist`. */
export function defaultMigrationsDir(): string {
  return path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");
}

/**
 * Applies, in ascending file-name order, every `NNNN_name.sql` file in `dir`
 * that is not yet recorded in `schema_migrations`. Each file runs in one
 * transaction together with its own record. Returns the names applied now.
 *
 * Foreign keys are switched off for the duration of each file, outside its transaction (SQLite ignores that
 * pragma inside one), because SQLite's way of changing a column or CHECK is to rebuild the table, and dropping the
 * old table with enforcement on would cascade-delete every linked account and blank the history actors (B-1).
 * Inside the transaction `PRAGMA foreign_key_check` must then come back empty, or the file is rolled back.
 * The sha256 of each applied file is recorded, and a file edited after it was applied refuses start-up (B-14).
 */
export function migrate(db: Db, dir: string = defaultMigrationsDir()): string[] {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
  );

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const seenNumbers = new Map<string, string>();
  for (const file of files) {
    const m = MIGRATION_FILE.exec(file);
    if (!m) throw new Error(`Migration file name "${file}" must look like NNNN_name.sql`);
    const number = m[1]!;
    const other = seenNumbers.get(number);
    if (other !== undefined) {
      throw new Error(`Migration number ${number} is used by both "${other}" and "${file}"`);
    }
    seenNumbers.set(number, file);
  }

  const columns = db.prepare("PRAGMA table_info(schema_migrations)").all() as { name: string }[];
  if (!columns.some((c) => c.name === "sha256")) db.exec("ALTER TABLE schema_migrations ADD COLUMN sha256 TEXT");

  const digest = (file: string): string => createHash("sha256").update(fs.readFileSync(path.join(dir, file))).digest("hex");
  const applied = new Set<string>();
  for (const row of db.prepare("SELECT name, sha256 FROM schema_migrations").all() as { name: string; sha256: string | null }[]) {
    applied.add(row.name);
    if (!files.includes(row.name)) continue; // recorded by a newer build; the restore command refuses such a backup
    const now = digest(row.name);
    if (row.sha256 === null) db.prepare("UPDATE schema_migrations SET sha256 = ? WHERE name = ?").run(now, row.name);
    else if (row.sha256 !== now) {
      throw new Error(`Migration ${row.name} was changed after it was applied. Restore the original file; add a new numbered file instead.`);
    }
  }
  const record = db.prepare("INSERT INTO schema_migrations (name, applied_at, sha256) VALUES (?, ?, ?)");
  const done: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    const sha256 = digest(file);
    const enforced = db.pragma("foreign_keys", { simple: true }) === 1;
    db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(sql);
        const broken = db.pragma("foreign_key_check") as unknown[];
        if (broken.length > 0) throw new Error(`it leaves ${broken.length} row(s) pointing at a record that does not exist`);
        record.run(file, new Date().toISOString(), sha256);
      })();
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`Migration ${file} failed and was not applied: ${reason}`, { cause: err });
    } finally {
      if (enforced) db.pragma("foreign_keys = ON");
    }
    done.push(file);
  }
  return done;
}
