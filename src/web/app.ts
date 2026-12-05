import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { secretValues, type Config } from "../config/index.js";
import type { Db } from "../db/connection.js";
import { createLogger, type Logger } from "../log.js";
import type { Clock } from "../ports/clock.js";
import type { Ports } from "../ports/index.js";
import { registerHealth } from "./health.js";
import { discoverModules, sortModules } from "./loader.js";
import type { AppModule, Authenticator, ModuleContext } from "./module.js";
import { authGate, createPublicPaths, isApiPath } from "./middleware/auth-gate.js";
import { csrf } from "./middleware/csrf.js";
import { securityHeaders } from "./middleware/security-headers.js";
import { createPanelRegistry, type PanelRegistry } from "./panels.js";
import type { AppEnv } from "./types.js";

export interface OpenOrg {
  fetch(req: Request): Promise<Response>;
  hono: Hono<AppEnv>;
  panels: PanelRegistry;
  db: Db;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface AppDeps {
  config: Config;
  ports: Ports;
  db: Db;
  clock?: Clock;
  log?: Logger;
  /** Directory of module sub-directories. Default: `modules` next to this file's parent (src or dist). */
  modulesDir?: string;
  /** Explicit modules; when given nothing is discovered. Registered in (order, id) order. */
  modules?: AppModule[];
  /** Injected authenticator (tests). Module `setAuthenticator` calls are then ignored. */
  authenticator?: Authenticator;
  /** Directory served at /static. Default: `static` beside this file. */
  staticDir?: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

function serveStatic(root: string): (rel: string) => Response | undefined {
  const base = path.resolve(root);
  return (rel) => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rel);
    } catch {
      return undefined;
    }
    if (decoded === "" || decoded.includes("\0") || decoded.includes("\\")) return undefined;
    const file = path.resolve(base, decoded);
    if (!file.startsWith(base + path.sep)) return undefined;
    try {
      if (!fs.statSync(file).isFile()) return undefined;
      const type = CONTENT_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
      return new Response(new Uint8Array(fs.readFileSync(file)), {
        headers: { "Content-Type": type, "Cache-Control": "public, max-age=300" },
      });
    } catch {
      return undefined;
    }
  };
}

export async function createApp(deps: AppDeps): Promise<OpenOrg> {
  const { config, ports, db } = deps;
  const clock = deps.clock ?? ports.clock;
  const log = deps.log ?? createLogger({ redact: secretValues(config) });
  const hono = new Hono<AppEnv>();
  const panels = createPanelRegistry();
  const publicPaths = createPublicPaths();
  let moduleAuthenticator: Authenticator | undefined;

  hono.onError((err, c) => {
    log.error("unhandled error", { method: c.req.method, path: c.req.path, error: err });
    const status = err instanceof HTTPException ? err.status : 500;
    if (isApiPath(c.req.path) || (c.req.header("accept") ?? "").includes("application/json")) {
      return c.json({ error: "Something went wrong." }, status);
    }
    return c.text("Something went wrong.", status);
  });
  hono.notFound((c) => (isApiPath(c.req.path) ? c.json({ error: "Not found" }, 404) : c.text("Not found", 404)));

  hono.use("*", securityHeaders(config));

  const staticFile = serveStatic(deps.staticDir ?? path.join(here, "static"));
  hono.use("/static/*", async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
    const res = staticFile(c.req.path.slice("/static/".length));
    return res ?? next();
  });

  hono.use("*", async (c, next) => {
    const authenticate = deps.authenticator ?? moduleAuthenticator;
    if (authenticate && c.req.path !== "/healthz") {
      const actor = await authenticate(c);
      if (actor) c.set("actor", actor);
    }
    return next();
  });
  hono.use("*", authGate(publicPaths));
  hono.use("*", csrf(config, publicPaths));

  registerHealth(hono, db);

  const modules = deps.modules
    ? sortModules(deps.modules)
    : await discoverModules(deps.modulesDir ?? path.join(here, "..", "modules"));
  const seen = new Set<string>();
  for (const m of modules) {
    if (seen.has(m.id)) throw new Error(`Duplicate module id "${m.id}"`);
    seen.add(m.id);
  }

  const ctx: ModuleContext = {
    app: hono,
    config,
    db,
    ports,
    clock,
    log,
    panels,
    publicPath: (method, p) => publicPaths.add(method, p),
    setAuthenticator: (fn) => {
      moduleAuthenticator = fn;
    },
  };
  for (const m of modules) await m.register(ctx);

  return {
    fetch: async (req) => hono.fetch(req),
    hono,
    panels,
    db,
    async start() {
      for (const m of modules) await m.start?.(ctx);
    },
    async stop() {
      for (const m of [...modules].reverse()) {
        try {
          await m.stop?.();
        } catch (err) {
          log.error("module stop failed", { module: m.id, error: err });
        }
      }
    },
  };
}
