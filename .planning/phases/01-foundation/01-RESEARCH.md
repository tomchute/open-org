# Phase 1: Foundation - Research

**Researched:** 2026-12-05
**Domain:** Self-hosted TypeScript/Node service: thin server-rendered web UI, SQLite, Google Workspace sign-in and directory, Discord bot, Anthropic API connection, single-container packaging
**Confidence:** MEDIUM (library versions checked against the npm registry; Google, Discord and Anthropic API behaviour is from prior knowledge because `developers.google.com` and `discord.com` were not reachable from the research session. Every such claim is marked "unverified".)

<user_constraints>
## User Constraints (from CONTEXT.md)

No CONTEXT.md exists for this phase. No user constraints from `/gsd-discuss-phase`; all decisions are at the researcher's and planner's discretion, bounded by the project documents below (treated as locked):

### Locked Decisions (from `.planning/PROJECT.md`)
- One Docker container, one data volume; SQLite for structure (KD-3); TypeScript on Node; AGPL-3.0 (KD-6).
- Thin web UI plus Discord plus Google Docs (KD-4). Prefer a Doc, a Calendar event or a Discord message to a new screen.
- Claude only, the organisation's own key (KD-5).
- Control Centre is the web home from Phase 1; status and settings are admin only (KD-13).
- One user registry keyed on the Google Workspace user, with a general linked-accounts list; Phase 1 stores WordPress and Trello links only (KD-14).
- Delivery Posture: simple and solid over complete; fewest moving parts; prefer deletion to configuration.
- The repo is public: no organisation data, domain, Discord server ID or key is ever committed.

### Claude's Discretion
- Web framework, SQLite driver and migration approach, scheduler, Discord library, test runner, Dockerfile shape.
- Session and CSRF mechanics.
- Schema detail for the registry.

