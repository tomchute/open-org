import type { Context, Hono } from "hono";
import type { Config } from "../config/index.js";
import type { Db } from "../db/connection.js";
import type { Logger } from "../log.js";
import type { Clock } from "../ports/clock.js";
import type { Ports } from "../ports/index.js";
import type { PanelRegistry } from "./panels.js";
import type { Actor, AppEnv } from "./types.js";

export type Authenticator = (c: Context<AppEnv>) => Actor | undefined | Promise<Actor | undefined>;

export interface ModuleContext {
  /** Register routes here. */
  app: Hono<AppEnv>;
  config: Config;
  db: Db;
  ports: Ports;
  clock: Clock;
  log: Logger;
  /** Control Centre panel seam. */
  panels: PanelRegistry;
  /** Exempt an exact method and path from the auth gate (and from the CSRF token check if it is a POST). */
  publicPath(method: string, path: string): void;
  /** For the auth module only; ignored when an authenticator was injected (tests). */
  setAuthenticator(fn: Authenticator): void;
}

export interface AppModule {
  id: string;
  /** Lower registers first. Default 100. */
  order?: number;
  register(ctx: ModuleContext): void | Promise<void>;
  start?(ctx: ModuleContext): void | Promise<void>;
  stop?(): void | Promise<void>;
}
