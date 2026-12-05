---
phase: 01-foundation
plan: 01
subsystem: infra
tags: [hono, jsx, better-sqlite3, vitest, typescript, ports, fakes]
requires: []
provides:
  - Toolchain, pinned dependencies, configuration, redacting logger, SQLite connection, migration runner and the Phase 1 schema (Session A)
  - Four service ports with offline fakes (Google sign-in, Google directory, Discord, Claude) and a Clock
  - HTTP shell (`createApp`) with the module seam, the Control Centre panel seam and the security middleware
  - Response helpers, OAuth attempt store, layout view, stylesheet and the `buildTestApp` test helper
  - STACK.md with pinned versions and configuration names
affects: [plans 02 to 09 of phase 01]
tech-stack:
  added: [hono 4.13.23, better-sqlite3 13.2.0, vitest 5.1.2, typescript 6.0.3]
  patterns: [module directories under src/modules, ports with recording fakes, deny-by-default auth gate, server-rendered JSX]
key-files:
  created: [src/ports/*, test/fakes/*, src/web/*, src/web/middleware/*, src/web/views/*, src/web/static/style.css, test/helpers/app.ts, test/helpers/config.ts, test/fixtures/modules/*]
  modified: [STACK.md]
requirements-completed: [FOUND-01, FOUND-02, FOUND-06, CC-01]
duration: one session (B), tasks 4 to 6
completed: 2026-12-05
---

# Phase 1 Plan 01: Skeleton Summary

**A compiling, linted, tested skeleton: configuration, database, ports with fakes, an HTTP shell with route, panel and port seams, and the security middleware, so plans 02 to 09 add files under their own directories and edit nothing shared.**

Session A (Tasks 1 to 3) is described in `01-01-SESSION-A-SUMMARY.md` (pinned versions, config, logger, database and migration signatures, schema notes). This file covers the whole plan.

## Task commits

1. Task 1 toolchain: `2f33d91`
2. Task 2 configuration and logger: `807861d`
3. Task 3 database and schema: `7192645`
4. Task 4 ports and fakes: `d6363a1`
5. Task 5a HTTP shell, seams, middleware: `5eaa0a0`
6. Task 5b helpers, OAuth attempts, views, test app: `b010cba`
7. Task 6 STACK.md: `7a806dc`

## Commands that pass (no network)

`npm run typecheck`, `npm run lint`, `npx vitest run` (12 files, 58 tests), `npm run build` (compiles and passes the `dist/` layout check in `scripts/copy-assets.mjs`).

## Deviations

1. Session A deviations 1 to 6 stand (see the Session A summary).
2. Extra file `test/helpers/config.ts` (`exampleConfig`, `SENTINELS`): Task 5a tests need a config before `test/helpers/app.ts` exists, and `buildTestApp` reuses it.
3. Extra test file `test/helpers/app.test.ts`, extra tests in `src/web/*.test.ts` (static directory and traversal, module authenticator, start/stop order, public POST, signed-out POST, layout escaping, OAuth purge).
4. `createApp` takes an extra optional dependency `staticDir` (default: `static` beside `app.ts`). The plan needs a missing static directory to answer 404, which needs an override.
5. Static files are served by a small handler in `app.ts` (GET and HEAD only, path confined to the directory, small content-type map), not Hono's `serveStatic`, which resolves its root against the working directory and so breaks between `src` and `dist`.
6. Dynamic import of a `.ts` file by absolute file URL works under Vitest 5, so the `import.meta.glob` fallback was not needed. Loader tests write their temporary modules as `index.js` with a `package.json` of `{"type":"module"}`.
7. `deps.modules` are sorted by `(order ?? 100, id)` like discovered ones, and a duplicate id among them throws.
8. The authenticator runs on every request except `/healthz` and `/static/*`, including public paths, so a public page (for example `/login`) can see whether the visitor is signed in. The auth gate still decides access.
9. `Panel.render` may return a `hono/jsx` node built with `jsx()` as well as a TSX element (type `PanelContent`), so `.ts` fixtures and modules can register panels.
10. `consumeAttempt` deletes an expired row but leaves a row of another purpose untouched (it is not consumed); `purgeExpiredAttempts(db, now)` is an extra export.
11. AC-8.2's "a direct request for its content as a Team member returns 403" has no route in this plan (the home page is plan 04). A route that serves panel content must check `panels.get(id)?.roles.includes(actor.role)` or use `requireRole`.

## Seams for later plans

Imports below are written as from a file in `src/modules/<name>/`; tests use `../../../test/...`.

### 1. Route and panel registration (module seam)

Files: `src/web/module.ts`, `src/web/loader.ts`, `src/web/panels.ts`, `src/web/types.ts`.

```ts
// types.ts
export type Role = "admin" | "board" | "team";  export const ROLES: readonly Role[];
export interface Actor { personId: number; role: Role; email: string; displayName: string; csrfToken: string }
export type AppEnv = { Variables: { actor?: Actor } };
// module.ts
export type Authenticator = (c: Context<AppEnv>) => Actor | undefined | Promise<Actor | undefined>;
export interface ModuleContext { app: Hono<AppEnv>; config: Config; db: Db; ports: Ports; clock: Clock; log: Logger; panels: PanelRegistry;
  publicPath(method: string, path: string): void; setAuthenticator(fn: Authenticator): void }
export interface AppModule { id: string; order?: number; register(ctx: ModuleContext): void | Promise<void>; start?(ctx: ModuleContext): void | Promise<void>; stop?(): void | Promise<void> }
// panels.ts
export interface PanelContext { actor: Actor; db: Db; config: Config; clock: Clock }
export type PanelContent = JSX.Element | JSXNode;
export interface Panel { id: string; title: string; roles: Role[]; order?: number; render(ctx: PanelContext): PanelContent | Promise<PanelContent> }
export interface PanelRegistry { register(p: Panel): void; list(): Panel[]; visibleTo(role: Role): Panel[]; get(id: string): Panel | undefined }
export function createPanelRegistry(): PanelRegistry
// loader.ts
export function discoverModules(dir: string): Promise<AppModule[]>;  export function sortModules(modules: AppModule[]): AppModule[]
```

Usage (plan 02 registers a route and a panel; the file is `src/modules/registry/index.ts`, default export, discovered at start-up):

```ts
import type { AppModule } from "../../web/module.js";
import { requireRole } from "../../web/middleware/roles.js";
const registry: AppModule = { id: "registry", order: 20, register(ctx) {
  ctx.app.get("/people", requireRole("admin"), (c) => c.html(<PeoplePage db={ctx.db} />));
  ctx.panels.register({ id: "registry", title: "People", roles: ["admin"], render: ({ db }) => <PeoplePanel db={db} /> });
} };
export default registry;
```

Discovery loads `src/modules/<dir>/index.js` or `index.ts` (default export with string `id` and a `register` function), orders by `(order ?? 100, id)`, throws on a duplicate id (naming both directories) or a bad shape (naming the directory), skips directories without an index, and treats a missing `src/modules` as zero modules. Module files outside `index.ts` are imported by the module itself.

### 2. Authentication hook (plan 05 only)

`ctx.setAuthenticator(fn)`. The shell runs it on every request except `/healthz` and `/static/*` and sets `c.get("actor")`. It is ignored when `createApp` was given `authenticator` (tests). Register sign-in pages with `ctx.publicPath("GET", "/login")` and the callback likewise; a public `POST` skips the CSRF token check but not the Origin check. The gate redirects a signed-out `GET` (non-`/api`) to `/login` with 302 and answers every other signed-out request 401 JSON.

### 3. createApp and the OpenOrg handle

File `src/web/app.ts`.

```ts
export interface AppDeps { config: Config; ports: Ports; db: Db; clock?: Clock; log?: Logger; modulesDir?: string; modules?: AppModule[]; authenticator?: Authenticator; staticDir?: string }
export interface OpenOrg { fetch(req: Request): Promise<Response>; hono: Hono<AppEnv>; panels: PanelRegistry; db: Db; start(): Promise<void>; stop(): Promise<void> }
export function createApp(deps: AppDeps): Promise<OpenOrg>
```

`clock` defaults to `ports.clock`, `log` to a redacting logger over `secretValues(config)`. `start()` calls each module's `start` in order; `stop()` calls `stop` in reverse and logs, not throws, a failure. Plan 09's `main.ts` must never pass `authenticator`.

### 4. Middleware and response helpers

Files: `src/web/middleware/{security-headers,auth-gate,csrf,roles}.ts`, `src/web/respond.ts`.

```ts
export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv>   // 401 no actor, 403 role not listed; JSON under /api, text otherwise
export function isApiPath(path: string): boolean
export function respond(c: Context, o: { status?: number; json: unknown; redirectTo: string; msg?: string }): Response  // JSON for /api or Accept json, else 303 to redirectTo?msg=
export function flash(c: Context, map: Record<string, string>): string | undefined  // unknown ?msg= codes ignored
```

Usage: `app.post("/api/x", requireRole("admin"), (c) => respond(c, { json: { ok: true }, redirectTo: "/settings", msg: "saved" }))`. Forms must include `<CsrfField token={actor.csrfToken} />`; JSON clients send header `x-csrf-token`. `redirectTo` must be a path starting with a single `/`.

### 5. Views

Files: `src/web/views/layout.tsx`, `src/web/views/csrf-field.tsx`, `src/web/static/style.css`.

```ts
export function Layout(props: PropsWithChildren<{ title: string; actor?: Actor; notice?: string }>): JSX.Element
export function navFor(role: Role): { label: string; href: string }[]
export function CsrfField(props: { token: string }): JSX.Element
```

Usage: `c.html(<Layout title="People" actor={actor} notice={flash(c, MESSAGES)}>...</Layout>)`. The page includes the doctype, the stylesheet link and, for a signed-in actor, role-filtered navigation and a Sign out form posting to `/logout` (plan 05 implements that route). No inline script or style is allowed by the CSP.

### 6. OAuth attempts (plans 05 and 06)

File `src/web/oauth-attempts.ts`.

```ts
export interface OauthAttempt { state: string; purpose: "google" | "discord"; personId?: number; nonce?: string; codeVerifier?: string; createdAt: string; expiresAt: string }
export function createAttempt(db: Db, purpose: OauthPurpose, data: { personId?: number; nonce?: string; codeVerifier?: string }, now: Date): OauthAttempt
export function consumeAttempt(db: Db, state: string, purpose: OauthPurpose, now: Date): OauthAttempt | undefined
export function purgeExpiredAttempts(db: Db, now: Date): number
```

### 7. Ports and fakes

Files: `src/ports/{clock,google-signin,google-directory,discord,claude,index}.ts`, `test/fakes/{clock,google-signin,google-directory,discord,claude,index}.ts`.

```ts
// src/ports/index.ts
export interface Ports { googleSignIn: GoogleSignInPort; googleDirectory: GoogleDirectoryPort; discord: DiscordPort; claude: ClaudePort; clock: Clock }
export class SignInError extends Error { readonly kind: "invalid_token" | "invalid_code" | "unreachable" | "unknown"; constructor(kind, message?) }
export class DirectoryError extends Error { readonly kind: "auth" | "unreachable" | "unknown"; constructor(kind, message?) }
// test/fakes/index.ts
export function makeFakes(opts?: { now?: Date | string }): { clock: FakeClock; googleSignIn: FakeGoogleSignIn; googleDirectory: FakeGoogleDirectory; discord: FakeDiscord; claude: FakeClaude; ports: Ports }
```

Fake methods (every fake has `calls: { method: string; args: unknown[] }[]`):
- `FakeClock(start?)`: `now()`, `setNow(d)`, `setInterval(fn, ms)` returns `{ stop() }`, `advance(ms)` fires due handlers in time order, `activeTimers`.
- `FakeGoogleSignIn`: `scopes: string[][]` (per `authorizeUrl` call), `setClaims(code, claims: IdClaims)`, `setNonceOverride(nonce: string | null | undefined)` (string replaces, null drops, undefined echoes the last nonce); an unknown code rejects with `SignInError("invalid_code")`.
- `FakeGoogleDirectory`: `setUsers(users, pageSize = 100)`, `failOnPage(n /* 1-based */, error: DirectoryError)`, `failAlways(error | undefined)`, `configure({ scopes, subject })`, `requestedScopes`, `delegatedSubject`. Page tokens are opaque strings.
- `FakeDiscord`: `setIdentity(code, { id, username })`, `setMembers(guildId, ids)`, `setBotGuilds(ids)`, `setConnection(result)`, `failDmWith(reason | undefined)`, `directMessages: { userId, text }[]`. An unknown OAuth code rejects with a plain Error.
- `FakeClaude`: `respondWith(result)`; `testKey` records `{ apiKey, model }` in `calls`.

Usage in a test: `const t = await buildTestApp({ modules: [registry] }); t.fakes.googleDirectory.setUsers(users, 100); expect(t.fakes.discord.calls).toEqual([])`.

### 8. Test app and client helpers

Files: `test/helpers/app.ts`, `test/helpers/config.ts`, `test/helpers/db.ts` (Session A).

```ts
export interface TestAppOptions { modules?: AppModule[]; modulesDir?: string; realAuth?: boolean; db?: Db; config?: Partial<Config>; now?: Date | string }
export interface RequestOptions { headers?: Record<string, string>; raw?: boolean; format?: "form" | "json" }
export interface TestClient { get(path, opts?): Promise<Response>; post(path, body?, opts?): Promise<Response>; put(...); patch(...); delete(path, opts?): Promise<Response>;
  request(path, init?: RequestInit & { raw?: boolean }): Promise<Response>; readonly actor: Actor | undefined }
