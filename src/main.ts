import fs from "node:fs";
import type { Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createAnthropicPort, type AnthropicPortOptions } from "./adapters/anthropic/index.js";
import { createDiscordPort, type DiscordPortOptions } from "./adapters/discord/index.js";
import { createGoogleDirectoryPort, type GoogleDirectoryOptions } from "./adapters/google/directory.js";
import { createGoogleSignInPort, type GoogleSignInOptions } from "./adapters/google/signin.js";
import { configProblemLines, type Io } from "./cli.js";
import { loadConfig, secretValues, type Config } from "./config/index.js";
import { openDatabase, type Db } from "./db/connection.js";
import { DATABASE_FILE } from "./db/backup.js";
import { migrate } from "./db/migrate.js";
import { createLogger, makeRedactor, type Logger } from "./log.js";
import type { Clock } from "./ports/clock.js";
import type { Ports } from "./ports/index.js";
import type { AppModule } from "./web/module.js";
import { createApp, type OpenOrg } from "./web/app.js";

/** Options layered over what the configuration gives each real adapter (tests inject transports and clients). */
export interface AdapterOverrides {
  googleSignIn?: Partial<GoogleSignInOptions>;
  googleDirectory?: Partial<GoogleDirectoryOptions>;
  discord?: Partial<DiscordPortOptions>;
  anthropic?: AnthropicPortOptions;
}

/**
 * Builds the real adapters from the configuration: the one place that names each factory and what it is given.
 * Constructing them makes no network call. `run()` uses it, and so does the wiring test, so a wrong factory
 * argument fails a test (B-5).
 */
export function buildPorts(config: Config, clock: Clock, overrides: AdapterOverrides = {}): Ports {
  return {
    googleSignIn: createGoogleSignInPort({
      clientId: config.google.clientId,
      clientSecret: config.google.clientSecret,
      ...overrides.googleSignIn,
    }),
    googleDirectory: createGoogleDirectoryPort({
      serviceAccountKey: config.google.serviceAccountKey,
      delegatedAdminEmail: config.google.delegatedAdminEmail,
      ...overrides.googleDirectory,
    }),
    discord: createDiscordPort({
      botToken: config.discord.botToken,
      clientId: config.discord.clientId,
      clientSecret: config.discord.clientSecret,
      ...overrides.discord,
    }),
    claude: createAnthropicPort(overrides.anthropic),
    clock,
  };
}

export interface RunOptions {
  /** Replace the real service adapters (tests pass fakes). */
  ports?: Ports;
  /** Used when `ports` is not given: options layered over the real adapters (tests inject transports). */
  adapters?: AdapterOverrides;
  clock?: Clock;
  /** Replace the logger (tests). It must redact secrets itself. */
  log?: Logger;
  /** Set false to build the app without opening a network port (tests). Default true. */
  listen?: boolean;
  /** Replace module discovery (tests). */
  modules?: AppModule[];
}

export type RunResult = { exitCode: 1 } | { exitCode: 0; app: OpenOrg; stop(): Promise<void> };

/** The real clock. `src/ports/clock.ts` holds only the type. The timer never keeps the process alive by itself. */
export const systemClock: Clock = {
  now: () => new Date(),
  setInterval(fn, ms) {
    const timer = setInterval(fn, ms);
    timer.unref();
    return { stop: () => clearInterval(timer) };
  },
};

function describe(err: unknown): string {
  return err instanceof Error ? err.message : "unknown error";
}

/**
 * Starts Open Org. Configuration problems are listed by variable name (never by value) before anything is
 * opened. Returns `{ exitCode: 1 }` after printing why, or a running app with a `stop` that is safe to call twice.
 */
export async function run(env: Record<string, string | undefined>, io: Io, opts: RunOptions = {}): Promise<RunResult> {
  const loaded = loadConfig(env);
  if (!loaded.ok) {
    configProblemLines(loaded).forEach((l) => io.err(l));
    io.err("Open Org did not start. Fix the settings above and start it again.");
    return { exitCode: 1 };
  }
  const config = loaded.config;
  // Every line this function prints goes through the same redaction as the logs (B-6).
  const redact = makeRedactor(secretValues(config));
  const err = (line: string): void => io.err(redact(line));

  let db: Db;
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.accessSync(config.dataDir, fs.constants.W_OK);
  } catch {
    err("Invalid: OPEN_ORG_DATA_DIR: the folder cannot be created or written to");
    err("Open Org did not start. Fix the settings above and start it again.");
    return { exitCode: 1 };
  }
  try {
    db = openDatabase(path.join(config.dataDir, DATABASE_FILE));
  } catch (e) {
    err(`The database could not be opened: ${describe(e)}`);
    return { exitCode: 1 };
  }

  let app: OpenOrg | undefined;
  let server: Server | undefined;
  try {
    migrate(db);
    const log = opts.log ?? createLogger({ redact: secretValues(config) });
    const clock = opts.clock ?? systemClock;
    const ports: Ports = opts.ports ?? buildPorts(config, clock, opts.adapters);
    // No `authenticator` here: the auth module supplies the real one. That option exists for tests only.
    app = await createApp({ config, ports, db, clock, log, ...(opts.modules ? { modules: opts.modules } : {}) });
    await app.start();
    if (opts.listen !== false) {
      const handler = app;
      server = await new Promise<Server>((resolve, reject) => {
        const s = serve({ fetch: (req) => handler.fetch(req), port: config.port }) as Server;
        s.once("error", reject);
        s.once("listening", () => {
          s.off("error", reject);
          resolve(s);
        });
      });
      log.info("Open Org is running", { port: config.port });
    }
  } catch (e) {
    err(`Open Org could not start: ${describe(e)}`);
    try {
      await app?.stop();
    } catch {
      // already reported
    }
    db.close();
    return { exitCode: 1 };
  }

  const running = app;
  const listening = server;
  let stopping: Promise<void> | undefined;
  const stop = (): Promise<void> => {
    stopping ??= (async () => {
      if (listening) {
        await new Promise<void>((resolve) => {
          listening.close(() => resolve());
          listening.closeAllConnections();
        });
      }
      await running.stop();
      if (db.open) db.close();
    })();
    return stopping;
  };
  return { exitCode: 0, app: running, stop };
}

const entry = process.argv[1];
if (entry !== undefined && fs.existsSync(entry) && fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const io: Io = {
    out: (line) => process.stdout.write(line + "\n"),
    err: (line) => process.stderr.write(line + "\n"),
  };
  run(process.env, io).then(
    (result) => {
      if (result.exitCode !== 0) {
        process.exit(1);
        return;
      }
      const shutdown = (): void => {
        const force = setTimeout(() => process.exit(1), 10_000);
        force.unref();
        result.stop().then(
          () => process.exit(0),
          () => process.exit(1),
        );
      };
      process.once("SIGTERM", shutdown);
      process.once("SIGINT", shutdown);
    },
    () => {
      io.err("Open Org could not start.");
      process.exit(1);
    },
  );
}
