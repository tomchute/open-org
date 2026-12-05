import Database from "better-sqlite3";

export type Db = Database.Database;

/** Opens the SQLite database; `":memory:"` is allowed for tests. */
export function openDatabase(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.pragma("synchronous = NORMAL");
  return db;
}
