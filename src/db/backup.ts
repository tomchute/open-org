import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { Db } from "./connection.js";
import { openDatabase } from "./connection.js";
import { migrate } from "./migrate.js";

export const DATABASE_FILE = "openorg.db";

/** `2026-12-05T10-15-00Z`: UTC, sortable, and safe in a file name on every system. */
export function fileTimestamp(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/:/g, "-");
}

function integrityOk(file: string): boolean {
  let probe: Database.Database | undefined;
  try {
    probe = new Database(file, { fileMustExist: true });
    const rows = probe.pragma("integrity_check") as { integrity_check: string }[];
    return rows.length === 1 && rows[0]?.integrity_check === "ok";
  } catch {
    return false;
  } finally {
    try {
      probe?.close();
    } catch {
      // nothing to close
    }
  }
}

function removeIfExists(file: string): void {
  fs.rmSync(file, { force: true });
}

/**
 * A consistent copy of a live database, made with SQLite's online backup (the database is in WAL mode, so a
 * plain file copy could miss recent writes). The copy is written under a temporary name beside the
 * destination, checked with `PRAGMA integrity_check`, and renamed into place only when it is sound.
 */
export async function backupDatabase(db: Db, destFile: string): Promise<void> {
  const dest = path.resolve(destFile);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.partial`;
  removeIfExists(tmp);
  try {
    await db.backup(tmp);
    if (!integrityOk(tmp)) throw new Error("The backup copy failed its integrity check, so it was discarded.");
    removeIfExists(`${tmp}-wal`);
    removeIfExists(`${tmp}-shm`);
    fs.renameSync(tmp, dest);
  } catch (err) {
    removeIfExists(tmp);
    removeIfExists(`${tmp}-wal`);
    removeIfExists(`${tmp}-shm`);
    throw err;
  }
}

export interface RestoreOptions {
  backupFile: string;
  dataDir: string;
  migrationsDir: string;
  /** For the name of the folder the old database is copied into. Default: now. */
  now?: Date;
  /** Test seam: called after the old database is copied aside and before it is replaced. A throw stops the restore there. */
  afterAside?: () => void;
}

const NOT_OPEN_ORG = "The file is not an Open Org backup. Nothing was changed.";

/**
 * Checks that a staged copy is an Open Org database before anything live is touched (B-4): it has the
 * migrations table with the first migration recorded, a people table, and no migration this build lacks.
 */
function assertOpenOrgBackup(file: string, migrationsDir: string): void {
  let probe: Database.Database | undefined;
  try {
    probe = new Database(file, { readonly: true, fileMustExist: true });
    const tables = new Set((probe.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
    if (!tables.has("schema_migrations") || !tables.has("people")) throw new Error(NOT_OPEN_ORG);
    const recorded = (probe.prepare("SELECT name FROM schema_migrations").all() as { name: string }[]).map((r) => r.name);
    if (!recorded.includes("0001_core.sql")) throw new Error(NOT_OPEN_ORG);
    const known = new Set(fs.readdirSync(migrationsDir));
    const unknown = recorded.filter((n) => !known.has(n));
    if (unknown.length > 0) {
      throw new Error("The backup was made by a newer version of Open Org than this one. Update Open Org first. Nothing was changed.");
    }
  } catch (err) {
    if (err instanceof Error && (err.message === NOT_OPEN_ORG || err.message.includes("newer version"))) throw err;
    throw new Error(NOT_OPEN_ORG, { cause: err });
  } finally {
    try {
      probe?.close();
    } catch {
      // nothing to close
    }
  }
}

/**
 * Puts a backup in place as `<dataDir>/openorg.db`. Open Org must be stopped first: this does not look for a
 * running instance (D-21).
 *
 * Everything that can fail happens on a copy first: the copy is checked (integrity, and that it is an Open Org
 * database), brought up to date with the migrations and checked again. Only then is the live database copied
 * (not moved) into `<dataDir>/pre-restore-<timestamp>/` and replaced by one atomic rename. The live file therefore
 * exists at every moment, and an interrupted restore leaves the old database usable (B-4, B-15).
 */
export async function restoreDatabase(opts: RestoreOptions): Promise<void> {
  const { backupFile, dataDir, migrationsDir } = opts;
  if (!fs.existsSync(backupFile) || !fs.statSync(backupFile).isFile()) {
    throw new Error("The backup file was not found.");
  }
  fs.mkdirSync(dataDir, { recursive: true });

  const live = path.join(dataDir, DATABASE_FILE);
  const staged = path.join(dataDir, `${DATABASE_FILE}.restoring`);
  const cleanStaged = (): void => {
    for (const suffix of ["", "-wal", "-shm", "-journal"]) removeIfExists(staged + suffix);
  };

  // Work on a copy so the backup file itself is never opened for writing or given wal files.
  cleanStaged();
  try {
    fs.copyFileSync(backupFile, staged);
    if (!integrityOk(staged)) throw new Error("The backup file is damaged. Nothing was changed.");
    removeIfExists(`${staged}-wal`);
    removeIfExists(`${staged}-shm`);
    assertOpenOrgBackup(staged, migrationsDir);

    // Bring an older backup up to date, then check the result, all before the live database is touched.
    const db = openDatabase(staged);
    try {
      migrate(db, migrationsDir);
      const rows = db.pragma("integrity_check") as { integrity_check: string }[];
      if (rows.length !== 1 || rows[0]?.integrity_check !== "ok") {
        throw new Error("The restored database failed its integrity check. Nothing was changed.");
      }
      db.pragma("wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
    removeIfExists(`${staged}-wal`);
    removeIfExists(`${staged}-shm`);

    // Copy the old database aside; it is never deleted.
    const old = ["", "-wal", "-shm"].map((s) => live + s).filter((f) => fs.existsSync(f));
    if (old.length > 0) {
      const base = path.join(dataDir, `pre-restore-${fileTimestamp(opts.now ?? new Date())}`);
      let aside = base;
      for (let n = 2; fs.existsSync(aside); n++) aside = `${base}_${n}`;
      fs.mkdirSync(aside);
      for (const f of old) fs.copyFileSync(f, path.join(aside, path.basename(f)));
    }
    opts.afterAside?.();

    // A leftover write-ahead log from the old database must not be replayed into the new file, so it goes first;
    // the old data is already safe in the aside folder, and the main file alone is a consistent older state.
    for (const s of ["-wal", "-shm"]) removeIfExists(live + s);
    fs.renameSync(staged, live);
  } catch (err) {
    cleanStaged();
    throw err;
  }
}
