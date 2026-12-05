import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { unlistedWildcardRoutes } from "../helpers/routes.js";
import { CONTENT_SECURITY_POLICY } from "../../src/web/middleware/security-headers.js";
import { findByEmail } from "../../src/modules/registry/people.js";
import { HELP_PAGES } from "../../src/modules/control-centre/help.js";
import type { Role } from "../../src/web/types.js";
import { buildTestApp, type TestApp, type TestClient } from "../helpers/app.js";
import { signIn, type SignedInClient } from "../helpers/sign-in.js";

/**
 * Whole-system sweep. The application is assembled exactly as in production (every module under
 * src/modules, the real authenticator) and the route table is read from it at run time. Nothing here
 * names a route that the application does not register, except the expectation table, which must
 * cover every registered route (a route missing from it fails).
 */

type Access = "public" | "signed-in" | "admin";

/** Who may use each route. Keyed by `METHOD pattern`. A route missing here fails the sweep. */
const EXPECTED: Record<string, Access> = {
  "GET /healthz": "public",
  "GET /login": "public",
  "GET /auth/google/start": "public",
  "GET /auth/google/callback": "public",
  "POST /logout": "signed-in",
  "GET /": "signed-in",
  "GET /panels/:id": "signed-in", // refined per panel from the panel registry below
  "GET /help": "signed-in",
  "GET /help/:slug": "signed-in",
  "GET /api/me": "signed-in",
  "GET /me": "signed-in",
  "POST /me/links/discord/delete": "signed-in",
  "POST /link/discord/start": "signed-in",
  "GET /link/discord/callback": "signed-in",
  "GET /links": "admin",
  "POST /links": "admin",
  "POST /links/:id": "admin",
  "POST /links/:id/delete": "admin",
  "GET /api/people": "admin",
  "GET /api/people/:id": "admin",
  "GET /api/registry/lookup": "admin",
  "POST /people/:id/role": "admin",
  "POST /people/:id/links/:tool": "admin",
  "POST /people/:id/links/:tool/delete": "admin",
  "GET /people": "admin",
  "GET /people/:id": "admin",
  "POST /sync/run": "admin",
  "GET /settings": "admin",
  "GET /settings/general": "admin",
  "POST /settings/general": "admin",
  "GET /api/settings": "admin",
  "PUT /api/settings": "admin",
  "GET /settings/claude": "admin",
  "POST /settings/claude/test": "admin",
  "GET /settings/discord": "admin",
  "POST /settings/discord/server": "admin",
  "POST /settings/discord/test-message": "admin",
  "POST /settings/discord/check": "admin",
  "GET /api/status": "admin",
  "POST /status/check": "admin",
};

/**
 * Cases where a route does not behave as EXPECTED says and the owning file is not part of this plan.
 * Each entry is `{ route, who, expected, actual, owner }`; the case is skipped from the failing set and
 * reported. Empty means the sweep found no defect.
 */
const KNOWN_DEFECTS: { route: string; who: string; expected: string; actual: string; owner: string }[] = [];

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const ROLES: Role[] = ["admin", "board", "team"];

interface RouteDef {
  method: string;
  pattern: string;
  label: string;
}

function walk(t: TestApp): RouteDef[] {
  const seen = new Set<string>();
  const out: RouteDef[] = [];
  for (const r of t.app.hono.routes) {
    if (!METHODS.has(r.method) || r.path.includes("*")) continue;
    const label = `${r.method} ${r.path}`;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({ method: r.method, pattern: r.path, label });
  }
  return out;
}

interface Obs {
  status: number;
  location: string | null;
  contentType: string;
  headers: Record<string, string>;
  body: string;
}

async function observe(res: Response): Promise<Obs> {
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => (headers[k] = v));
  return { status: res.status, location: res.headers.get("location"), contentType: res.headers.get("content-type") ?? "", headers, body: await res.text() };
}