export interface TestApp { app: OpenOrg; db: Db; fakes: Fakes; clock: FakeClock; config: Config; logLines: string[]; as(role: Role, personId?: number): TestClient; anonymous: TestClient }
export function buildTestApp(opts?: TestAppOptions): Promise<TestApp>
export const TEST_CSRF_TOKEN: string
// test/helpers/config.ts
export const SENTINELS: { googleClientSecret; privateKey; discordBotToken; discordClientSecret; anthropicApiKey; sessionSecret }
export function exampleConfig(overrides?: Partial<Config>): Config
```

Usage:

```ts
const t = await buildTestApp({ modules: [registry] });           // always name your modules (conventions item 8)
const admin = t.as("admin"), board = t.as("board"), team = t.as("team", 50);  // default ids 1, 2, 3
const res = await admin.post("/people/1/role", { role: "board" });            // form, with _csrf and Origin added
expect((await team.get("/people")).status).toBe(403);  expect((await t.anonymous.get("/people")).status).toBe(302);
```

Notes: the fake authenticator reads header `x-test-actor` (`<role>:<personId>`), inserts a minimal `people` row (email `person<id>@example.org`, `display_name` `Test Person <id>`, active) if the id is absent, and sets that row's role to the requested role if it exists; `x-test-actor` has no effect with `realAuth: true`. `post(path, body, { format: "json" })` sends JSON with the token in `x-csrf-token`. `raw: true` omits token and Origin. `opts.db` must already be migrated (use `makeTempDbFile()`). `logLines` are redacted lines from the app logger. With neither `modules` nor `modulesDir`, every module under `src/modules` is discovered (whole-system tests only).

## What wave-2 builders must know

- Fixture modules `test/fixtures/modules/{alpha,beta}` (ids `alpha` order 50, `beta` order 10) belong to this plan's tests; do not rely on them.
- Panel registration is global per app: a duplicate panel id throws at start-up.
- Public paths match an exact method and path; `HEAD` matches a public `GET`.
- The CSP forbids inline script and inline `style=` attributes; use classes in `style.css` or add a stylesheet under your own static path via the shell (the shell serves only `src/web/static`; a module needing its own static file must ask for a seam, not edit `app.ts`).
- `/logout`, `/login`, `/`, `/me`, `/help`, `/people`, `/settings` are linked from the layout but implemented by later plans.
- TypeScript is 6.0.3 and `@types/node` is on the 22 line (see STACK.md); do not run `npm install`.
