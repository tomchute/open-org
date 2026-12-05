---
phase: 01-foundation
plan: 03
subsystem: settings
tags: [settings, claude, anthropic-sdk, admin-only]
requires: [01-01]
provides:
  - Settings service (time zone, working days, Discord server ID) over the settings table
  - Claude connection check with plain-language status, stored in status_checks
  - Real ClaudePort over @anthropic-ai/sdk
  - Admin-only settings area (index, general, Claude page, JSON API)
affects: [plan 06 (Discord settings page), plan 08 (Status panel), plan 09 (main.ts)]
requirements-completed: [FOUND-05, FOUND-06]
completed: 2026-12-05
---

# Phase 1 Plan 03: Settings, Claude check, Anthropic adapter Summary

**The Claude key and model come only from the environment; the settings area is Admin only, shows each secret as Present or Missing, and the Claude test maps every outcome to a plain message with one call and no retry.**

## Task commits

1. Settings service and validation
2. Real Anthropic adapter
3. Claude check service
4. Settings module, pages and API

## Exported names later plans need

```ts
// src/modules/settings/settings.ts
getSetting(db: Db, key: string): string | undefined
setSetting(db: Db, key: string, value: string, now: Date): void
getTimeZone(db): string                      // default "UTC"
getWorkingDays(db): string[]                 // default Monday..Friday, week order
getDiscordServerId(db): string | undefined
setDiscordServerId(db, id: string, now: Date): void
validateTimeZone(v: string): string | undefined          // reason or undefined
validateWorkingDays(v: string[]): string | undefined
saveGeneralSettings(db, { timeZone, workingDays }, now): { ok: true } | { ok: false; errors: { timeZone?; workingDays? } }
WEEKDAYS, DEFAULT_WORKING_DAYS, DEFAULT_TIME_ZONE
// src/modules/settings/claude.ts
interface ClaudeStatus { state: "connected" | "not_set_up" | "problem"; message: string; checkedAt: string | null }
runClaudeCheck(deps: { config: Config; db: Db; ports: Pick<Ports, "claude">; clock: Clock; log?: Logger }): Promise<ClaudeStatus>
getClaudeStatus(db: Db): ClaudeStatus        // stored row only; "Not checked yet" with checkedAt null when none
CLAUDE_MESSAGES
// src/modules/settings/secrets-status.ts
secretStatuses(config): { name; label; present }[]    lastResults(db): { google; discord; claude: string }
// src/adapters/anthropic/index.ts
createAnthropicPort(opts?: { baseURL?: string; timeoutMs?: number }): ClaudePort   // plus classifyFailure(err)
// src/modules/settings/index.ts: default AppModule { id: "settings", order: 30 }; mountSettingsRoutes(ctx) in routes.tsx
```

Settings keys in the `settings` table: `time_zone`, `working_days` (comma list), `discord_server_id`.

The Settings index posts test buttons to `/sync/run` (plan 07), `/settings/discord/check` (plan 06) and `/settings/claude/test`. Its "last result" column reads `job_runs` row `directory-sync` and `status_checks` kinds `discord` and `claude` directly, so plans 06 and 07 need only write those rows.

## Deviations

1. The installed SDK (1.17.0) sends the API key as `Authorization: Bearer <key>`, not `x-api-key`. The adapter test accepts either header, and still proves the exact key reaches the server.
2. Signed-out requests: a signed-out `GET` of a settings page gets the shell's 302 to `/login` (per plan 01 summary), not 401; other methods and `/api` get 401. The AC-6.8 test asserts this.
3. Refused general-settings form: answered 400 with the form re-rendered (reason beside the field), not a redirect.
4. Extra tests beyond the plan: timeout maps to `unreachable`, 5xx maps to `overloaded`, 404 maps to `unknown`, CSRF refusal on both POST routes, hostile-value escaping on the refused form.
5. `runClaudeCheck` takes an optional `log` and writes one line (`claude check`, state only).
6. The test client sends one value per form field, so the working-days form test uses `request` with a hand-built urlencoded body.

## Files needed but not owned

None.

## Notes for later builders

- Plan 08: read the Claude line with `getClaudeStatus(db)` and the time zone with `getTimeZone(db)`.
- Plan 06: `setDiscordServerId` does no validation; the Discord page must validate against the port first.
- Plan 09: `main.ts` needs `createAnthropicPort()` in `Ports.claude`. The model ID comes from `config.anthropic.model` only.
- The live check that a one-token call to the configured model answers 200 stays on the owner's checklist.

## Commands that pass

`npm run typecheck`, `npm run lint`, `npx vitest run src/modules/settings src/adapters/anthropic` (4 files, 28 tests). No network used.
