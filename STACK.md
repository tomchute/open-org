# Stack and services

Every external service this repo touches, which account owns it, how an agent or a person reaches
it, and the key technology each part of the code is built on. Read this before changing anything
outside the repo or adding a new dependency. Secret **values** never go here; only the variable
names and where they live.

Stack tags: node, typescript, sqlite, google-workspace, discord, claude-api

Last checked: 2026-12-05 (plan 09: services, scopes and secret names match what was built; nothing here has been run against a live account).

<!-- `Stack tags:` is machine-read (comma-separated, lowercase-hyphen): `gate-check profile`
     uses it to pick mandatory review gates, `phase-issue` labels issues stack:<tag>, and
     `phase-issue related` finds other projects' issues on the same stack.
     Living document. Update it in the same PR as any change to a service, account, secret name,
     version pin, or key implementation choice. /post-execute's docs-currency gate checks it. -->

## Services

Phase 1 is built: each service sits behind a port with an offline fake (`src/ports/`, `test/fakes/`) and a
real adapter (`src/adapters/`), wired in `src/main.ts`. No live account was available when it was built, so every
"unverified" note below is an item on the owner's live checklist in `README.md`.

| Service | Used for | Account / owner | How to reach it | Secrets (names only) |
|---|---|---|---|---|
| **GitHub** | Source, PRs, issues, milestones | `tomchute/open-org` (public) | `gh` CLI / `git` | none |
| **Google Workspace** | Sign-in, directory, Calendar, Docs, Drive | the installing organisation's Workspace; a Google Cloud project it owns | Sign-in: Internal OAuth client, web application, redirect URI `<OPEN_ORG_BASE_URL>/auth/google/callback`, scopes `openid email profile`, `google-auth-library` (`src/adapters/google/signin.ts`); the domain is checked server-side from the ID token. Directory: service account with domain-wide delegation, authorised once by the Workspace super admin in the Admin console (KD-15), impersonating `GOOGLE_DELEGATED_ADMIN_EMAIL`, **one scope** `https://www.googleapis.com/auth/admin.directory.user.readonly`, Admin SDK API enabled in the project (`src/adapters/google/directory.ts`; unverified against current Google documentation, owner checklist). Revoke: remove the delegation entry in the Admin console, then delete the key. Later phases add scopes here | `GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_KEY` (the most sensitive: reads directory data for the whole organisation; also `GOOGLE_CLIENT_ID`, `GOOGLE_DELEGATED_ADMIN_EMAIL`, not secret) |
| **Discord** | Daily brief, notices, prompts, lookups | the installing organisation's server; a bot application it owns | Bot invited with the `bot` scope and no channel permissions; no privileged intent; at start-up the bot logs in to the gateway once with the Guilds intent only and stays connected (Discord is believed to require that before a bot can send a message; unverified, A-4), and a failed login is shown in the Discord status row and does not stop start-up; direct messages by REST; person-to-account linking by Discord OAuth with scope `identify` only, redirect URI `<OPEN_ORG_BASE_URL>/link/discord/callback` (`src/adapters/discord/index.ts`, `discord.js`; unverified against current Discord documentation, owner checklist) | `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_SECRET` (also `DISCORD_CLIENT_ID`, not secret) |
| **WordPress** (organisation's website) | Not integrated. Usernames and user IDs are stored in the user registry for a later integration (issue #62) | the installing organisation | none yet | none |
| **Trello** | Not integrated. Usernames and member IDs are stored in the user registry for a later integration (issue #63) | the installing organisation | none yet | none |
| **Anthropic API (Claude)** | Writing the brief, drafting, research | the installing organisation's own API key | `@anthropic-ai/sdk` (`src/adapters/anthropic/index.ts`), `https://api.anthropic.com`. Phase 1 makes one one-token call, from the settings page's test button. The model ID is the configuration value `OPEN_ORG_CLAUDE_MODEL`, with no default in code (D-20). **Pinned model ID: `claude-sonnet-5-5`** (the value in `.env.example`; unverified against a live account, owner checklist) | `ANTHROPIC_API_KEY` (optional at start-up) |
| **Hosting** | Runs the container | the installing organisation | One Docker container (`Dockerfile`, base image `node:22-bookworm-slim`, a floating 22.x tag, so rebuild to pick up Node patches), one data volume `/data` (the only volume that is written to; a read-only mount of a secrets file for `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` is the one permitted exception, see the README). Runs as the unprivileged `node` user (UID 1000), writes only to `/data`, health check on `/healthz`, plain HTTP on port 3000. TLS is terminated by a reverse proxy or tunnel outside the container; Open Org ignores forwarded headers and builds every URL from `OPEN_ORG_BASE_URL`. One instance only, local volume only. Install: `README.md`; example `docker-compose.example.yml` | none |
| **GitHub Actions** | CI: typecheck, lint, tests, build, traceability check, container smoke | this repository | `.github/workflows/ci.yml`; only `actions/checkout@v4` and `actions/setup-node@v4`; the container job runs `scripts/container-smoke.sh` | none |

Live URLs: none yet.

## Key implementation

### Data

- **What:** SQLite through `better-sqlite3`, one file on the data volume, for people, decisions, actions and the ARCI map. Schema changes are numbered SQL files in `src/db/migrations/`, applied in name order and recorded by file name in `schema_migrations`; `0001_core.sql` holds every Phase 1 table. Agendas, minutes and board packs are Google Docs in Drive; meetings are Google Calendar events.
- **Where:** `src/db/` (connection, migration runner, migrations)
- **Why:** KD-3 in `.planning/PROJECT.md`

### User registry

- **What:** one record per person keyed on the Google Workspace user (email and Google ID), with a general linked-accounts list (tool, username, that tool's user ID). Discord, WordPress and Trello from Phase 1. Every integration resolves people through it.
- **Where:** `src/modules/registry/` (people, linked accounts, history, pages and `/api/people`); filled from the Workspace directory by `src/modules/directory-sync/` and matched to sign-in by `src/modules/auth/`
- **Why:** KD-14, FOUND-07

### Application

- **What:** TypeScript on Node 22. `src/main.ts` is the entry point: it checks the configuration, opens and migrates the database, builds the real adapters and serves with `@hono/node-server`. One process serves the thin web UI, keeps the Discord bot connected (REST calls plus one gateway login with the Guilds intent only) and runs scheduled jobs. Hono with server-rendered JSX (`hono/jsx`) and no client JavaScript; Vitest for tests, all against offline fakes of the Google, Discord and Claude ports. Features register routes and Control Centre panels as modules under `src/modules/<name>/`; real service adapters live in `src/adapters/<service>/`.
- **Where:** `src/main.ts`, `src/web/` (shell, middleware, views), `src/modules/` (auth, registry, settings, discord, control-centre, directory-sync, status), `src/ports/`, `src/adapters/`, `src/config/`; fakes in `test/fakes/`, test app in `test/helpers/app.ts`
- **Why:** KD-4, KD-6

### AI

- **What:** Claude only, through the Anthropic API with the organisation's own key. The model ID is a configuration value (`OPEN_ORG_CLAUDE_MODEL`) with no default in code; it is pinned in the Anthropic row above (`claude-sonnet-5-5`, unverified against a live account).
- **Where:** port in `src/ports/claude.ts`; adapter in `src/adapters/anthropic/index.ts`; the pinned model ID is in the Anthropic row above
- **Why:** KD-5

### Backup and restore

- **What:** `node dist/cli.js backup` makes a consistent copy of the live database with SQLite's online backup (the database is in WAL mode), checks it with `integrity_check`, writes `<data dir>/backups/openorg-<UTC timestamp>.db` and keeps the newest 14. `restore <file>` works on a copy first: it checks integrity, that the file is an Open Org backup (migrations table, `people` table, no migration this build lacks) and applies newer migrations; only then does it copy the current database and its `-wal` and `-shm` files into `<data dir>/pre-restore-<UTC timestamp>/` and replace the live file with one rename. It does not detect a running instance: the command and the README say to stop Open Org first (D-21). `check-config` lists missing or invalid variables by name. No secret is ever written to the database or a backup (D-13).
- **Where:** `src/db/backup.ts`, `src/cli.ts`
- **Why:** FOUND-01, FOUND-06

## Pinned versions

All versions are exact (no ranges) and the lockfile is committed. Checked with `npm view` on 2026-12-05. Node: `engines.node` is `>=22`; Node 22 is the runtime line.

| Package | Version | Kind | Note |
|---|---|---|---|
| hono | 4.13.23 | runtime | web framework and `hono/jsx` |
| @hono/node-server | 2.1.11 | runtime | Node adapter |
| better-sqlite3 | 13.2.0 | runtime | SQLite (native module) |
| google-auth-library | 11.3.4 | runtime | ID-token verification, service-account JWT |
| discord.js | 14.28.1 | runtime | bot, Guilds intent only |
| @anthropic-ai/sdk | 1.17.0 | runtime | Claude |
| typescript | 6.0.3 | dev | not 7.x: typescript-eslint 8.74.0 requires `typescript <6.1.0`; 6.0.3 is the newest 6.x |
| vitest | 5.1.2 | dev | tests |
| @types/node | 22.20.7 | dev | on the 22 line to match the Node 22 runtime (latest is 26.x) |
| @types/better-sqlite3 | 9.6.0 | dev | better-sqlite3 ships no types |
| eslint | 10.16.0 | dev | lint |
| @eslint/js | 10.0.1 | dev | lint |
| typescript-eslint | 8.74.0 | dev | lint |

## Configuration

Names only; values never appear in the repo. `loadConfig` (`src/config/index.ts`) validates the environment at start-up and reports each missing or invalid variable by name, never by value.

| Variable | Secret | Required | Default |
|---|---|---|---|
| `OPEN_ORG_BASE_URL` | no | yes | none (https; http only for localhost) |
| `OPEN_ORG_WORKSPACE_DOMAIN` | no | yes | none |
| `OPEN_ORG_FIRST_ADMIN_EMAIL` | no | yes | none |
| `GOOGLE_CLIENT_ID` | no | yes | none |
| `GOOGLE_CLIENT_SECRET` | yes | yes | none |
| `GOOGLE_SERVICE_ACCOUNT_KEY` | yes (the most sensitive) | yes | none |
| `GOOGLE_DELEGATED_ADMIN_EMAIL` | no | yes | none |
| `DISCORD_BOT_TOKEN` | yes | yes | none |
| `DISCORD_CLIENT_ID` | no | yes | none |
| `DISCORD_CLIENT_SECRET` | yes | yes | none |
| `OPEN_ORG_SESSION_SECRET` | yes | yes | none (at least 32 characters) |
| `ANTHROPIC_API_KEY` | yes | no | none |
| `OPEN_ORG_CLAUDE_MODEL` | no | no | none (D-20) |
| `OPEN_ORG_DATA_DIR` | no | no | `/data` |
| `OPEN_ORG_PORT` | no | no | `3000` |
| `OPEN_ORG_SYNC_INTERVAL_MINUTES` | no | no | `60` (allowed 5 to 1440) |

Each secret (`GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_KEY`, `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_SECRET`, `ANTHROPIC_API_KEY`, `OPEN_ORG_SESSION_SECRET`) may instead be given as `<NAME>_FILE`, the path of a file holding the value; the plain variable wins if both are set (D-13). Secrets never go in the database, a log, a page or a backup. Open Org builds every URL from `OPEN_ORG_BASE_URL` and ignores forwarded headers.

## Current state and follow-ups

- 2026-12-05: project initialised; planning only, no application code.
- 2026-12-05: Phase 1 plan 01 builds the skeleton: toolchain, configuration, database and schema, ports with fakes, the HTTP shell with module and panel seams, security middleware and the test app. No feature behaviour yet beyond `/healthz` and static files.

- 2026-12-05: Phase 1 plan 09 adds the entry point (`src/main.ts`), the backup and restore CLI (`src/cli.ts`, `src/db/backup.ts`), the `Dockerfile`, `.env.example`, `docker-compose.example.yml`, the README install guide, the CI workflow and the container smoke script. The image has not been built or run where this was written (no Docker daemon); CI and the owner's first install do that.
- 2026-12-05: Claude model ID pinned as `claude-sonnet-5-5` (D-20), unverified against a live account.

## Known issues and rules

- Open Org is public and AGPL-3.0. Never commit an organisation's data, Workspace domain, Discord server ID or any key.
