import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, placeholderVariables, SECRET_NAMES, secretValues, type LoadConfigResult } from "./config/index.js";
import { makeRedactor } from "./log.js";
import { backupDatabase, DATABASE_FILE, fileTimestamp, restoreDatabase } from "./db/backup.js";
import { openDatabase } from "./db/connection.js";
import { defaultMigrationsDir } from "./db/migrate.js";

export interface Io {
  out(line: string): void;
  err(line: string): void;
}

export const KEEP_BACKUPS = 14;
export const RESTORE_WARNING = "Make sure Open Org is stopped before restoring.";

const USAGE = [
  "Usage: node dist/cli.js <command>",
  "",
  "  backup [--out <file>]  Copy the live database to <data dir>/backups/ (or to <file>).",
  "  restore <file>         Replace the database with a backup. Stop Open Org first.",
  "  check-config           List every missing or invalid setting, by name only.",
  "",
  "The data directory is OPEN_ORG_DATA_DIR (default /data).",
];

/** One line per problem, naming the variable and never its value. Empty when the configuration is complete. */
export function configProblemLines(result: LoadConfigResult): string[] {
  if (result.ok) return [];
  return [
    ...result.missing.map((name) => `Missing: ${name}`),
    ...result.invalid.map((p) => `Invalid: ${p.name}: ${p.reason}`),
  ];
}

const BACKUP_NAME = /^openorg-.*\.db$/;

function pruneBackups(dir: string): void {
  const names = fs.readdirSync(dir).filter((n) => BACKUP_NAME.test(n)).sort();
  for (const old of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) {
    fs.rmSync(path.join(dir, old), { force: true });
  }
}

function uniqueName(dir: string, stamp: string): string {
  let file = path.join(dir, `openorg-${stamp}.db`);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `openorg-${stamp}_${n}.db`);
  return file;
}

/**
 * Redacts the secrets in this install's environment from any text the command prints (B-6). It uses the loaded
 * configuration when that is complete, and the raw secret variables otherwise, so a half-set-up install is covered.
 */
function redactorFor(env: Record<string, string | undefined>): (text: string) => string {
  const values: string[] = [];
  for (const name of SECRET_NAMES) {
    const v = env[name];
    if (v !== undefined && v !== "") values.push(v);
  }
  const loaded = loadConfig(env);
  if (loaded.ok) values.push(...secretValues(loaded.config));
  return makeRedactor(values);
}

async function backup(dataDir: string, args: string[], io: Io, now: Date): Promise<number> {
  let out: string | undefined;
  if (args.length === 2 && args[0] === "--out" && args[1]) out = path.resolve(args[1]);
  else if (args.length > 0) {
    USAGE.forEach((l) => io.err(l));
    return 2;
  }
  const source = path.join(dataDir, DATABASE_FILE);
  if (!fs.existsSync(source)) {
    io.err(`There is no database to back up in ${dataDir}. Check OPEN_ORG_DATA_DIR.`);
    return 1;
  }
  const dir = path.join(dataDir, "backups");
  let dest: string;
  if (out === undefined) {
    fs.mkdirSync(dir, { recursive: true });
    dest = uniqueName(dir, fileTimestamp(now));
  } else dest = out;
  const db = openDatabase(source);
  try {
    await backupDatabase(db, dest);
  } catch (err) {
    io.err(`The backup failed: ${err instanceof Error ? err.message : "unknown error"}`);
    return 1;
  } finally {
    db.close();
  }
  if (out === undefined) pruneBackups(dir);
  io.out(dest);
  return 0;
}

async function restore(dataDir: string, args: string[], io: Io, now: Date): Promise<number> {
  if (args.length !== 1 || !args[0]) {
    USAGE.forEach((l) => io.err(l));
    return 2;
  }
  io.err(RESTORE_WARNING);
  try {
    await restoreDatabase({ backupFile: path.resolve(args[0]), dataDir, migrationsDir: defaultMigrationsDir(), now });
  } catch (err) {
    io.err(`The restore failed: ${err instanceof Error ? err.message : "unknown error"}`);
    return 1;
  }
  io.out(`Restored ${path.join(dataDir, DATABASE_FILE)}. Start Open Org again.`);
  return 0;
}

/** Runs one command. Exit codes: 0 done, 1 failed, 2 wrong usage. */
export async function runCli(argv: string[], env: Record<string, string | undefined>, rawIo: Io, now: () => Date = () => new Date()): Promise<number> {
  const redact = redactorFor(env);
  const io: Io = { out: (line) => rawIo.out(redact(line)), err: (line) => rawIo.err(redact(line)) };
  const [command, ...args] = argv;
  const dataDir = path.resolve(env["OPEN_ORG_DATA_DIR"] && env["OPEN_ORG_DATA_DIR"] !== "" ? env["OPEN_ORG_DATA_DIR"] : "/data");
  switch (command) {
    case "backup":
      return backup(dataDir, args, io, now());
    case "restore":
      return restore(dataDir, args, io, now());
    case "check-config": {
      const lines = [
        ...configProblemLines(loadConfig(env)),
        ...placeholderVariables(env).map((name) => `Invalid: ${name}: still the placeholder from .env.example; replace it with your own value`),
      ];
      if (lines.length === 0) {
        io.out("The configuration is complete.");
        return 0;
      }
      lines.forEach((l) => io.err(l));
      return 1;
    }
    default:
      USAGE.forEach((l) => io.err(l));
      return 2;
  }
}

const entry = process.argv[1];
if (entry !== undefined && fs.existsSync(entry) && fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const io: Io = {
    out: (line) => process.stdout.write(line + "\n"),
    err: (line) => process.stderr.write(line + "\n"),
  };
  runCli(process.argv.slice(2), process.env, io).then(
    (code) => process.exit(code),
    () => {
      io.err("The command failed unexpectedly.");
      process.exit(1);
    },
  );
}
