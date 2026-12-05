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

Nothing is built yet. This table lists what v1.0 is planned to use; each row is confirmed and
filled in by the phase that first touches it.

| Service | Used for | Account / owner | How to reach it | Secrets (names only) |
|---|---|---|---|---|
| **GitHub** | Source, PRs, issues, milestones | `tomchute/open-org` (public) | `gh` CLI / `git` | none |
| **Google Workspace** | Sign-in, directory, Calendar, Docs, Drive | the installing organisation's Workspace; a Google Cloud project it owns | Sign-in by Google OAuth; data access by a service account with domain-wide delegation, authorised once by the Workspace admin (KD-15). Scopes listed here by the phase that adds them | TBD in Phase 1 |
| **Discord** | Daily brief, notices, prompts, lookups | the installing organisation's server; a bot application it owns | TBD in Phase 1 | TBD in Phase 1 |
| **WordPress** (organisation's website) | Not integrated. Usernames and user IDs are stored in the user registry for a later integration (issue #62) | the installing organisation | none yet | none |
| **Trello** | Not integrated. Usernames and member IDs are stored in the user registry for a later integration (issue #63) | the installing organisation | none yet | none |
| **Anthropic API (Claude)** | Writing the brief, drafting, research | the installing organisation's own API key | TBD in Phase 1 | TBD in Phase 1 |
| **Hosting** | Runs the container | the installing organisation | one Docker container, one data volume | none |

Live URLs: none yet.

## Key implementation

### Data

- **What:** SQLite, one file on the data volume, for people, decisions, actions and the ARCI map. Agendas, minutes and board packs are Google Docs in Drive; meetings are Google Calendar events.
- **Where:** not built
- **Why:** KD-3 in `.planning/PROJECT.md`

### User registry

- **What:** one record per person keyed on the Google Workspace user (email and Google ID), with a general linked-accounts list (tool, username, that tool's user ID). Discord, WordPress and Trello from Phase 1. Every integration resolves people through it.
- **Where:** not built
- **Why:** KD-14, FOUND-07

### Application

- **What:** TypeScript on Node. One process serves the thin web UI, runs the Discord bot and runs scheduled jobs. Web framework and scheduler to be chosen in Phase 1 research.
- **Where:** not built
- **Why:** KD-4, KD-6

### AI

- **What:** Claude only, through the Anthropic API with the organisation's own key. Model IDs are pinned here once chosen.
- **Where:** not built
- **Why:** KD-5

## Current state and follow-ups

- 2026-12-05: project initialised; planning only, no application code.

## Known issues and rules

- Open Org is public and AGPL-3.0. Never commit an organisation's data, Workspace domain, Discord server ID or any key.
