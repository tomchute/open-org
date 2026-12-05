import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { exampleConfig, SENTINELS } from "../../test/helpers/config.js";
import { makeTestDb } from "../../test/helpers/db.js";
import { makeFakes } from "../../test/fakes/index.js";
import { secretValues } from "../config/index.js";
import { captureSink, createLogger } from "../log.js";
import { createApp, type AppDeps } from "./app.js";
import type { AppModule, Authenticator } from "./module.js";
import { requireRole } from "./middleware/roles.js";
import type { Role } from "./types.js";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../test/fixtures/modules");
const BASE = "http://localhost:3000";

const authenticator: Authenticator = (c) => {
  const role = c.req.header("x-test-role") as Role | undefined;
  if (!role) return undefined;
  return { personId: 1, role, email: "person@example.org", displayName: "Person One", csrfToken: "tok-1" };
};

async function make(over: Partial<AppDeps> = {}) {
  const fakes = makeFakes();
  const config = over.config ?? exampleConfig();
  const sink = captureSink();
  const db = over.db ?? makeTestDb();
  const app = await createApp({
    config,
    ports: fakes.ports,
    db,
    log: createLogger({ redact: secretValues(config), sink }),
    authenticator,
    ...over,
  });
  return { app, db, sink, get: (p: string, headers: Record<string, string> = {}) => app.fetch(new Request(BASE + p, { headers })) };
}

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("createApp", () => {
  it("AC-2.7 a signed-out GET to a registered page redirects to /login, a signed-out API call is 401, and /healthz is 200", async () => {
    const page: AppModule = {
      id: "pages",
      register({ app }) {
        app.get("/secret-page", (c) => c.text("secret"));
        app.get("/api/thing", (c) => c.json({ thing: 1 }));
      },
    };
    const { get } = await make({ modules: [page] });
    const redirect = await get("/secret-page");
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get("location")).toBe("/login");
    expect((await get("/api/thing")).status).toBe(401);
    expect((await get("/healthz")).status).toBe(200);
    expect((await get("/secret-page", { "x-test-role": "team" })).status).toBe(200);
  });

  it("a module registers a route and a panel through the context without any shared file being edited", async () => {
    const { app, get } = await make({ modulesDir: fixtures });
    expect(await (await get("/alpha", { "x-test-role": "team" })).text()).toBe("alpha page");
    expect(app.panels.list().map((p) => p.id)).toEqual(["beta-panel", "alpha-panel"]);
    expect(app.panels.visibleTo("team").map((p) => p.id)).toEqual(["alpha-panel"]);
    expect(app.panels.visibleTo("board").map((p) => p.id)).toEqual(["beta-panel", "alpha-panel"]);
  });

  it("a path registered with publicPath is reachable signed out", async () => {
    const { get } = await make({ modulesDir: fixtures });
    const res = await get("/beta-public");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("beta public");
    expect((await get("/alpha")).status).toBe(302);
  });

  it("AC-1.1 /healthz returns 200 with status ok and 503 once the database is closed", async () => {
    const { get, db } = await make();
    const ok = await get("/healthz");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ status: "ok" });
    db.close();
    const down = await get("/healthz");
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ status: "unavailable" });
  });

  it("security headers are present, including CSP with frame-ancestors none", async () => {
    const { get } = await make();
    const res = await get("/healthz");
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("same-origin");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const redirect = await get("/anything");
    expect(redirect.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect((await get("/static/nope.css")).headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("Strict-Transport-Security is sent when the base URL is https and not when it is http://localhost", async () => {
    const https = await make({ config: exampleConfig({ baseUrl: "https://open-org.example.org" }) });
    expect((await https.get("/healthz")).headers.get("strict-transport-security")).toBe("max-age=31536000");
    const http = await make();
    expect((await http.get("/healthz")).headers.get("strict-transport-security")).toBeNull();
  });

  it("an unhandled error returns a generic body with no secret and no stack", async () => {
    const boom: AppModule = {
      id: "boom",
      register({ app }) {
        app.get("/boom", () => {
          throw new Error(`failed with ${SENTINELS.googleClientSecret}`);
        });
        app.get("/api/boom", () => {
          throw new Error(`failed with ${SENTINELS.discordBotToken}`);
        });
      },
    };
    const { get, sink } = await make({ modules: [boom] });
    for (const p of ["/boom", "/api/boom"]) {
      const res = await get(p, { "x-test-role": "admin" });
      const body = await res.text();
      expect(res.status).toBe(500);
      expect(body).toContain("Something went wrong.");
      expect(body).not.toContain("SENTINEL");
      expect(body).not.toContain("failed with");
      expect(body).not.toMatch(/\bat\s.+\(/);
    }
    expect(sink.lines.length).toBeGreaterThan(0);
    for (const line of sink.lines) expect(line).not.toContain("SENTINEL");
  });

  it("serves files from the static directory, answers 404 for a missing one, and refuses path traversal", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-static-"));
    tmp.push(dir);
    fs.writeFileSync(path.join(dir, "a.css"), "body{}");
    fs.writeFileSync(path.join(os.tmpdir(), "open-org-outside.txt"), "outside");
    const { get } = await make({ staticDir: dir });
    const ok = await get("/static/a.css");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/css");
    expect(ok.headers.get("cache-control")).not.toBe("no-store");
    expect((await get("/static/missing.css")).status).toBe(404);
    expect((await get("/static/..%2fopen-org-outside.txt")).status).toBe(404);
    const none = await make({ staticDir: path.join(dir, "does-not-exist") });
    expect((await none.get("/static/a.css")).status).toBe(404);
    fs.rmSync(path.join(os.tmpdir(), "open-org-outside.txt"), { force: true });
  });

  it("start calls each module in order and stop calls them in reverse", async () => {
    const events: string[] = [];
    const m = (id: string, order: number): AppModule => ({
      id,
      order,
      register: () => void events.push(`register ${id}`),
      start: () => void events.push(`start ${id}`),
      stop: () => void events.push(`stop ${id}`),
    });
    const { app } = await make({ modules: [m("two", 2), m("one", 1)] });
    await app.start();
    await app.stop();
    expect(events).toEqual(["register one", "register two", "start one", "start two", "stop two", "stop one"]);
  });

  it("uses an authenticator set by a module only when none was injected", async () => {
    const auth: AppModule = {
      id: "auth",
      register({ app, setAuthenticator }) {
        setAuthenticator(() => ({ personId: 9, role: "admin", email: "a@example.org", displayName: "A", csrfToken: "t" }));
        app.get("/who", requireRole("admin"), (c) => c.text(String(c.get("actor")?.personId)));
      },
    };
    const injected = await make({ modules: [auth] });
    expect((await injected.get("/who")).status).toBe(302);
    const real = await make({ modules: [auth], authenticator: undefined });
    expect(await (await real.get("/who")).text()).toBe("9");
  });
});
