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
  /** For the name of the folder the old database is moved into. Default: now. */
  now?: Date;
}

/**
 * Puts a backup in place as `<dataDir>/openorg.db`. Open Org must be stopped first: this does not look for a
 * running instance (D-21). The backup is checked before anything is touched; the current database and its
 * `-wal` and `-shm` files are moved into `<dataDir>/pre-restore-<timestamp>/`, never deleted; migrations
 * newer than the backup are then applied, and the result is checked again.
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
    if (!integrityOk(staged)) throw new Error("The backup file is damaged or is not an Open Org database. Nothing was changed.");
    removeIfExists(`${staged}-wal`);
    removeIfExists(`${staged}-shm`);
  } catch (err) {
    cleanStaged();
    throw err;
  }

  // Move the old database aside, never delete it.
  const old = ["", "-wal", "-shm"].map((s) => live + s).filter((f) => fs.existsSync(f));
  if (old.length > 0) {
    const base = path.join(dataDir, `pre-restore-${fileTimestamp(opts.now ?? new Date())}`);
    let aside = base;
    for (let n = 2; fs.existsSync(aside); n++) aside = `${base}_${n}`;
    fs.mkdirSync(aside);
    for (const f of old) fs.renameSync(f, path.join(aside, path.basename(f)));
  }
  for (const s of ["-wal", "-shm"]) removeIfExists(live + s);

  fs.renameSync(staged, live);
  cleanStaged();

  // Bring an older backup up to date, then check the result.
  const db = openDatabase(live);
  try {
    migrate(db, migrationsDir);
    const rows = db.pragma("integrity_check") as { integrity_check: string }[];
    if (rows.length !== 1 || rows[0]?.integrity_check !== "ok") {
      throw new Error("The restored database failed its integrity check. The previous database was kept aside.");
    }
    db.pragma("wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}
