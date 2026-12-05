---
phase: 01-foundation
plan: 06
subsystem: discord
tags: [discord, oauth, messaging, admin-settings, discord.js]
requires: [01-01, 01-02, 01-03]
provides:
  - Real DiscordPort over discord.js REST (no gateway)
  - sendToPerson, the single door for messaging a person
  - checkDiscord and getDiscordStatus (status_checks kind "discord")
  - Person-verified Discord link flow and Admin Discord settings page
affects: [plan 08 (Status panel), plan 09 (main.ts), phase 2 brief]
requirements-completed: [FOUND-04, FOUND-06, FOUND-07, CC-01]
completed: 2026-12-05
---

# Phase 1 Plan 06: Discord Summary

**A person proves they own a Discord account through Discord's own sign-in, an Admin can send one logged test message to a linked active person with a plain failure reason, and every outbound call is a single attempt.**

## Task commits

1. Real adapter (`src/adapters/discord`)
2. Messaging door and connection check (`messaging.ts`, `status.ts`)
3. Link flow (`link-routes.ts`)
4. Settings page and module (`settings-routes.tsx`, `index.ts`)

## Exported names later plans need

```ts
// src/adapters/discord/index.ts
createDiscordPort(opts: { botToken: string; clientId: string; clientSecret: string; apiBase?: string; oauthBase?: string; fetch?: typeof fetch }): DiscordPort
mapDiscordError(e: unknown): DmFailure
class DiscordAdapterError extends Error { reason: DmFailure }   // fixed messages only
// src/modules/discord/messaging.ts
sendToPerson(deps: { db; ports: Pick<Ports,"discord">; clock; log? }, personId: number, text: string, kind: string, opts?: { actorId?: number }): Promise<SendOutcome>
type SendOutcome = { ok: true } | { ok: false; reason: DmFailure | "no_link" | "inactive" }
TEST_MESSAGE_TEXT
// src/modules/discord/status.ts
checkDiscord(deps: { db; ports: Pick<Ports,"discord">; clock }): Promise<{ state; message; checkedAt: string }>
getDiscordStatus(db): { state: "connected"|"not_set_up"|"problem"; message: string; checkedAt: string | null }
DISCORD_STATUS_MESSAGES
// src/modules/discord/index.ts: default AppModule { id: "discord", order: 40 }
```

Routes: `POST /link/discord/start`, `GET /link/discord/callback`, `GET /settings/discord`, `POST /settings/discord/{server,test-message,check}`.

## Deviations

1. `sendToPerson` takes an optional fifth argument `{ actorId }` so the Admin who pressed the button is the activity row's actor; the four-argument signature still works.
2. The activity row is inserted directly (not through `history.record`): `HistoryKind` has no `discord.message` and `history.ts` is not mine. An unknown person id is logged with a null subject (foreign key).
3. `link-routes.ts` builds its refusal page with `jsx()` (no JSX in a `.ts` file); refusals are rendered pages (400, 403, 409, 502), not redirects, because `REGISTRY_MESSAGES` is not mine. Success redirects to `/me?msg=link_saved`.
4. Loopback tests pass `apiBase` as `<base>/api`; the library appends `/v10`, and encodes `@me` as `%40me` on some routes (the test server normalises it).
5. Signed-out `GET /settings/discord` is 302 to `/login` (shell behaviour), signed-out POSTs are 401.
6. A failed test message redirects 303 with a message code (JSON gets 502); unlinked or inactive answers 409.
7. `exchangeIdentity` refuses a numeric `id` (Discord sends strings) so a large ID can never be rounded.

## Files needed but not owned

None.

## Notes for wave 4

- Plan 09: `createDiscordPort({ botToken, clientId, clientSecret })` from `config.discord`; defaults point at discord.com. No gateway connection is made.
- Plan 08: `getDiscordStatus(db)` for the Status panel (reads the stored row only).
- The OAuth redirect URI is `<baseUrl>/link/discord/callback` and must be registered in the Discord developer portal; the live DM behaviour (code 50007) stays on the owner checklist.
- Rate limits: the REST client rejects instead of waiting; a 429 maps to `unreachable`.

## Commands that pass (no network)

`npm run typecheck`, `npm run lint`, `npx vitest run src/modules/discord src/adapters/discord` (5 files, 39 tests).