async function world() {
  const t = await buildTestApp({ realAuth: true });
  const user = (id: string, email: string, name: string) => ({ id, primaryEmail: email, fullName: name, suspended: false, archived: false });
  t.fakes.googleDirectory.setUsers([
    user("d1", "first.admin@example.org", "First Admin"),
    user("d2", "board.person@example.org", "Board Person"),
    user("d3", "team.person@example.org", "Team Person"),
  ]);
  const admin = await signIn(t, { email: "first.admin@example.org" });
  const sync = await admin.post("/sync/run", {});
  if (sync.status >= 400) throw new Error(`sync failed with ${sync.status}`);
  const boardId = findByEmail(t.db, "board.person@example.org")!.id;
  const teamId = findByEmail(t.db, "team.person@example.org")!.id;
  const promoted = await admin.post(`/people/${boardId}/role`, { role: "board" });
  if (promoted.status >= 400) throw new Error(`promotion failed with ${promoted.status}`);
  const board = await signIn(t, { email: "board.person@example.org" });
  const team = await signIn(t, { email: "team.person@example.org" });
  return { t, admin, board, team, teamId, emails: { admin: "first.admin@example.org", board: "board.person@example.org", team: "team.person@example.org" } };
}

const W = await world();
const { t } = W;
const routes = walk(t);
const clients: Record<Role, SignedInClient> = { admin: W.admin, board: W.board, team: W.team };

function fill(pattern: string): string {
  return pattern
    .replace("/panels/:id", "/panels/links")
    .replace("/help/:slug", `/help/${HELP_PAGES[0]!.slug}`)
    .replace("/links/:id", "/links/1")
    .replace("/people/:id", `/people/${W.teamId}`)
    .replace(":tool", "discord");
}

/** A request as `who` with a valid token and Origin. Unsafe methods carry an empty body. */
async function send(client: TestClient, r: { method: string; path: string }): Promise<Obs> {
  const json = r.method === "PUT" || r.method === "PATCH";
  const res = r.method === "GET" ? await client.get(r.path) : await client.request(r.path, {
    method: r.method,
    headers: json ? { "content-type": "application/json" } : { "content-type": "application/x-www-form-urlencoded" },
    body: json ? "{}" : "",
  });
  return observe(res);
}

/** One observation per (route, who). A logout gets a throw-away session so it cannot end the shared ones. */
const obs = new Map<string, Obs>();
async function clientFor(who: Role | "anonymous", route: RouteDef): Promise<TestClient> {
  if (who === "anonymous") return t.anonymous;
  if (route.pattern === "/logout") return signIn(t, { email: W.emails[who] });
  return clients[who];
}
const WHO = ["anonymous", "board", "team", "admin"] as const;
for (const route of routes) {
  for (const who of WHO) {
    const client = await clientFor(who, route);
    obs.set(`${route.label}|${who}`, await send(client, { method: route.method, path: fill(route.pattern) }));
  }
}
const o = (route: RouteDef, who: (typeof WHO)[number]): Obs => obs.get(`${route.label}|${who}`)!;

const PUBLIC_ALLOW_LIST = ["GET /login", "GET /auth/google/start", "GET /auth/google/callback", "GET /healthz"];

function expectedFor(route: RouteDef): Access | undefined {
  return EXPECTED[route.label];
}

function isKnown(route: RouteDef, who: string): boolean {
  return KNOWN_DEFECTS.some((d) => d.route === route.label && d.who === who);
}

/** The signed-out answer the shell must give: redirect for a page GET, 401 for everything else. */
function signedOutRefusal(route: RouteDef, ob: Obs): string | undefined {
  const page = route.method === "GET" && !route.pattern.startsWith("/api");
  if (page) return ob.status === 302 && ob.location === "/login" ? undefined : `expected 302 to /login, got ${ob.status} ${ob.location ?? ""}`;
  return ob.status === 401 ? undefined : `expected 401, got ${ob.status}`;
}

