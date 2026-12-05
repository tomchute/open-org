# Stack and services

Every external service this repo touches, which account owns it, how an agent or a person reaches
it, and the key technology each part of the code is built on. Read this before changing anything
outside the repo or adding a new dependency. Secret **values** never go here; only the variable
names and where they live.

Stack tags: node, typescript, sqlite, google-workspace, discord, claude-api

Last checked: 2026-12-05.

<!-- `Stack tags:` is machine-read (comma-separated, lowercase-hyphen): `gate-check profile`
     uses it to pick mandatory review gates, `phase-issue` labels issues stack:<tag>, and
     `phase-issue related` finds other projects' issues on the same stack.
     Living document. Update it in the same PR as any change to a service, account, secret name,
     version pin, or key implementation choice. /post-execute's docs-currency gate checks it. -->

## Services

Phase 1 plan 01 builds the ports (interfaces and offline fakes) for Google, Discord and Claude; the
real adapters arrive in later Phase 1 plans. Each row is confirmed by the plan that first calls the
service. Plan 09 finishes this table and the model pin.

| Service | Used for | Account / owner | How to reach it | Secrets (names only) |
|---|---|---|---|---|
| **GitHub** | Source, PRs, issues, milestones | `tomchute/open-org` (public) | `gh` CLI / `git` | none |
| **Google Workspace** | Sign-in, directory, Calendar, Docs, Drive | the installing organisation's Workspace; a Google Cloud project it owns | Sign-in: OAuth client (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), scopes `openid email profile`, domain checked server-side from the ID token. Directory: service account with domain-wide delegation, authorised once by the Workspace admin (KD-15), impersonating `GOOGLE_DELEGATED_ADMIN_EMAIL`, single scope `https://www.googleapis.com/auth/admin.directory.user.readonly` (unverified against current Google documentation; owner checklist). Later phases add scopes here | `GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_KEY` (also `GOOGLE_CLIENT_ID`, `GOOGLE_DELEGATED_ADMIN_EMAIL`, not secret) |
| **Discord** | Daily brief, notices, prompts, lookups | the installing organisation's server; a bot application it owns | Bot with the Guilds intent only (`discord.js`); person-to-account linking by Discord OAuth with scope `identify` only (unverified against current Discord documentation; owner checklist) | `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_SECRET` (also `DISCORD_CLIENT_ID`, not secret) |
| **WordPress** (organisation's website) | Not integrated. Usernames and user IDs are stored in the user registry for a later integration (issue #62) | the installing organisation | none yet | none |
| **Trello** | Not integrated. Usernames and member IDs are stored in the user registry for a later integration (issue #63) | the installing organisation | none yet | none |
| **Anthropic API (Claude)** | Writing the brief, drafting, research | the installing organisation's own API key | `@anthropic-ai/sdk`. The model ID is the configuration value `OPEN_ORG_CLAUDE_MODEL`, with no default in code (D-20); plan 09 pins the ID here | `ANTHROPIC_API_KEY` (optional at start-up) |
| **Hosting** | Runs the container | the installing organisation | one Docker container, one data volume | none |

Live URLs: none yet.

## Key implementation

### Data

- **What:** SQLite through `better-sqlite3`, one file on the data volume, for people, decisions, actions and the ARCI map. Schema changes are numbered SQL files in `src/db/migrations/`, applied in name order and recorded by file name in `schema_migrations`; `0001_core.sql` holds every Phase 1 table. Agendas, minutes and board packs are Google Docs in Drive; meetings are Google Calendar events.
- **Where:** `src/db/` (connection, migration runner, migrations)
- **Why:** KD-3 in `.planning/PROJECT.md`

### User registry

- **What:** one record per person keyed on the Google Workspace user (email and Google ID), with a general linked-accounts list (tool, username, that tool's user ID). Discord, WordPress and Trello from Phase 1. Every integration resolves people through it.
- **Where:** not built
- **Why:** KD-14, FOUND-07

### Application

- **What:** TypeScript on Node 22. One process serves the thin web UI, runs the Discord bot and runs scheduled jobs. Hono with server-rendered JSX (`hono/jsx`) and no client JavaScript; Vitest for tests, all against offline fakes of the Google, Discord and Claude ports. Features register routes and Control Centre panels as modules under `src/modules/<name>/`; real service adapters live in `src/adapters/<service>/`.
- **Where:** `src/web/` (shell, middleware, views), `src/ports/`, `src/config/`; fakes in `test/fakes/`, test app in `test/helpers/app.ts`
- **Why:** KD-4, KD-6

### AI

- **What:** Claude only, through the Anthropic API with the organisation's own key. The model ID is a configuration value (`OPEN_ORG_CLAUDE_MODEL`) with no default in code; it is pinned here once chosen (plan 09).
- **Where:** port in `src/ports/claude.ts`; adapter not built
- **Why:** KD-5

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
| `OPEN_ORG_SESSION_SECRET` | yes | yes | none |
| `ANTHROPIC_API_KEY` | yes | no | none |
| `OPEN_ORG_CLAUDE_MODEL` | no | no | none (D-20) |
| `OPEN_ORG_DATA_DIR` | no | no | `/data` |
| `OPEN_ORG_PORT` | no | no | `3000` |
| `OPEN_ORG_SYNC_INTERVAL_MINUTES` | no | no | `60` |

Each secret (`GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_KEY`, `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_SECRET`, `ANTHROPIC_API_KEY`, `OPEN_ORG_SESSION_SECRET`) may instead be given as `<NAME>_FILE`, the path of a file holding the value; the plain variable wins if both are set (D-13). Secrets never go in the database, a log, a page or a backup. Open Org builds every URL from `OPEN_ORG_BASE_URL` and ignores forwarded headers.

## Current state and follow-ups

- 2026-12-05: project initialised; planning only, no application code.
- 2026-12-05: Phase 1 plan 01 builds the skeleton: toolchain, configuration, database and schema, ports with fakes, the HTTP shell with module and panel seams, security middleware and the test app. No feature behaviour yet beyond `/healthz` and static files.

## Known issues and rules

- Open Org is public and AGPL-3.0. Never commit an organisation's data, Workspace domain, Discord server ID or any key.
