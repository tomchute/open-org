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

  const applied = new Set(
    (db.prepare("SELECT name FROM schema_migrations").all() as { name: string }[]).map((r) => r.name),
  );
  const record = db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)");
  const done: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    try {
      db.transaction(() => {
        db.exec(sql);
        record.run(file, new Date().toISOString());
      })();
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`Migration ${file} failed and was not applied: ${reason}`, { cause: err });
    }
    done.push(file);
  }
  return done;
}