describe("route table", () => {
  it("is read from the assembled application and includes every module's routes", () => {
    const labels = routes.map((r) => r.label);
    for (const probe of ["POST /logout", "GET /panels/:id", "GET /people", "GET /settings", "POST /settings/discord/check", "POST /sync/run", "GET /api/status", "POST /status/check"]) {
      expect(labels, probe).toContain(probe);
    }
    expect(routes.every((r) => !r.pattern.includes("*"))).toBe(true);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("every registered route has an entry in the expectation table", () => {
    expect(routes.filter((r) => expectedFor(r) === undefined).map((r) => r.label)).toEqual([]);
  });

  it("every entry of the expectation table is a registered route", () => {
    const labels = new Set(routes.map((r) => r.label));
    expect(Object.keys(EXPECTED).filter((k) => !labels.has(k))).toEqual([]);
  });

  it("the public allow-list in the table is exactly the sign-in pages and the health check", () => {
    expect(Object.entries(EXPECTED).filter(([, a]) => a === "public").map(([k]) => k).sort()).toEqual([...PUBLIC_ALLOW_LIST].sort());
  });

  for (const route of routes) {
    it(`${route.label} has an expectation entry`, () => {
      expect(expectedFor(route), `${route.label} is missing from the expectation table`).toBeDefined();
    });
  }
});

describe("route coverage (B-16)", () => {
  it("B-16 every route on ALL or under a wildcard is a known middleware entry, so none can skip the sweep", () => {
    expect(unlistedWildcardRoutes(t.app.hono.routes)).toEqual([]);
  });

  it("B-16 the check does see an app.all route and a wildcard route that is not listed", () => {
    const probe = new Hono();
    probe.all("/anything", (c) => c.text("x"));
    probe.get("/files/*", (c) => c.text("x"));
    probe.use("*", async (_c, next) => next());
    expect(unlistedWildcardRoutes(probe.routes)).toEqual(["ALL /anything", "GET /files/*"]);
    expect(unlistedWildcardRoutes(probe.routes, ["ALL /*", "ALL /anything", "GET /files/*"])).toEqual([]);
  });
});

describe("signed out", () => {
  for (const route of routes) {
    const access = expectedFor(route);
    it(`AC-2.7 ${route.label} signed out`, () => {
      expect(access, `${route.label} is missing from the expectation table`).toBeDefined();
      const ob = o(route, "anonymous");
      if (access === "public") {
        expect(ob.status, "allow-listed route").toBeLessThan(500);
        expect(ob.location === "/login" && ob.status === 302, "allow-listed route must not bounce to /login").toBe(false);
      } else {
        expect(signedOutRefusal(route, ob)).toBeUndefined();
      }
    });
  }

  it("AC-2.7 no route outside the sign-in allow-list returns 200 to a signed-out request", () => {
    const bad = routes.filter((r) => !PUBLIC_ALLOW_LIST.includes(r.label) && o(r, "anonymous").status === 200).map((r) => r.label);
    expect(bad).toEqual([]);
    for (const r of routes.filter((r) => !PUBLIC_ALLOW_LIST.includes(r.label))) expect(signedOutRefusal(r, o(r, "anonymous")), r.label).toBeUndefined();
  });

  it("AC-2.7 the allow-list answers signed out without a redirect to sign-in", () => {
    for (const label of PUBLIC_ALLOW_LIST) {
      const ob = obs.get(`${label}|anonymous`)!;
      expect(ob, label).toBeDefined();
      expect(ob.location === "/login", label).toBe(false);
    }
    expect(obs.get("GET /login|anonymous")!.status).toBe(200);
    expect(obs.get("GET /healthz|anonymous")!.status).toBe(200);
  });

  it("AC-2.7 a signed-out request carrying x-test-actor is still refused under the real authenticator", async () => {
    const headers = { "x-test-actor": "admin:1" };
    const page = await t.anonymous.get("/", { headers });
    expect(page.status).toBe(302);
    expect(page.headers.get("location")).toBe("/login");
    expect((await t.anonymous.get("/api/people", { headers })).status).toBe(401);
    expect((await t.anonymous.get("/settings", { headers })).status).toBe(302);
    expect((await t.anonymous.post("/sync/run", {}, { headers })).status).toBe(401);
    // and it does not turn a real board session into an admin one
    expect((await clients.board.get("/api/people", { headers })).status).toBe(403);
  });

  it("static files stay public and every other path needs a session", async () => {
    expect((await t.anonymous.get("/static/style.css")).status).toBe(200);
    expect((await t.anonymous.get("/no-such-page")).status).toBe(302);
  });
});

describe("role matrix", () => {
  for (const route of routes) {
    const access = expectedFor(route);
    if (route.pattern === "/panels/:id" || access === "public") continue; // panels: per registered panel below; public routes: no role rule
    for (const who of ["board", "team"] as const) {
      it(`${route.label} as a ${who === "board" ? "Board member" : "Team member"}`, () => {
        expect(access, `${route.label} is missing from the expectation table`).toBeDefined();
        const ob = o(route, who);
        if (access === "admin") expect(ob.status, "role refusal").toBe(403);
        else {
          expect(ob.status, "must not be refused").not.toBe(401);
          expect(ob.status, "must not be refused").not.toBe(403);
          expect(ob.status).toBeLessThan(500);
        }
      });
    }
    it(`${route.label} as an Admin`, () => {
      expect(access, `${route.label} is missing from the expectation table`).toBeDefined();
      const ob = o(route, "admin");
      expect(ob.status, "an Admin is never refused by role").not.toBe(401);
      expect(ob.status, "an Admin is never refused by role").not.toBe(403);
      expect(ob.status).toBeLessThan(500);
    });
  }

  it("a Board member is refused (403) on every route outside the shared list", () => {
    const bad = routes.filter((r) => expectedFor(r) === "admin" && !isKnown(r, "board") && o(r, "board").status !== 403).map((r) => r.label);
    expect(bad).toEqual([]);
  });

  it("a Team member is refused (403) on every route outside the shared list", () => {
    const bad = routes.filter((r) => expectedFor(r) === "admin" && !isKnown(r, "team") && o(r, "team").status !== 403).map((r) => r.label);
    expect(bad).toEqual([]);
  });

  it("an Admin is never refused by role", () => {
    const bad = routes.filter((r) => r.pattern !== "/panels/:id" && expectedFor(r) !== "public" && [401, 403].includes(o(r, "admin").status)).map((r) => r.label);
    expect(bad).toEqual([]);
  });

  it("the shared routes answer every signed-in role", () => {
    for (const r of routes.filter((r) => expectedFor(r) === "signed-in" && r.pattern !== "/panels/:id")) {
      for (const who of ROLES) expect([401, 403].includes(o(r, who).status), `${r.label} as ${who}`).toBe(false);
    }
  });

  describe("panels follow the registry", () => {
    for (const panel of t.app.panels.list()) {
      for (const role of ROLES) {
        it(`GET /panels/${panel.id} as ${role} is ${panel.roles.includes(role) ? "200" : "403"}`, async () => {
          const res = await clients[role].get(`/panels/${panel.id}`);
          expect(res.status).toBe(panel.roles.includes(role) ? 200 : 403);
        });
      }
      it(`GET /panels/${panel.id} signed out is refused`, async () => {
        expect((await t.anonymous.get(`/panels/${panel.id}`)).status).toBe(302);
      });
    }
    it("links and help are open to every role and status is Admin only", async () => {
      for (const role of ROLES) {
        expect((await clients[role].get("/panels/links")).status).toBe(200);
        expect((await clients[role].get("/panels/help")).status).toBe(200);
      }
      expect((await clients.board.get("/panels/status")).status).toBe(403);
      expect((await clients.team.get("/panels/status")).status).toBe(403);
      expect((await clients.admin.get("/panels/status")).status).toBe(200);
      expect((await clients.admin.get("/panels/no-such-panel")).status).toBe(404);
    });
  });
});

const unsafe = routes.filter((r) => UNSAFE.has(r.method));
const origin = new URL(t.config.baseUrl).origin;
const csrfObs = new Map<string, { noToken: Obs; foreign: Obs }>();
for (const r of unsafe) {
  const path = fill(r.pattern);
  const json = r.method === "PUT" || r.method === "PATCH";
  const type = { "content-type": json ? "application/json" : "application/x-www-form-urlencoded" };
  const body = json ? "{}" : "";
  const useClient = r.pattern === "/logout" ? await signIn(t, { email: W.emails.admin }) : W.admin;
  const noToken = await observe(await useClient.request(path, { method: r.method, raw: true, headers: { ...type, origin }, body }));
  const foreign = await observe(
    await useClient.request(path, {
      method: r.method,
      raw: true,
      headers: { ...type, origin: "https://evil.example.net", "x-csrf-token": useClient.csrfToken },
      body,
    }),
  );
  csrfObs.set(r.label, { noToken, foreign });
}


describe("CSRF", () => {
  it("the sweep covers at least the known state-changing routes", () => {
    expect(unsafe.length).toBeGreaterThanOrEqual(15);
  });

  for (const r of unsafe) {
    it(`${r.label} refuses a same-origin request with no CSRF token`, () => {
      expect(csrfObs.get(r.label)!.noToken.status).toBe(403);
    });
    it(`${r.label} refuses a valid token sent with a cross-origin Origin`, () => {
      expect(csrfObs.get(r.label)!.foreign.status).toBe(403);
    });
  }

  it("every state-changing route refuses a same-origin request with no CSRF token", () => {
    expect(unsafe.filter((r) => csrfObs.get(r.label)!.noToken.status !== 403).map((r) => r.label)).toEqual([]);
  });

  it("every state-changing route refuses a valid token sent with a cross-origin Origin", () => {
    expect(unsafe.filter((r) => csrfObs.get(r.label)!.foreign.status !== 403).map((r) => r.label)).toEqual([]);
  });

  it("a refused request changes nothing: the admin session is still valid and the registry is unchanged", async () => {
    expect((await W.admin.get("/api/people")).status).toBe(200);
    const people = (await (await W.admin.get("/api/people")).json()) as { people?: unknown[] } | unknown[];
    expect(Array.isArray(people) ? people.length : (people.people?.length ?? 3)).toBe(3);
  });
});

describe("security headers", () => {
  const all = [...obs.entries()];
  const headerProblems = (ob: Obs): string[] => {
    const problems: string[] = [];
    if (ob.headers["content-security-policy"] !== CONTENT_SECURITY_POLICY) problems.push("content-security-policy");
    if (ob.headers["x-content-type-options"] !== "nosniff") problems.push("x-content-type-options");
    if (ob.headers["referrer-policy"] !== "same-origin") problems.push("referrer-policy");
    if (ob.headers["cache-control"] !== "no-store") problems.push("cache-control");
    return problems;
  };

  for (const route of routes) {
    it(`${route.label} carries the security headers for every actor`, () => {
      for (const who of WHO) expect(headerProblems(o(route, who)), `${route.label} as ${who}`).toEqual([]);
    });
  }

  it("every HTML response carries the security headers the shell sets", () => {
    const html = all.filter(([, ob]) => ob.contentType.includes("text/html"));
    expect(html.length).toBeGreaterThan(20);
    expect(html.flatMap(([k, ob]) => headerProblems(ob).map((p) => `${k}: ${p}`))).toEqual([]);
  });

  it("a page can not be framed and allows no inline script", () => {
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toContain("unsafe-inline");
    for (const [k, ob] of all.filter(([, x]) => x.contentType.includes("text/html"))) {
      expect(ob.body, k).not.toMatch(/<script\b/i);
    }
  });
});
