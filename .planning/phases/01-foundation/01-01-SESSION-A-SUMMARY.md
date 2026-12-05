# Plan 01 Session A summary (Tasks 1 to 3)

Interim. Session B completes the full `01-01-SUMMARY.md` with a "Session B" section.

## What exists
Toolchain (`package.json`, lockfile, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `eslint.config.js`, `scripts/copy-assets.mjs`, `.gitignore`), `src/smoke.test.tsx`, configuration and logger, database connection, migration runner, `0001_core.sql`, `test/helpers/db.ts`. `npm run build` has not been run (no `src/web/static` yet; `copy-assets.mjs` exits non-zero until Task 5b adds `src/web/static/style.css` and the web shell, as designed).

## Pinned versions (exact, checked with `npm view` on 2026-12-05)
Runtime: hono 4.13.23, @hono/node-server 2.1.11, better-sqlite3 13.2.0, google-auth-library 11.3.4, discord.js 14.28.1, @anthropic-ai/sdk 1.17.0.
Dev: typescript 6.0.3, vitest 5.1.2, @types/node 22.20.7, @types/better-sqlite3 9.6.0, eslint 10.16.0, @eslint/js 10.0.1, typescript-eslint 8.74.0.
`engines.node` is `>=22`. Record the TypeScript choice in STACK.md (Task 6): TypeScript 7.0.2 is current but typescript-eslint 8.74.0 peer-requires `typescript <6.1.0`, so 6.0.3 (newest 6.x) is pinned. `@types/node` is on the 22 line to match the Node 22 runtime (latest is 26.x). @types/better-sqlite3 is kept (better-sqlite3 ships no types).

## Seams
```ts
// src/config/index.ts
export interface Config { baseUrl; port; dataDir; syncIntervalMinutes; workspaceDomain; firstAdminEmail;
  google: { clientId; clientSecret; serviceAccountKey: { client_email: string; private_key: string; [k: string]: unknown }; delegatedAdminEmail };
  discord: { botToken; clientId; clientSecret }; anthropic: { apiKey?: string; model?: string }; sessionSecret }
export type LoadConfigResult = { ok: true; config: Config } | { ok: false; missing: string[]; invalid: { name: string; reason: string }[] }
export function loadConfig(env?: Env /* default process.env */, readFile?: ReadFile /* default fs.readFileSync */): LoadConfigResult
export function secretValues(config: Config): string[]   // includes the service-account private_key and its JSON
export { SECRET_NAMES, readSecret }                      // re-exported from ./secrets.js
// src/config/secrets.ts
export const SECRET_NAMES: readonly [6 names]; export type Env = Record<string,string|undefined>; export type ReadFile = (path: string, encoding: "utf8") => string
export function readSecret(env: Env, name: string, readFile: ReadFile): { ok: true; value: string | undefined } | { ok: false; reason: string }
// src/log.ts
export type Level = "info"|"warn"|"error"; export interface Sink { write(level: Level, line: string): void }
export interface Logger { info(msg: string, fields?: Record<string, unknown>): void; warn(...); error(...) }
export function createLogger(opts: { redact: string[]; sink?: Sink; now?: () => Date }): Logger
export function captureSink(): Sink & { lines: string[] }
export const defaultSink: Sink
// src/db/connection.ts
export type Db = Database.Database   // better-sqlite3
export function openDatabase(path: string): Db
// src/db/migrate.ts
export function migrate(db: Db, dir?: string /* default defaultMigrationsDir() */): string[]   // names applied this call
export function defaultMigrationsDir(): string
// test/helpers/db.ts
export function makeTestDb(): Db
export function makeTempDbFile(): { path: string; db: Db; cleanup: () => void }
```
Differences from the interfaces block: `Config` / `Database` in `ModuleContext` should use `Config` from `src/config/index.js` and `Db` from `src/db/connection.js` (there is no exported type named `Database`). `Logger` is `src/log.ts`. `loadConfig` returns `baseUrl` as the URL origin (no trailing slash).

## Schema notes for later plans
Timestamp columns (`created_at`, `updated_at`, `at`, `checked_at`, `expires_at`, and so on) are NOT NULL with no SQL default: callers supply ISO text from the injected Clock. `activity_log.detail` defaults to `'{}'`. `people.inactive_reason` is free text (no CHECK). The unique index on active emails is `people_active_email`; the immutability trigger is `people_google_id_immutable` (it also rejects setting a non-NULL `google_id` back to NULL). `migrate` accepts file names `NNNN_[A-Za-z0-9_-]+.sql` and throws on any other `.sql` name.

## Commands that pass
`npm ci`, `npm run typecheck`, `npm run lint`, `npx vitest run src test` (4 files, 26 tests).

## Deviations
1. TypeScript pinned at 6.0.3, not 7.x (typescript-eslint peer range; see above).
2. @types/node pinned at the 22 line, not 26.
3. `tsconfig.json` `include` also lists `scripts` and `vitest.config.ts`, and sets `types: ["node"]`.
4. `scripts/copy-assets.mjs` imports `process` from `node:process` (eslint has no Node globals configured and no `globals` package is allowed).
5. Extra tests beyond the plan's titles: failing-migration rollback, real-directory migration, tool-name CHECK, `_FILE` precedence and unreadable-file cases, config defaults, logger shape.
6. Summary written to `01-01-SESSION-A-SUMMARY.md` (as instructed) rather than `01-01-SUMMARY.md`.
