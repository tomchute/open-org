import type { Config } from "../../src/config/index.js";
import { secretValues } from "../../src/config/index.js";
import type { Db } from "../../src/db/connection.js";
import { captureSink, createLogger } from "../../src/log.js";
import { createApp, type OpenOrg } from "../../src/web/app.js";
import type { AppModule, Authenticator } from "../../src/web/module.js";
import type { Actor, Role } from "../../src/web/types.js";
import { makeFakes, type Fakes } from "../fakes/index.js";
import { exampleConfig } from "./config.js";
import { makeTestDb } from "./db.js";

export interface TestAppOptions {
  /** Modules to register. Module tests must pass these (conventions item 8). Nothing is discovered when given. */
  modules?: AppModule[];
  /** A directory of module sub-directories to discover instead. */
  modulesDir?: string;
  /** Skip the fake authenticator so the real one (plan 05 onwards) is used. */
  realAuth?: boolean;
  /** A pre-opened, already migrated database (for example from makeTempDbFile). Default: a fresh in-memory one. */
  db?: Db;
  /** Overrides for config fields (top level; replace `google`, `discord` or `anthropic` as a whole). */
  config?: Partial<Config>;
  /** Start time of the fake clock. */
  now?: Date | string;
}

export interface RequestOptions {
  headers?: Record<string, string>;
  /** Do not add the CSRF token or the Origin header (for CSRF tests). */
  raw?: boolean;
  /** Body encoding for post, put and patch. Default "form". */
  format?: "form" | "json";
}

export interface TestClient {
  get(path: string, opts?: RequestOptions): Promise<Response>;
  post(path: string, body?: Record<string, string> | Record<string, unknown>, opts?: RequestOptions): Promise<Response>;
  put(path: string, body?: Record<string, string> | Record<string, unknown>, opts?: RequestOptions): Promise<Response>;
  patch(path: string, body?: Record<string, string> | Record<string, unknown>, opts?: RequestOptions): Promise<Response>;
  delete(path: string, opts?: RequestOptions): Promise<Response>;
  /** Any request; `init.method` defaults to GET. CSRF and Origin are added to unsafe methods unless `raw`. */
  request(path: string, init?: RequestInit & { raw?: boolean }): Promise<Response>;
  /** The person this client signs in as; undefined for `anonymous`. */
  readonly actor: Actor | undefined;
}

export interface TestApp {
  app: OpenOrg;
  db: Db;
  fakes: Fakes;
  clock: Fakes["clock"];
  config: Config;
  /** Every log line written, already redacted. */
  logLines: string[];
  /** A client signed in as `role` (person id defaults: admin 1, board 2, team 3). */
  as(role: Role, personId?: number): TestClient;
  /** A client with no session. */
  anonymous: TestClient;
}

const DEFAULT_IDS: Record<Role, number> = { admin: 1, board: 2, team: 3 };
export const TEST_CSRF_TOKEN = "test-csrf-token";
const ACTOR_HEADER = "x-test-actor";

function fakeAuthenticator(db: Db, now: () => Date): Authenticator {
  return (c) => {
    const header = c.req.header(ACTOR_HEADER);
    if (!header) return undefined;
    const [role, id] = header.split(":");
    const personId = Number(id);
    if ((role !== "admin" && role !== "board" && role !== "team") || !Number.isInteger(personId)) return undefined;
    let row = db.prepare("select id, email, display_name, active from people where id = ?").get(personId) as
      | { id: number; email: string; display_name: string; active: number }
      | undefined;
    // Like the real session loader: an inactive person has no session (A-11).
    if (row && row.active !== 1) return undefined;
    if (!row) {
      const at = now().toISOString();
      const email = `person${personId}@example.org`;
      const displayName = `Test Person ${personId}`;
      db.prepare(
        "insert into people (id, email, display_name, role, active, created_at, updated_at) values (?, ?, ?, ?, 1, ?, ?)",
      ).run(personId, email, displayName, role, at, at);
      row = { id: personId, email, display_name: displayName, active: 1 };
    } else {
      db.prepare("update people set role = ? where id = ?").run(role, personId);
    }
    return { personId, role, email: row.email, displayName: row.display_name, csrfToken: TEST_CSRF_TOKEN };
  };
}

export async function buildTestApp(opts: TestAppOptions = {}): Promise<TestApp> {
  const fakes = makeFakes(opts.now === undefined ? {} : { now: opts.now });
  const db = opts.db ?? makeTestDb();
  const config = exampleConfig(opts.config);
  const sink = captureSink();
  const log = createLogger({ redact: secretValues(config), sink, now: () => fakes.clock.now() });

  const app = await createApp({
    config,
    ports: fakes.ports,
    db,
    clock: fakes.clock,
    log,
    ...(opts.modules ? { modules: opts.modules } : {}),
    ...(opts.modulesDir ? { modulesDir: opts.modulesDir } : {}),
    ...(opts.realAuth === true ? {} : { authenticator: fakeAuthenticator(db, () => fakes.clock.now()) }),
  });

  const origin = new URL(config.baseUrl).origin;

  function makeClient(actor: Actor | undefined, actorHeader: string | undefined): TestClient {
    const request: TestClient["request"] = (path, init = {}) => {
      const { raw, ...rest } = init;
      const method = (rest.method ?? "GET").toUpperCase();
      const headers = new Headers(rest.headers);
      if (actorHeader && !opts.realAuth) headers.set(ACTOR_HEADER, actorHeader);
      if (!raw && !["GET", "HEAD", "OPTIONS"].includes(method)) {
        if (!headers.has("origin")) headers.set("origin", origin);
        if (actor && !headers.has("x-csrf-token")) headers.set("x-csrf-token", actor.csrfToken);
      }
      return app.fetch(new Request(origin + path, { ...rest, method, headers }));
    };

    const send = (method: string) => (path: string, body?: Record<string, unknown>, o: RequestOptions = {}) => {
      const headers: Record<string, string> = { ...o.headers };
      let encoded: string | undefined;
      if (body !== undefined) {
        if (o.format === "json") {
          headers["content-type"] = "application/json";
          encoded = JSON.stringify(body);
        } else {
          headers["content-type"] = "application/x-www-form-urlencoded";
          const fields: Record<string, string> = {};
          for (const [k, v] of Object.entries(body)) fields[k] = String(v);
          if (actor && !o.raw && !("_csrf" in fields)) fields["_csrf"] = actor.csrfToken;
          encoded = new URLSearchParams(fields).toString();
        }
      }
      return request(path, { method, headers, ...(encoded === undefined ? {} : { body: encoded }), raw: o.raw === true });
    };

    return {
      actor,
      request,
      get: (path, o = {}) => request(path, { method: "GET", headers: o.headers ?? {} }),
      post: send("POST"),
      put: send("PUT"),
      patch: send("PATCH"),
      delete: (path, o = {}) => request(path, { method: "DELETE", headers: o.headers ?? {}, raw: o.raw === true }),
    };
  }

  return {
    app,
    db,
    fakes,
    clock: fakes.clock,
    config,
    logLines: sink.lines,
    anonymous: makeClient(undefined, undefined),
    as(role, personId = DEFAULT_IDS[role]) {
      const actor: Actor = {
        personId,
        role,
        email: `person${personId}@example.org`,
        displayName: `Test Person ${personId}`,
        csrfToken: TEST_CSRF_TOKEN,
      };
      return makeClient(actor, `${role}:${personId}`);
    },
  };
}
