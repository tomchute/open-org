import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, type Db } from "../../src/db/connection.js";
import { defaultMigrationsDir, migrate } from "../../src/db/migrate.js";

/** A migrated in-memory database. */
export function makeTestDb(): Db {
  const db = openDatabase(":memory:");
  migrate(db, defaultMigrationsDir());
  return db;
}

/** A migrated database in a temp directory, for restore and crash tests. */
export function makeTempDbFile(): { path: string; db: Db; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-test-"));
  const file = path.join(dir, "open-org.db");
  const db = openDatabase(file);
  migrate(db, defaultMigrationsDir());
  return {
    path: file,
    db,
    cleanup: () => {
      try {
        db.close();
      } catch {
        // already closed by the test
      }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