### Deferred Ideas (OUT OF SCOPE)
- Anything in Phases 2 to 7 (brief, decisions, meetings, board, agent, ARCI).
- WordPress and Trello integrations (issues #62, #63): store links only.
- Second AI provider, second chat platform, multi-tenant hosting.
- The access model decision itself (issue #41) is an owner decision; this document sets out the options and a marked recommendation only.
</user_constraints>

<architectural_responsibility_map>
## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Sign-in (OIDC code flow, ID token verification, `hd` check) | API/Backend | Browser (redirects only) | Verification must be server-side; the browser is untrusted |
| Session store and role checks | API/Backend | Database/Storage | Session id in a cookie, state in SQLite, role re-read per request so leavers lose access at once |
| Control Centre pages, people page, settings forms | Frontend Server (SSR in same process) | none | Server-rendered HTML, no client JS, forms post back |
| Directory sync | API/Backend (scheduled job) | Database/Storage | Snapshot reconcile against `people` |
| User registry and linked accounts | Database/Storage | API/Backend | Uniqueness rules enforced by SQLite constraints, not only by code |
| Discord linking and test DM | API/Backend | Discord (external) | Bot token and OAuth client secret never leave the server |
| Claude key validation | API/Backend | Anthropic (external) | Key stays server-side; UI only sees "ok / invalid / missing" |
| Backup and restore | Database/Storage (operator CLI) | Host | Consistent copy through SQLite's backup API, not a raw file copy |
| TLS termination | Host reverse proxy (outside the container) | none | Keeps the container to one process; see Pitfall 8 |
| Health endpoint | API/Backend | none | Unauthenticated, reveals nothing but liveness and DB reachability |

Single-process application: web, bot and scheduler run in one Node process; the table above is about responsibilities, not deployable units.
</architectural_responsibility_map>

<research_summary>
## Summary

Phase 1 needs very little framework. The recommended shape is one Node process using Hono (with `@hono/node-server`) and its built-in JSX for escaped server-rendered HTML, `better-sqlite3` with plain numbered SQL migration files and a ~30-line runner, `google-auth-library` for ID-token verification and Google token minting (with plain `fetch` for the Directory REST call, avoiding the very large `googleapis` package), `discord.js` for the bot, the official `@anthropic-ai/sdk`, and Vitest for tests. TypeScript is compiled with `tsc` only; there is no bundler and no client-side JavaScript.

Three things are easy to get wrong and are worth planning explicitly: (1) enforcing the Workspace domain by checking the `hd` claim of a signature-verified ID token on the server (the `hd` request parameter is only a UI hint, and email-suffix checks are weaker); (2) backing up a live SQLite database with the SQLite backup API (or `VACUUM INTO`) rather than copying the file, because WAL mode keeps recent writes in a separate `-wal` file; (3) storing Discord snowflake IDs as text, not numbers, because they exceed JavaScript's safe integer range.

The Google access model (issue #41) is a genuine owner decision with real trade-offs between least privilege (per-person consent) and operational simplicity (one domain-wide delegation grant). Both options are set out factually in question 4 below, with a marked recommendation. Phase 1 can be built behind a `GoogleApi` interface so the decision affects only the directory-sync adapter, not sign-in.

**Primary recommendation:** Hono + better-sqlite3 + plain SQL migrations + google-auth-library + discord.js + @anthropic-ai/sdk + Vitest, all behind small interfaces ("ports") so every Phase 1 success criterion is provable with in-process fakes and no live credentials.
</research_summary>

<standard_stack>
## Standard Stack

Versions below are the `latest` dist-tag on the npm registry read on 2026-12-05 (checked). "Checked" means the registry; it does not mean the package was installed and exercised. Planner: pin exact versions in `package.json` with a lockfile and re-check at install time. Node reported by the research host: v22.23.5; which Node line is the current LTS at build time was not verified (`better-sqlite3` declares `node >=22`).

### Core
| Library | Version (checked) | Purpose | Why Standard |
|---------|---------|---------|--------------|
| hono | 4.13.23 | Router, middleware, JSX rendering, cookie helpers, secure-headers | Tiny, no runtime dependencies (unverified), TypeScript-first, fine under plain `tsc` |
| @hono/node-server | 2.1.11 | Runs Hono on Node's http server; static file serving | The official Node adapter |
| better-sqlite3 | 13.2.0 | Synchronous SQLite driver incl. `.backup()` | Mature, fast, simple synchronous API suits one-process app |
| google-auth-library | 11.3.4 | ID-token verification (`verifyIdToken`), OAuth2 refresh, JWT bearer / domain-wide delegation tokens | Google-maintained; avoids hand-rolling JWT/JWKS logic |
| discord.js | 14.28.1 | Discord REST, OAuth helpers, later gateway/slash commands | De facto standard; needed from Phase 3 anyway |
| @anthropic-ai/sdk | 1.17.0 | Anthropic API client | Official TypeScript SDK; typed error classes |
| typescript | 7.0.2 (registry `latest`) | Compiler (`tsc`) | See Open Question 6: confirm the toolchain works with 7.x or pin an earlier line |
| @types/node | 26.6.11 | Node typings | Match the Node line actually used (unverified that major 26 matches the chosen Node) |

### Supporting
| Library | Version (checked) | Purpose | When to Use |
|---------|---------|---------|-------------|
| vitest | 5.1.2 | Test runner, mocks, fake timers | All tests |
| zod | 4.6.7 | Validate env and form input | Optional; skip if hand-written parsing of ~12 env vars is clearer |
| node-cron | 4.6.0 | Cron expressions with time zones | NOT needed in Phase 1 (fixed interval only); revisit in Phase 2 for "local time on working days" |
| undici | 8.14.1 | HTTP client | Not needed; Node's built-in `fetch` is enough |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hono | Fastify | Fastify is excellent and heavier (plugin ecosystem, schema validation); more dependencies for the same thin UI. Choose it if the team already knows it |
| Hono | Next.js or similar | Needs a build pipeline, a React runtime and a server mode; contradicts "one process, tsc only". Reject |
| better-sqlite3 | `node:sqlite` (built in) | Zero native dependency and has `backup()`; but the Node docs still carry a Stability Index of 1.x (not 2/stable) for the module, checked on the v22 and v24 doc pages. Acceptable fallback; revisit when it reaches stable |
| plain SQL migrations | Drizzle, Kysely | Type-safe queries but add a dependency, a schema DSL or codegen, and an extra mental model. Kysely is the better of the two if typed queries are wanted later; not needed for ~6 tables |
| google-auth-library | googleapis (191.0.0) | `googleapis` bundles every Google API client and is very large; useful in Phase 2 for Calendar/Drive if hand-written `fetch` calls become tedious |
| google-auth-library | jose + hand-rolled JWT bearer grant | Fewer Google-specific dependencies but more security-sensitive code to own. Reject |
| discord.js | `@discordjs/rest` + `discord-api-types` | REST only; enough for Phase 1 (OAuth, DM, membership lookup) and lighter, but Phase 3 wants slash commands/gateway; `discord.js` already depends on `@discordjs/rest`, so the saving is small |
| Vitest | `node:test` | Zero dependency; weaker mocking and no fake-timer ergonomics comparable to Vitest. Valid if the planner wants zero dev dependencies |

**Installation (illustrative):**
```bash
npm install hono @hono/node-server better-sqlite3 google-auth-library discord.js @anthropic-ai/sdk
npm install -D typescript vitest @types/node @types/better-sqlite3
```
(`@types/better-sqlite3` is needed only if the package does not ship its own typings; not verified.)
</standard_stack>

<architecture_patterns>
## Architecture Patterns

### System Architecture Diagram

```
                         Browser (no client JS)
                                |
                     HTTPS via host reverse proxy (TLS, outside container)
                                |
 +------------------------------v------------------------------------------+
 |  ONE NODE PROCESS (container, user "node", /data volume)                |
 |                                                                         |
 |  Hono app                                                               |
 |   GET /healthz -----------------------------> SELECT 1 (no auth)       |
 |   GET /login -> redirect to Google (state, nonce, PKCE in short cookie) |
 |   GET /auth/google/callback                                             |
 |        code -> token endpoint -> ID token                               |
 |        verify signature/iss/aud/exp  (IdTokenVerifier port)             |
 |        check nonce, email_verified, hd === WORKSPACE_DOMAIN             |
 |        look up person by Google id; must be active                      |
 |        create session row, set __Host- cookie                           |
 |   middleware: session -> person -> role -> requireRole(...)             |
 |   GET /            Control Centre panels (links, help; admin: status)   |
 |   GET/POST /people, /settings, /me, /links  (CSRF-protected forms)      |
 |   GET /link/discord -> Discord OAuth2 (identify) -> callback            |
 |   POST /settings/discord/test-dm, /settings/claude/test                 |
 |                                                                         |
 |  Scheduler (setInterval + DB "last run" row, no overlap)                |
 |   directory sync job --------> GoogleApi port --> Directory REST        |
 |                                     |                                   |
 |  Discord client (discord.js) <-- DiscordPort --> test DM / link         |
 |  Claude check  <-- ClaudePort --> @anthropic-ai/sdk                     |
 |                                                                         |
 |  SQLite (WAL) at /data/openorg.db  <-- backup CLI -> /data/backups/     |
 +-------------------------------------------------------------------------+
        |                |                  |                |
   Google OIDC      Admin SDK          Discord API      Anthropic API
   (sign-in)        Directory API      (REST/gateway)   (HTTPS)
```

### Recommended Project Structure
```
src/
├── main.ts              # wiring: config -> db -> migrate -> ports -> app -> scheduler -> listen
├── config.ts            # env parsing, *_FILE secrets, fail fast with plain messages
├── db/
│   ├── connection.ts    # open, pragmas (WAL, foreign_keys, busy_timeout)
│   ├── migrate.ts       # numbered .sql runner using PRAGMA user_version
│   ├── backup.ts        # online backup + restore helpers (used by CLI)
│   └── migrations/      # 0001_init.sql, 0002_...sql (copied to dist by build script)
├── web/
│   ├── app.ts           # Hono app factory (takes ports, so tests can inject fakes)
│   ├── middleware/      # session, csrf, requireRole, secureHeaders
│   ├── routes/          # auth, controlCentre, people, settings, links, help, health
│   └── views/           # JSX components: layout, panels
├── ports/               # interfaces only: GoogleApi, IdTokenVerifier, DiscordPort, ClaudePort, Clock
├── adapters/            # real implementations of the ports
├── services/            # people, linkedAccounts, sessions, settings, directorySync, secrets
├── cli.ts               # `backup`, `restore`, `check-config`
└── static/style.css     # only static asset
test/
├── fakes/               # fake IdP/JWKS, in-memory Google directory, fake Discord, fake Anthropic
└── *.test.ts
Dockerfile
README.md
```
The Control Centre panel contract (CC-01: "built from panels so each later phase can add one") should be a small registry: `panels.register({ id, requiredRole, render(ctx) })`. Keep it a plain array; no plugin system.

### Pattern 1: Ports and fakes at the boundary
**What:** Every external service sits behind a small interface; `createApp(deps)` takes them. Production passes real adapters; tests pass fakes.
**When to use:** Always in this project; it is what makes success criteria provable without credentials (question 10).

### Pattern 2: Numbered SQL migrations with `user_version`
**What:** Files `0001_init.sql`, `0002_*.sql`; the runner reads `PRAGMA user_version`, applies each higher file inside a transaction, then sets `user_version`. Forward-only; a failed migration aborts start-up with a plain message.
**Example (illustrative, not run):**
```typescript
// Source: SQLite PRAGMA user_version (sqlite.org, unverified in this session); better-sqlite3 API
import Database from "better-sqlite3";
import { readdirSync, readFileSync } from "node:fs";

export function migrate(db: Database.Database, dir: string): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  const files = readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort();
  for (const f of files) {
    const n = parseInt(f.slice(0, 4), 10);
    if (n <= current) continue;
    db.transaction(() => {
      db.exec(readFileSync(`${dir}/${f}`, "utf8"));
      db.pragma(`user_version = ${n}`);
    })();
  }
}
```

### Pattern 3: Online backup
**What:** Use SQLite's backup API (`db.backup(dest)` in better-sqlite3, returns a Promise) or `VACUUM INTO 'file'` (SQLite 3.27+) to write a consistent copy while the app is running. Never `cp` the `.db` file of a live WAL database on its own.
**Example (illustrative):**
```typescript
// Source: better-sqlite3 docs (db.backup) - unverified in this session
await db.backup(`/data/backups/openorg-${stamp}.db`);
```
**Restore:** stop the container; move the current `openorg.db`, `openorg.db-wal` and `openorg.db-shm` aside; copy the backup to `openorg.db`; make sure no stale `-wal`/`-shm` remain; start the container (migrations run forward if the backup is older). Provide `cli.ts restore <file>` that refuses to run while the DB is locked/in use, and have it run `PRAGMA integrity_check` on the backup first.
**Volume-level backups** (snapshotting the host volume) are safe only if the container is stopped, or the snapshot is atomic and includes `-wal`. Recommend the README documents the CLI backup as the supported route and treats a stopped-container copy as the alternative.

### Pattern 4: Verify the ID token, then enforce the domain yourself
**What:** Let `google-auth-library`'s `OAuth2Client.verifyIdToken({ idToken, audience: clientId })` check signature, issuer, audience and expiry (unverified that it covers all four; read its source/docs when implementing). Then in Open Org's own code: compare `nonce` to the one stored for this login attempt; require `email_verified === true`; require `payload.hd === config.workspaceDomain` (case-insensitive compare); then look up the person by `sub`.
**Illustrative:**
```typescript
const claims = await verifier.verify(idToken);           // port; throws on bad signature/aud/exp
if (claims.nonce !== expectedNonce) return refuse("nonce");
if (claims.email_verified !== true) return refuse("unverified email");
if (!claims.hd || claims.hd.toLowerCase() !== cfg.workspaceDomain.toLowerCase()) return refuse("domain");
```
Keep the `hd` and `nonce` checks in our code (not inside the adapter) so the fake verifier in tests still exercises them.

### Pattern 5: Sessions in SQLite
**What:** `sessions(id_hash, person_id, created_at, last_seen_at, expires_at, csrf_token)`. Cookie holds a random 256-bit id (base64url); the table stores only its SHA-256. On every request the middleware loads the session, then the person, and rejects if `people.status != 'active'`. Role is read from `people` on each request, never cached in the cookie.

### Anti-Patterns to Avoid
- **Trusting the `hd` request parameter or the email suffix** as the domain control (see question 3).
- **Storing role or "active" in the cookie or a signed token:** a leaver would keep access until expiry.
- **Copying the live `.db` file** (question 2).
- **A second process or container** for the bot or scheduler: breaks the posture and SQLite single-writer simplicity.
- **Client-side JavaScript or a SPA** for status panels: use plain pages and form posts.
- **Numeric columns for Discord IDs.**
</architecture_patterns>

<dont_hand_roll>
## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| ID token signature, JWKS fetching and caching, `iss`/`aud`/`exp` checks | A JWT verifier | `google-auth-library` `verifyIdToken` | Key rotation, caching, algorithm confusion are easy to get wrong |
| Google access tokens from a service account (JWT bearer grant) or refresh tokens | Manual RS256 signing and token endpoint calls | `google-auth-library` `JWT` / `OAuth2Client` | Token expiry and retry handled |
| HTML escaping | String concatenation of HTML | `hono/jsx` (escapes by default) | XSS |
| Cookie signing/parsing | Manual header parsing | `hono/cookie` | Edge cases in attributes and prefixes |
| Secret encryption at rest (if used) | Custom cipher construction | `node:crypto` AES-256-GCM with a random 12-byte IV per value, key from env; no custom modes | Only the standard AEAD, nothing home-made |
| CSRF protection | Ad hoc checks | Hono's CSRF middleware (Origin/`Sec-Fetch-Site` check; unverified in detail) plus a per-session form token | Missing a route is the usual failure; apply globally to non-GET |
| Security headers | Hand-written header list | `hono/secure-headers` with an explicit CSP | Consistent defaults |
| Consistent SQLite copy | `cp` | `db.backup()` / `VACUUM INTO` | WAL |
| Paging Directory results | Unbounded loops | A loop over `nextPageToken` with a hard page cap | Runaway on API misbehaviour |
| Anthropic retries and error typing | Own HTTP client | `@anthropic-ai/sdk` (built-in retries, typed errors) | Maintained |

**Key insight:** this phase is mostly glue around three external APIs. The risk is not missing features but mis-trusting an input (a token claim, a header, a file copy). Use library verification and keep our own code to the policy decisions: which domain, which role, which person.
</dont_hand_roll>

<common_pitfalls>
## Common Pitfalls

### Pitfall 1: Snowflakes lose precision
**What goes wrong:** A Discord user ID stored or parsed as a JavaScript number or SQLite INTEGER-through-JS changes its last digits; the wrong person is messaged or the lookup never matches.
**Why it happens:** Snowflakes are up to 64-bit; JS numbers are exact only to 2^53.
**How to avoid:** Store every external ID as TEXT in SQLite and keep it a string end to end. Same for Google ids (21-digit strings).
**Warning signs:** IDs ending in zeros after a JSON round trip; a unit test with a 19-digit ID failing.

### Pitfall 2: `hd` hint mistaken for enforcement
**What goes wrong:** Adding `hd=example.org` to the authorize URL and thinking outsiders are blocked; anyone can remove the parameter.
**How to avoid:** Verify the `hd` claim in the ID token on the server (Pattern 4). Also note that `hd` is absent for consumer accounts (so a missing `hd` must refuse), and that `hd` carries the organisation's primary domain, so a user with an alias or secondary-domain email still has the primary `hd` (unverified; test with a real Workspace before release). Configure the primary domain, not an email suffix.
**Warning signs:** The only domain check in code is `email.endsWith(...)`.

### Pitfall 3: Leaver keeps a live session
**What goes wrong:** A suspended or removed user stays signed in for the cookie's lifetime.
**How to avoid:** Per-request `people.status` check; on sync, delete the sessions of anyone marked inactive. The Discord sender also checks `status` before every DM (FOUND-03: "stop receiving messages").

### Pitfall 4: Partial directory listing treated as "everyone left"
**What goes wrong:** An error on page 3 yields half the users; the rest are marked as leavers.
**How to avoid:** Only reconcile after all pages are fetched successfully; add a sanity guard (refuse to deactivate more than a configured fraction, or all, in one run, and report on the settings page).

### Pitfall 5: Copying a live WAL database
**What goes wrong:** Restored database is missing recent writes or is corrupt.
**How to avoid:** Pattern 3. Test the restore in CI (question 10).

### Pitfall 6: Sign-in works for nobody on first run
**What goes wrong:** Sign-in requires the person to be in `people`, but `people` is empty until the first directory sync, which needs an admin session.
**How to avoid:** Bootstrap admin by environment variable (email of the first admin). At the first sign-in, if `people` is empty and the verified `hd` matches and the email equals the bootstrap email, create that person as Admin (and then run a sync). Everyone else must exist in the directory snapshot.

### Pitfall 7: Directory ID versus ID-token `sub`
**What goes wrong:** If the OpenID `sub` and the Directory API `id` differ, the people record never matches the signed-in user.
**How to avoid:** Believed to be the same numeric Google account id (unverified). First real-install task: confirm with one real sign-in, and match on `google_id` first with a one-off fallback to primary email that then records the id. Open Question 1.

### Pitfall 8: "Fresh server reaches a sign-in page" without HTTPS
**What goes wrong:** Google refuses non-HTTPS, non-localhost redirect URIs (unverified for current policy), and `Secure` cookies are not sent over HTTP.
**How to avoid:** The README must say a public HTTPS URL is a prerequisite and give one worked option (host-level Caddy or a tunnel) while keeping the Open Org container to one process. Trust `X-Forwarded-*` only when `TRUST_PROXY=true`.

### Pitfall 9: Discord DMs fail for reasons the admin cannot see
**What goes wrong:** The test DM fails and the admin gets a generic error.
**How to avoid:** Map Discord error code 50007 ("Cannot send messages to this user", unverified) to a plain message: the person must share a server with the bot and allow direct messages from server members. Record the last result on the link so the settings page can show it.

### Pitfall 10: SQLite on a network filesystem or two instances
**What goes wrong:** Locking is unreliable on NFS/SMB; two containers corrupt or contend.
**How to avoid:** README says local volume only, exactly one instance. A lock row or `PRAGMA locking_mode` is unnecessary; document it.

### Pitfall 11: Admin-entered links with unsafe schemes
**What goes wrong:** A Control Centre link `javascript:...` or a `data:` URL.
**How to avoid:** Accept only `https:` URLs (CC-02), render with `rel="noopener noreferrer"`.
</common_pitfalls>

<code_examples>
## Code Examples

Examples are sketches written for planning. None was executed in this session; sources note what to confirm.

### 1. Registry schema sketch (SQL)
```sql
-- 0001_init.sql (sketch)
PRAGMA foreign_keys = ON;

CREATE TABLE people (
  google_id      TEXT PRIMARY KEY,                    -- Google user id (string)
  email          TEXT NOT NULL UNIQUE COLLATE NOCASE, -- primary email, may change; refreshed by sync
  display_name   TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'team' CHECK (role IN ('admin','board','team')),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  inactive_reason TEXT CHECK (inactive_reason IN ('suspended','archived','deleted')),
  org_unit       TEXT,
  first_seen_at  TEXT NOT NULL,
  last_synced_at TEXT NOT NULL,
  deactivated_at TEXT
);

CREATE TABLE linked_accounts (
  id           INTEGER PRIMARY KEY,
  person_id    TEXT NOT NULL REFERENCES people(google_id) ON DELETE CASCADE,
  tool         TEXT NOT NULL CHECK (tool GLOB '[a-z]*' AND length(tool) <= 32), -- 'discord','wordpress','trello', later others without a schema change
  instance     TEXT NOT NULL DEFAULT '',   -- e.g. WordPress site host; '' where the tool has one global id space
  username     TEXT NOT NULL,
  external_id  TEXT NOT NULL,              -- ALWAYS text
  verified     INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1)),
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  source       TEXT NOT NULL CHECK (source IN ('self','admin')),
  last_error   TEXT,                       -- e.g. last DM failure, plain text
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  UNIQUE (tool, instance, external_id)     -- lookup by any external id returns at most one row
);
-- one live account per person per tool instance (decision for the planner: see Open Question 5)
CREATE UNIQUE INDEX linked_one_active ON linked_accounts (person_id, tool, instance) WHERE active = 1;

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(google_id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE control_links (id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('drive','calendar','discord','other')),
  title TEXT NOT NULL, url TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, created_by TEXT REFERENCES people(google_id));
CREATE TABLE job_runs (job TEXT PRIMARY KEY, last_started_at TEXT, last_finished_at TEXT, last_status TEXT, last_message TEXT);
```
Lookup by any external ID: `SELECT p.* FROM linked_accounts l JOIN people p ON p.google_id = l.person_id WHERE l.tool=? AND l.instance=? AND l.external_id=?` returns zero or one row because of the UNIQUE constraint. Authorisation "a person can see their own record but not others' linked accounts" belongs in the service layer (always filter by `session.person_id` unless role is admin), with a test for it.

What each tool exposes:
| Tool | Identifier to store | Notes |
|------|--------------------|-------|
| Discord | user id (snowflake, decimal string of up to about 20 digits), plus username | Stable; usernames can change, so key on the id. Discord OAuth2 `identify` returns both |
| WordPress | numeric user ID (`id` in the REST users endpoint) plus `username`/`slug` | Unique only within one site (multisite: per blog/network), hence the `instance` column. The admin enters it (no integration in Phase 1) |
| Trello | member `id` (24-character hexadecimal object id) plus `username` | The `username` can change; the id is stable. Admin-entered in Phase 1 |
Facts about the three IDs are from prior knowledge (unverified in this session).

### 2. Directory sync reconcile (sketch)
```typescript
const snapshot = await google.listAllUsers();   // throws if any page fails -> nothing is changed
db.transaction(() => {
  const seen = new Set<string>();
  for (const u of snapshot) {
    seen.add(u.id);
    const active = !u.suspended && !u.archived;
    upsertPerson(u.id, u.primaryEmail, u.name.fullName, active ? "active" : "inactive", u.suspended ? "suspended" : u.archived ? "archived" : null);
  }
  for (const p of allActivePeople()) if (!seen.has(p.google_id)) deactivate(p.google_id, "deleted");
  // deactivate => status inactive, delete sessions, set that person's linked_accounts.active = 0 (links kept)
})();
```

### 3. Anthropic key validation (sketch)
```typescript
// Source: @anthropic-ai/sdk README (unverified in this session)
import Anthropic from "@anthropic-ai/sdk";
export async function checkClaudeKey(apiKey: string | undefined, model: string) {
  if (!apiKey) return { ok: false, reason: "No API key is configured." };
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000 });
  try {
    await client.messages.create({ model, max_tokens: 1, messages: [{ role: "user", content: "ping" }] });
    return { ok: true };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, reason: "Anthropic rejected the key (401)." };
    if (e instanceof Anthropic.PermissionDeniedError) return { ok: false, reason: "The key is not allowed to use this model (403)." };
    if (e instanceof Anthropic.NotFoundError) return { ok: false, reason: "The configured model name was not found." };
    if (e instanceof Anthropic.RateLimitError) return { ok: true, note: "Key accepted; rate limited just now." };
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, reason: "Could not reach Anthropic from this server." };
    return { ok: false, reason: "Unexpected error from Anthropic." };
  }
}
```
The model ID is a configuration value (`CLAUDE_MODEL`), not hard-coded; the chosen value is to be pinned in `STACK.md` (it currently says "Model IDs are pinned here once chosen"). No model ID is stated in this document.
A cheaper pre-check is the SDK's model-listing call (no generation, no token cost; unverified that the SDK exposes it in this version), which proves the key but not model access. Recommend: use the one-token message as "the test call" for the success criterion and note it costs a negligible amount.

### 4. Discord test DM (sketch)
```typescript
// Source: Discord API docs "Create DM" + "Create Message" (unverified in this session); discord.js wraps the same calls
const user = await client.users.fetch(discordId);   // fetch by id, string
try { await user.send("Open Org test message. If you can read this, the bot can reach you."); return { ok: true }; }
catch (e: any) { return { ok: false, code: e?.code, reason: e?.code === 50007 ? "..." : "..." }; }
```

### 5. Secret encryption (only needed for refresh tokens under access option (a))
```typescript
// Source: Node crypto docs, AES-256-GCM (standard pattern; unverified in this session)
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
export const seal = (key: Buffer, plain: string) => { const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv); const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64"); };
```
</code_examples>

<sota_updates>
## State of the Art (2024-2026)

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Express + EJS/Pug | Hono or Fastify; JSX or tagged-template HTML | 2023 on | Typed, small, escaping by default |
| Raw `cp` of SQLite files | SQLite backup API / `VACUUM INTO` / Litestream-style replication | long-standing | Safe online copies; Litestream is a second process, so not used here |
| Third-party SQLite binding only | `node:sqlite` built in (Stability Index 1.x on v22 and v24 docs) | introduced in Node 22 line | A future zero-native-dependency option; not yet stable |
| Node needs a TS build step | Newer Node can strip types at run time (unverified which versions enable it by default) | 2025 | Useful for dev scripts; still compile with `tsc` for the production image |
| `googleapis` for everything | `google-auth-library` + direct REST | ongoing | Smaller install |
| Google "Testing" apps with 7-day refresh tokens | Internal-type apps in a Workspace avoid the 7-day expiry that applies to External apps in Testing status | unverified | Relevant to option (a) |

**New tools/patterns to consider:** `node:sqlite` once stable; Docker secrets / `*_FILE` env convention for secret values; the SDK's `baseURL` / `fetch` options for pointing tests at a local fake.

**Deprecated/outdated:** Discord prefix commands on message content (privileged intent); `request` and `node-fetch` (use built-in `fetch`).
</sota_updates>

## Answers to the Research Questions

Each answer gives a recommendation, the main alternative, and why. Items are marked "unverified" where they could not be confirmed against current official documentation in this session.

### Q1. Web layer
**Recommendation:** Hono + `@hono/node-server`, server-rendered with `hono/jsx` (TypeScript `jsx: "react-jsx"`, `jsxImportSource: "hono/jsx"`, compiled by `tsc` alone), one small CSS file, no client JS. Forms use standard POST then redirect (Post/Redirect/Get). `@hono/node-server` is also where graceful shutdown hooks attach.
**Main alternative:** Fastify with `@fastify/view` or tagged templates. Equivalent capability, more packages (cookie, session, static, formbody each a plugin).
**Why:** Fewest dependencies; one `tsc` step; escaping by default; the same `createApp(deps)` factory is trivially testable with `app.request()` and no network (Hono feature; unverified in this session).
**Rejected:** Next.js and similar (build system, React runtime, server modes) contradict the delivery posture.
**Scheduler:** For Phase 1 a single `setInterval` job runner is enough (directory sync hourly plus on demand). Persist `last_run` in `job_runs`, prevent overlap with an in-memory flag, and stagger the first run after boot. Defer a cron library to Phase 2, which needs "local time on working days" (time-zone aware scheduling).

### Q2. SQLite access, migrations, backup and restore
**Recommendation:** `better-sqlite3` with prepared statements in small service modules; plain numbered `.sql` migration files and the runner in Pattern 2. Pragmas at open: `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `synchronous=NORMAL` (the usual WAL pairing; unverified here). Timestamps as ISO-8601 UTC text.
**Main alternative:** `node:sqlite` (no native module, has `backup()`). Rejected for now because of its Stability Index 1.x (checked in Node v22 and v24 docs) and because a stable synchronous API with the same shape exists. Design the data layer so the swap is local (one `connection.ts`).
**Why not Drizzle/Kysely:** about six tables in Phase 1 and a growth to perhaps twenty by Phase 7; typed query builders pay off later, not now, and add a dependency. Kysely can be introduced later without touching migrations.
**Native module note:** `better-sqlite3` ships prebuilt binaries for common platforms (unverified for the chosen base image). On a glibc image (Debian slim) this should need no compiler; on Alpine/musl prebuilds may be missing. Prefer a Debian slim base; confirm during the Dockerfile task, and keep a build-tools fallback stage if `npm ci` has to compile.
**Backup and restore (FOUND-01, success criterion 6):**
1. Supported backup is `open-org backup` (CLI inside the container: `docker exec ... node dist/cli.js backup`), which runs the backup API into `/data/backups/openorg-<timestamp>.db`, then runs `PRAGMA integrity_check` on the copy and prunes old copies by a documented count. The same job can run from the scheduler daily (optional; owner decision, not a Phase 1 requirement).
2. The data volume therefore always contains consistent, self-contained backup files. The operator copies `/data/backups/` off the host.
3. Restore: stop the container, run `open-org restore <file>` (or follow the documented manual steps: set aside `openorg.db*`, copy the backup in, remove `-wal` and `-shm`), start the container; migrations bring an older backup forward.
4. "Backing up and restoring the data volume" (criterion wording) also works as a cold copy of the whole volume with the container stopped. Document both; test the CLI route automatically and the cold copy once manually or via a container test.
5. Secrets: under the recommended secrets approach (Q8) backups contain no API keys, so they are safe to store with ordinary care; if option (a) is chosen the backup contains encrypted refresh tokens and is useless without the master key (document: keep the key separate from the backup).

### Q3. Google sign-in limited to one Workspace domain
**Recommendation:** Authorization-code flow with PKCE (S256), `state` and `nonce` held in a short-lived, HttpOnly, `__Host-`-prefixed cookie for the login attempt; scopes `openid email profile` only; include `hd=<domain>` in the authorize request purely so Google's account chooser pre-filters (hint only); after the code exchange, verify the ID token signature, issuer, audience and expiry (via `google-auth-library`), then enforce in our own code: `nonce` matches, `email_verified` is true, and the `hd` claim equals the configured domain. A token with no `hd` (consumer account) is refused.
**Identity key:** use `sub` (stable) as the Google id; never key on the email (emails change on rename). Ignore any `hd`/email claim from userinfo; use only the verified ID token.
**Why not email suffix:** it does not prove the account is managed by the Workspace (an external account can carry any verified address only if Google verified it, but the `hd` claim is Google's explicit statement of Workspace membership). Use `hd`, and optionally also require the email to end with the domain as defence in depth (note aliases, Pitfall 2).
**Also require** the person to exist in `people` with `status = 'active'` (except bootstrap admin, Pitfall 6), so a Workspace domain member who is not in the directory snapshot yet is refused with a plain message.
**Internal-type OAuth app** (consent screen user type "Internal") restricts sign-in to accounts in the owning Workspace organisation at Google's side as well; our server-side check remains the control of record. Internal apps do not go through Google verification (documented behaviour; unverified in this session).
**Sessions:** server-side rows (Pattern 5); cookie name `__Host-oo_session` (Secure, HttpOnly, SameSite=Lax, Path=/, no Domain); idle timeout 8 hours and absolute timeout 7 days as a starting suggestion (owner may change; ASVS L1 asks only for sensible expiry and logout); new session id issued at login (prevents fixation); logout deletes the row; deactivation deletes all of a person's rows. No Open Org passwords, per FOUND-02.

### Q4. Google access model (owner decision, issue #41)
This section sets out both options factually. No decision is made here. Scope names and classifications below are from prior knowledge and **unverified** in this session; the planner must confirm each against the current Google documentation (the OAuth scope list and the Admin console help) before the owner decides.

**What is needed regardless of option:** an OAuth 2.0 web-application client in a Google Cloud project owned by the organisation, for sign-in (scopes `openid`, `email`, `profile`; these are non-sensitive). So option (b) does not remove the OAuth client.

**Scopes by phase (read-only wherever possible):**
| Phase | Need | Scope (unverified) | Classification (unverified) |
|-------|------|--------------------|-----------------------------|
| 1 | Sign-in | `openid email profile` | Non-sensitive |
| 1 | List directory users (FOUND-03) | `https://www.googleapis.com/auth/admin.directory.user.readonly` | Believed sensitive-or-restricted; admin privilege required for the caller |
| 2 | Read calendar events | `https://www.googleapis.com/auth/calendar.readonly` (or `calendar.events.readonly`) | Sensitive |
| 2 | Read Doc comments and Drive file metadata | `https://www.googleapis.com/auth/drive.readonly` (comments need a Drive scope that covers the file; `drive.metadata.readonly` alone is believed not to cover comments) | Restricted |
| 2 | Docs content, if needed | `documents.readonly` | Sensitive |
Verification: for an Internal-type app, Google's verification and the security assessment for restricted scopes are documented as not required, because the app is used only inside the owning organisation (unverified). That makes both options workable without verification.

**Option (a): per-person OAuth consent with offline refresh tokens, plus an admin grant for the Directory API**
- *Google Cloud steps (admin):* create a project; configure the OAuth consent screen as Internal; add the scopes; create a Web application OAuth client with the redirect URI `https://<host>/auth/google/callback`; enable the Admin SDK API, Calendar API, Drive API, Docs API (Phase 2 ones can be enabled then).
- *Admin console steps:* none strictly needed for sign-in; optional: mark the app as trusted under API controls so users are not blocked by a "restrict third-party access" policy (unverified; depends on the organisation's settings). The Directory read happens with an admin's own consent: an admin signs in and grants `admin.directory.user.readonly`; Open Org stores that admin's refresh token and uses it for the scheduled sync. If that admin leaves or their token is revoked, sync stops until another admin re-consents.
- *Tokens:* request `access_type=offline` and `prompt=consent`; store each person's refresh token, encrypted at rest (Q8); access tokens are short-lived and held in memory. Tokens must be handled for revocation (`invalid_grant`) and for each scope increase (Phase 2 will require every person to consent again to the new scopes; the app should ask incrementally).
- *Person who has never signed in:* no token, so the system can read nothing of theirs; they appear in the directory (names, emails) but Phase 2's brief has no Calendar or Drive data for them until they sign in and consent. Open Org can still DM them only after they link Discord (which needs sign-in anyway).
- *Blast radius:* each token reads only that person's data; a database leak exposes encrypted per-person tokens (useless without the master key). Matches the PREP-01 principle "reads only what the requesting person can already see" natively.
- *Cost:* more code (token store, refresh, re-consent flows, revocation handling) and a fragile directory path tied to one admin's token.

**Option (b): service account with domain-wide delegation, authorised once by the super admin**
- *Google Cloud steps:* create a project, create a service account, create a key for it (JSON) or use another keyless mechanism available at the host (a self-hosted container outside Google Cloud realistically needs the JSON key; some organisations block key creation by organisation policy, unverified); enable the same APIs.
- *Admin console steps (super admin):* Security > Access and data control > API controls > Manage domain-wide delegation > add the service account's numeric client ID and the exact comma-separated scopes (directory read now; Calendar and Drive read added in Phase 2, which needs the super admin to edit the grant). Navigation names are unverified.
- *Tokens:* no per-person tokens. The app signs a JWT as the service account with `sub` set to the user it impersonates and exchanges it for a short-lived access token. For the directory, it impersonates one admin user (Directory API calls need an admin identity even under delegation, unverified). The single JSON key is the secret; it lives in the secrets mechanism of Q8.
- *Person who has never signed in:* works immediately: their Calendar and Drive can be read by impersonating them, so Phase 2's brief can cover everyone from day one without per-person consent.
- *Blast radius:* the key can read, within the delegated scopes, any user's Calendar and Drive. A leaked key is serious; mitigations are read-only scopes, a short list of scopes, key stored outside the database and outside backups, and our own policy layer ("impersonate only the person the brief or request concerns"). PREP-01's "only what the requesting person can see" becomes an application-enforced rule rather than a Google-enforced one; it must be tested.
- *Cost:* less code; one admin action per scope change; the super admin must be willing to grant organisation-wide read access.

**Comparison for the owner:**
| | (a) per-person consent | (b) domain-wide delegation |
|---|---|---|
| Admin effort | Cloud project + consent screen; each person consents (and again when scopes grow) | Cloud project + service account + one super-admin grant, edited when scopes grow |
| Reads data of people who never signed in | No | Yes |
| Secret(s) to protect | Many encrypted refresh tokens + master key | One service-account key |
| Worst-case leak | Needs both DB and master key | Key alone reads delegated scopes for all users |
| Directory sync dependency | One admin's token | One service account (impersonating an admin) |
| Fit for "brief for everyone from day one" | Weaker (people must consent first) | Stronger |

**Recommendation (for the owner to confirm, not a decision):** option (b) for a 5 to 50 person organisation, with read-only scopes, the key supplied as a Docker secret/file (never in SQLite or backups), and impersonation limited in code to the person concerned. Reasons: it fits the "one admin action, brief reaches everyone" posture and removes the token-store and re-consent machinery. Choose (a) if the organisation will not accept a key that can read everyone's Drive and Calendar, accepting extra code and a consent step per person. Phase 1 is unaffected for sign-in; only the directory adapter differs, so build it behind `GoogleApi.listAllUsers()` and decide before that task.

### Q5. Directory sync (FOUND-03)
**Call (unverified details):** `GET https://admin.googleapis.com/admin/directory/v1/users?customer=my_customer&maxResults=500&orderBy=email&projection=basic&fields=users(id,primaryEmail,name/fullName,suspended,archived,isAdmin,isDelegatedAdmin,orgUnitPath),nextPageToken&pageToken=...` with `Authorization: Bearer <token>`. `maxResults` upper bound believed to be 500. Use `projection=basic` to avoid custom schema data. `fields` trims the response.
**Fields needed:** `id` (immutable Google user id, store as `google_id`), `primaryEmail`, `name.fullName` (or `givenName`/`familyName`), `suspended`, `archived`. Optional: `isAdmin` (a hint for bootstrap, not the role source; see Open Question 3) and `orgUnitPath` (kept for later, cheap).
**Leavers:** a suspended user stays in the list with `suspended: true`; an archived user (archived-user licence) shows `archived: true`; a deleted user disappears from the default list (deleted users are retrievable only with `showDeleted=true` for a limited window, believed 20 days). Therefore reconcile by snapshot: anyone in `people` and not in the snapshot is treated as a leaver (`inactive_reason='deleted'`). Do not hard-delete rows; keep links inactive (FOUND-07).
**Also:** exclude service/shared accounts? The directory has no clean flag; the admin may want to exclude entries by org unit or by a settings-page exclusion list. Flagged as an ambiguity (Open Question 4).
**Paging:** loop on `nextPageToken`; hard cap on pages (for example 100) and an overall timeout; any failure aborts the run before any write (Pitfall 4).
**Cadence:** on boot (after a short delay), hourly thereafter, plus an admin "Sync now" button (POST, CSRF-protected, rate-limited to one concurrent run). Hourly is ample for a 5 to 50 person organisation and far below API quotas (unverified). A leaver is also caught at request time through the status check when the next sync marks them inactive; if faster revocation is wanted, the admin can sync on demand.
**Roles:** Open Org stores role in `people.role` (default `team`); the bootstrap admin is `admin`; admins promote others (including `board`). Directory data never silently changes a role. Guard: the last remaining active admin cannot be demoted or deactivated by an admin action.

### Q6. Discord (FOUND-04)
**Bot setup (unverified details):** create an application in the Discord Developer Portal; add a Bot; copy the token (secret `DISCORD_BOT_TOKEN`); generate an invite URL with scope `bot` (plus `applications.commands` in Phase 3) and minimal permissions. For Phase 1 (sending DMs, one OAuth link) the bot needs no channel permissions at all beyond being in the server to share a guild with members.
**Intents:** the `Guilds` intent only. Do not request privileged intents (`Server Members`, `Message Content`, `Presence`). Receiving DMs from users would additionally need `DirectMessages`, a non-privileged intent, which is not needed until later phases; message content in DMs to the bot is available without the privileged Message Content intent (believed; unverified).
**Sending a DM:** open or reuse the DM channel (`POST /users/@me/channels` with `recipient_id`) then post a message (discord.js `user.send`). Constraints (unverified, from prior knowledge): the bot generally needs to share a server with the user; the user's privacy setting "Allow direct messages from server members" (per server) can block it; a user who blocked the bot, or has DMs closed, produces HTTP 403 with code 50007; opening many new DM channels in a short time can trigger Discord's anti-abuse systems, so only DM people who have linked their account (consent shown) and avoid bulk "hello" blasts. Failure looks like a thrown `DiscordAPIError` with `code` 50007 and status 403; record it on the link (`last_error`) and tell the admin in plain words.
**Account-linking options:**
1. *Discord OAuth2 `identify` from the signed-in web session.* The person (already authenticated via Google) clicks "Link Discord", authorises with scope `identify`, Open Org receives the Discord user id and username and stores them with `verified=1`. Both ends are proven in one authenticated session; no secret to type. Needs the Discord application's client id/secret and one more redirect URI, and the same `state` handling as Google sign-in. `identify` is believed to return the id and username without email.
2. *One-time code typed to the bot.* The web UI shows a short-lived code; the person sends it to the bot (DM or slash command) from Discord; the bot matches the code to the web session. Needs the bot to receive and parse messages or interactions (DirectMessages intent, or slash commands registered), more moving parts at Phase 1, and codes need expiry, single use, and brute-force limits.
**Recommendation:** option 1 (OAuth2 `identify`). Fewer moving parts, fewer failure modes (no message-parsing, no code lifecycle), and the flow code already exists for Google. Then confirm the person is in the organisation's server by asking the bot for that guild member (bot REST lookup by id; believed not to need the privileged members intent for a single lookup, unverified), and show a "Send test message" button for the person and the admin. Keep option 2 as a documented fallback if someone cannot use OAuth.
**Library:** `discord.js` 14.28.1 (checked). It exposes REST, user fetch and `send`, and also the gateway/slash-command layer Phase 3 will need. Connect with `intents: [GatewayIntentBits.Guilds]` only. A REST-only approach (`@discordjs/rest`) would be lighter for Phase 1 but would be replaced soon.
**Status (CC-01):** "Discord: connected" = gateway ready and bot in the configured guild; show a plain reason otherwise.

### Q7. User registry (FOUND-07)
Schema is in Code Examples 1. Key points:
- Primary key `people.google_id` (text). Email is unique but mutable; the sync updates it.
- `linked_accounts` is general: `tool`, `instance`, `username`, `external_id`, `verified`, `active`, `source`. A new tool needs only a new `tool` value and UI label (the UI drives a small list of known tools, no schema change).
- Uniqueness: `UNIQUE (tool, instance, external_id)` guarantees lookup by any external id returns one person. `instance` handles the case that WordPress user IDs are per-site; for Discord and Trello it is the empty string.
- One live link per person per tool instance via the partial unique index (planner confirms in Open Question 5).
- `verified=1` only when proven by the person (Discord OAuth). Admin-entered links are `verified=0`, `source='admin'`.
- A leaver: `people.status='inactive'` and that person's links set `active=0`, rows kept.
- Authorisation: admins manage all; a person reads only their own record and own links; the people page for non-admins is an open question (OQ 7).
- Validation on input: Discord id must match `^\d{15,25}$`; Trello id `^[0-9a-f]{24}$`; WordPress id `^\d+$` plus a site host; reject anything else with a plain message (formats from prior knowledge, unverified; keep the Trello and Discord patterns lenient if in doubt).

### Q8. Anthropic API (FOUND-05)
**Validation:** see Code Example 3. Use the official SDK with `maxRetries: 0` and a short timeout for the test button, so the admin gets an answer in seconds. Distinguish: no key configured; 401 invalid key; 403 not permitted; 404 model not found (configuration error, not a key error); 429 rate limited (key is valid); network error. Surface a one-line plain message on the settings page and the Control Centre status panel, with the time of the last check. Never log the key or the request headers.
**Model ID:** configuration value `CLAUDE_MODEL`, to be pinned in `STACK.md` before first use. No ID is stated here.
**Storage at rest, options:**
1. *Environment variable or file (`ANTHROPIC_API_KEY` or `ANTHROPIC_API_KEY_FILE`).* Simplest; no key in SQLite or backups; changing it needs an edit and a restart. The settings page shows only "configured / not configured / valid / invalid", never the key.
2. *Encrypted in SQLite* (AES-256-GCM, master key from the environment) entered through the settings page: the admin can change it without a shell, but the app now needs a master key anyway, a write-only form field, key rotation handling, and backups contain ciphertext.
**Recommendation:** option 1 for all static secrets in Phase 1 (Anthropic key, Discord bot token and client secret, Google client secret, service-account key if option (b)): one rule, nothing secret in the database or backups, nothing to rotate in code. The settings page is read-only for these and shows state plus a "Test" button. This satisfies "never shown again" and "never returned to the UI" by construction. Use option 2 only for secrets the app itself obtains (refresh tokens under option (a)). FOUND-05's wording ("the admin supplies a key") can be read either way; see Open Question 2.

### Q9. Packaging (FOUND-01)
- **Dockerfile:** multi-stage. Stage 1 (full Node image): `npm ci`, `tsc`, copy migrations and static files into `dist/`. Stage 2 (Debian slim Node image of the chosen LTS line): `npm ci --omit=dev`, copy `dist/`, set `NODE_ENV=production`, `USER node`, `WORKDIR /app`, `ENV DATA_DIR=/data`, `VOLUME /data`, `EXPOSE 3000`, `CMD ["node","dist/main.js"]`. Create `/data` owned by `node` in the image so a fresh named volume inherits ownership; document the ownership fix for bind mounts.
- **Config by environment variables (names only):** `PUBLIC_URL`, `PORT`, `DATA_DIR`, `TRUST_PROXY`, `WORKSPACE_DOMAIN`, `BOOTSTRAP_ADMIN_EMAIL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET(_FILE)`, `DISCORD_BOT_TOKEN(_FILE)`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET(_FILE)`, `ANTHROPIC_API_KEY(_FILE)`, `CLAUDE_MODEL`, `TZ`, and under option (b) `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` and `GOOGLE_DELEGATED_ADMIN_EMAIL`. Validate all at start; refuse to start with a one-line plain message naming the missing variable. Domain and credentials are env, not DB (see Open Question 3). Settings stored in DB: Discord server id, time zone, working days (editable on the settings page).
- **Health endpoint:** `GET /healthz` unauthenticated, returns 200 `{"status":"ok"}` after a `SELECT 1` on the DB; returns 503 if the DB or migrations failed; discloses no versions or config. Dockerfile `HEALTHCHECK` calls it with Node's `fetch` (no curl needed).
- **Single data volume:** everything writable under `/data` (`openorg.db`, `backups/`). Run with `read_only: true` root filesystem plus a tmpfs `/tmp` as the compose example (optional hardening).
- **Signals:** handle SIGTERM: stop accepting, wait for in-flight requests, stop the scheduler, close Discord, `db.close()` (checkpoints WAL).
- **README path to a sign-in page:** prerequisites (a host with Docker, a public HTTPS name, Google Cloud OAuth client, Discord application, Anthropic key); a compose file; an env file template using `example.org` placeholders; `docker compose up -d`; open the URL; sign in as the bootstrap admin. Keep TLS out of the container (Pitfall 8).
- **One instance only**, local volume only (Pitfall 10).

### Q10. Testing with no live credentials
**Runner:** Vitest (5.1.2 checked): TypeScript out of the box, fake timers, spies, `app.request()` style in-process HTTP tests with Hono. Alternative `node:test` (zero dependencies).
**Fakes at the boundary (the ports):**
| Port | Fake |
|------|------|
| `IdTokenVerifier` | Returns claims given a token string from the test (so `hd`, `nonce`, `email_verified` branches are exercised). Optional stronger test: sign a token with a locally generated key and verify through the real library against a local JWKS (unverified that the library allows injecting certificates; skip if awkward) |
| Google token/code exchange | A local in-process HTTP server or a function port returning a canned ID token |
| `GoogleApi.listAllUsers` | In-memory directory object the test mutates (add a starter, suspend a leaver, remove a deleted user, make page 2 fail) |
| `DiscordPort` | Records sent messages; can be told to fail with code 50007; fake OAuth `identify` returning a chosen id (including a 19-digit snowflake) |
| `ClaudePort` / SDK | Preferably the real SDK pointed at a local fake server via its `baseURL` option (unverified) so real error classes are exercised; fake returns 200, 401, 403, 404, 429 |
| `Clock` | Controlled time for session expiry and sync cadence |
Database tests use a real SQLite file in a temp directory (it is fast and exercises constraints and migrations); never mock SQLite.

**Each Phase 1 success criterion made provable (behavioural tests, none counting strings in files):**
1. *Fresh server reaches a sign-in page with one container, one volume.* CI job builds the image, runs it with a throwaway empty volume and dummy env values, waits for the health check to go healthy, requests `/login` and asserts a redirect to a Google authorize URL carrying the configured client id, `state`, `nonce` and a PKCE challenge; asserts the process runs as a non-root user and writes only under `/data`. The README is exercised by this job by keeping the compose file and env template the README links to as the job's inputs.
2. *Domain refusal and acceptance.* Fake verifier: outside `hd` refused; missing `hd` refused; `email_verified=false` refused; wrong `nonce` refused; inside-domain active person accepted and a session cookie issued; inside-domain person absent from `people` refused; bootstrap admin accepted on an empty database.
3. *People page, roles, re-sync.* Seed fake directory with N users; sync; assert the people page lists them with roles; add a starter and suspend a leaver; re-sync; assert the starter appears, the leaver is inactive, the leaver's session no longer works and a DM attempt to them is refused. A failing page 2 leaves the table unchanged.
4. *Discord link and test DM.* Run the OAuth link flow with the fake; assert a `verified=1` link with the exact string id; admin triggers test DM; fake records one message; with the fake set to fail with 50007 assert the plain message and a recorded `last_error`.
5. *Claude test.* Fake returns 200 -> "ok"; no key -> "not configured"; 401 -> invalid key message; the key never appears in any response body (assert on the response text for the known fake key value).
6. *Backup and restore.* Create data (people, links, settings) with the DB open and a writer active; run the backup function; restore into a new data directory; open it and assert the same rows; run integrity check; also assert a backup taken while a transaction is in flight is consistent.
7. *Registry.* Constraint tests: duplicate `(tool, instance, external_id)` rejected; lookup by Discord id, WordPress id plus site, Trello id each return the same person; admin CRUD of links; a non-admin cannot read another person's links (403/404) but can read their own; a 19-digit Discord id round trips unchanged.
8. *Control Centre.* Signed in as each role: everyone sees links and help; admin sees status panels and the settings link; Board and Team members get 403 on `/settings` and see no status panel; a link with a `javascript:` URL is rejected.
Cross-cutting tests: CSRF (POST without token/origin refused), session expiry using the fake clock, cookie attributes, unauthenticated routes redirect to `/login`.

### Q11. Security basics (OWASP ASVS level 1)
- **Cookies:** `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`; random 256-bit session id; only the hash stored; rotate on login; delete on logout and deactivation; idle and absolute expiry.
- **CSRF:** apply protection globally to every non-GET request: Origin / `Sec-Fetch-Site` validation through Hono's CSRF middleware (unverified detail), plus a per-session token hidden in every form. SameSite alone is not relied on. State-changing actions are POST only.
- **OAuth flows:** `state` bound to a login-attempt cookie; `nonce` and PKCE for Google; `state` for the Discord link; fixed redirect URIs built from `PUBLIC_URL` (never from request headers); any post-login `next` target must be a relative path on this site (no open redirect).
- **Roles:** one `requireRole()` middleware, deny by default; routes grouped by minimum role; object-level checks in services (a person reads only their own registry record). Admin-only: settings, status, people management, links management, sync, test DM and Claude test. Board and Team roles see links, help, and their own record.
- **Output and headers:** JSX escaping; CSP `default-src 'self'` with no inline scripts (there is no client JS); `X-Content-Type-Options: nosniff`; `Referrer-Policy: same-origin`; `frame-ancestors 'none'`; `Cache-Control: no-store` on authenticated pages.
- **Secrets:** read from environment or `*_FILE`; never logged or rendered; redact known values from error output; settings page never prints them; backups contain none (Q8).
- **Input validation:** server-side on every form (lengths, formats, `https:`-only URLs, role enum).
- **Rate limiting:** a small limit on `/login` and the test buttons is sensible (ASVS L1 is light here); keep it in-memory.
- **Logging:** structured line per sign-in success/failure (reason, no tokens) and per admin change to roles or links, so the later audit log (Phase 6) has precedent; do not log tokens or full ID tokens.
- **Dependencies:** lockfile committed; `npm audit` in CI as a non-blocking report; run as non-root.

### Q12. Pitfalls and ambiguities
Pitfalls are listed above (1 to 11). Ambiguities and risks in the requirements are in Open Questions below.

<open_questions>
## Open Questions

1. **Does the Directory `id` equal the ID token `sub`?**
   - What we know: Believed identical (both are the numeric Google account id), unverified in this session.
   - What's unclear: Confirmation against a real Workspace.
   - Recommendation: Add an early manual verification task on the first real sign-in; implement match on `google_id` with a one-off fallback on primary email that records the id.

2. **Where does the Anthropic key come from: environment or settings page? (FOUND-05)**
   - What we know: Requirement says the admin supplies a key "stored as a secret and never shown again"; success criterion 5 only needs a plain report on the settings page.
   - What's unclear: Whether the admin must be able to enter it in the web UI.
   - Recommendation: Environment or secret file (Q8), settings page shows state and a Test button. Owner to confirm; changing to encrypted-in-DB later is a contained change.

3. **What is configured by environment versus on the settings page? (FOUND-06)**
   - What we know: FOUND-06 lists the Workspace domain, Discord server, Claude key, time zone and working days on the settings page; sign-in needs the domain before any admin can reach a settings page, and credentials must exist before anything works.
   - What's unclear: The intended split, and who the first admin is.
   - Recommendation: Domain, client ids/secrets, keys, bootstrap admin email in the environment (shown read-only on the page); Discord server id, time zone and working days editable and stored in SQLite. Bootstrap admin is the one email in `BOOTSTRAP_ADMIN_EMAIL`; Google `isAdmin` is not used to grant the Open Org Admin role.

4. **Which directory entries count as people?**
   - What we know: `users.list` returns everyone including shared or service accounts and room mailboxes created as users.
   - What's unclear: Whether the admin needs to exclude some.
   - Recommendation: Phase 1 includes all non-suspended, non-archived users and lets an admin set one person "excluded" (status `inactive` with reason `excluded`) so sync does not reactivate them; or defer exclusion entirely and file an issue. Planner to choose.

5. **Link cardinality and uniqueness on rehire.**
   - What we know: FOUND-07 wants one record per person and a general list; success criterion 7 requires lookup by any id to return the same record.
   - What's unclear: Whether a person may have several accounts per tool (for example two Trello accounts, or WordPress accounts on two sites), and what happens when a suspended person is un-suspended (reactivate links automatically?).
   - Recommendation: one active account per person per tool instance (WordPress allows several sites through `instance`); links stay inactive on return until an admin re-activates them, except a Discord link which the person can re-verify.

6. **Toolchain versions.**
   - What we know: The registry `latest` for TypeScript is 7.0.2 and for `@types/node` 26.6.11; I did not install or test them.
   - What's unclear: Compatibility of TypeScript 7.x with Vitest, `hono/jsx` JSX settings and typings; which Node LTS line to build on.
   - Recommendation: First plan task creates the skeleton, installs, and confirms `tsc` plus Vitest work; if not, pin the previous TypeScript major. Choose the Node line that is current LTS on the build date and that `better-sqlite3` supports (`>=22`).

7. **Who sees the people page? (success criterion 3 versus FOUND-07)**
   - What we know: Criterion 3 says "the people page lists the Workspace users and their role"; criterion 7 says a person sees their own record but not anyone else's linked accounts.
   - What's unclear: Whether non-admins may see the list of names and roles at all.
   - Recommendation: Admins see the full people page; everyone else sees their own record only in Phase 1 (nothing in the requirements needs a team list for non-admins; Phase 3 pickers will need names, which can come then).

8. **Is a public HTTPS URL a prerequisite the README can assume? (criterion 1)**
   - What we know: Google sign-in and `Secure` cookies need HTTPS.
   - What's unclear: Whether the owner expects the container to terminate TLS.
   - Recommendation: No; document a host-level reverse proxy or tunnel and keep the container one process.

9. **Backup scheduling and retention.**
   - What we know: FOUND-01 requires backup and restore to be documented and tested, not automated.
   - What's unclear: Whether Open Org should create backups itself.
   - Recommendation: Provide the CLI command; leave a scheduled daily backup optional (config flag, off by default) or file as a follow-up issue.

10. **Access option (#41) must be decided before the directory-sync task.**
    - What we know: Q4.
    - What's unclear: The owner's preference.
    - Recommendation: Ask the owner now; the plan can order sign-in, registry, settings and Control Centre tasks first.
</open_questions>

<sources>
## Sources

### Primary (HIGH confidence)
- npm registry (`registry.npmjs.org/<package>/latest`), read 2026-12-05: versions for hono, @hono/node-server, better-sqlite3, discord.js, @anthropic-ai/sdk, google-auth-library, googleapis, vitest, typescript, @types/node, node-cron, undici, zod; `engines` for better-sqlite3 (`node >=22`), discord.js (`>=18`), @anthropic-ai/sdk (no output captured for it).
- Node.js documentation pages `nodejs.org/docs/latest-v22.x/api/sqlite.html` and `.../latest-v24.x/...`: Stability Index shown as 1.x on both (the fetched text showed "1.1" on the v22 page and "1" / "1.2" on the v24 page; treat as "not yet stable"); `sqlite.backup(sourceDb, path[, options])` is documented.

### Secondary (MEDIUM confidence)
- None obtained during the session (documentation hosts for Google and Discord were blocked: `developers.google.com` and `discord.com` did not resolve from the session network; they would need to be allowed to verify the items below).

### Tertiary (LOW confidence - from prior knowledge, needs validation during implementation)
- Google: `hd` claim semantics and absence for consumer accounts; `sub` equals Directory `id`; Directory `users.list` parameters, 500 page size, `showDeleted` window; scope names and sensitive/restricted classifications; Internal apps not requiring verification and not having the 7-day refresh-token expiry; domain-wide delegation Admin console path; service-account key creation policy; HTTPS redirect URI requirement.
- Discord: required intents; DM channel creation endpoint; error code 50007; `identify` scope contents; guild member lookup without privileged intents; anti-abuse behaviour of mass DMs; ID formats.
- Anthropic: SDK error class names, `baseURL`/`fetch` options, a model-listing call.
- Hono: CSRF middleware behaviour, `app.request()`, `hono/jsx` settings, secure-headers.
- SQLite: `VACUUM INTO`, WAL pragma pairing, `user_version`.
- OWASP ASVS level 1 interpretation is general knowledge, not a line-by-line check against the standard.
</sources>

<metadata>
## Metadata

**Research scope:**
- Core technology: Node/TypeScript single process, Hono, SQLite
- Ecosystem: google-auth-library, discord.js, Anthropic SDK, Vitest
- Patterns: ports and fakes, online backup, server-side verification of ID tokens, server-side sessions
- Pitfalls: ID precision, `hd`, leavers, partial sync, WAL backup, bootstrap, DM failures

**Confidence breakdown:**
- Standard stack: MEDIUM - versions checked on the registry; none installed or exercised; TypeScript 7.x and Node-line choice need confirmation.
- Architecture: MEDIUM-HIGH - conventional patterns for this shape of app.
- Pitfalls: MEDIUM - well known, but the Google and Discord specifics are unverified from this session.
- Code examples: LOW-MEDIUM - sketches for planning, not run.

**Research date:** 2026-12-05
**Valid until:** 2026-12-19 (14 days; the npm versions move quickly, and the Google/Discord claims need confirming before the relevant task starts)
</metadata>

---

*Phase: 01-foundation*
*Research completed: 2026-12-05*
*Ready for planning: yes, with Open Question 10 (issue #41) to be answered before the directory-sync task, and the unverified Google and Discord items confirmed during implementation*
