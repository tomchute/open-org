# Phase 1 review fixes

Fixes for `01-REVIEW-A.md` and `01-REVIEW-B.md`, on branch `fix/phase-1-review` (base `92a9a65`). Each fix has a test
written to fail for the reviewer's reason first. Status: **fixed**, **partly fixed**, **not fixed**, **left for an owner decision**.

Final run: typecheck clean, lint clean, 51 test files and 696 tests pass (base: 49 and 642), `npm run build` clean,
`node scripts/check-traceability.mjs` reports 78 criteria fully covered and AC-1.1 covered except the container layer, and
`dist/main.js` started with the `.env.example` values answered `/healthz` 200 and `/login` 200 and stopped on SIGTERM with exit 0.

## Rulings and choices

- **A-1.** The start step now answers `200` on this site with a page holding an ordinary link ("Continue to Discord"). Chosen over adding
  `https://discord.com` to `form-action` on one response because it needs no change to the policy at all: following a link is not a
  form submission, so `form-action 'self'` stays on every page, and there is no second code path in the headers middleware. The POST is still
  same-origin with the CSRF token; the OAuth `state` is still single use and bound to the signed-in person.
- **A-4.** `DiscordPort` gained `start()` and `stop()`. The Discord module calls `start()` when the app starts (not awaited) and `stop()` when it
  stops. The adapter logs a discord.js client in with the Guilds intent only; a direct message waits (at most 10 s) for a login in progress; "Check now"
  retries a failed login. A failure is logged and written to the Discord status row. Every gateway assumption is in `src/adapters/discord/index.ts`
  under an "UNVERIFIED" comment; tests inject the client, so none opens a connection.
- **A-3.** No redesign of matching. The narrow hardening taken is the reviewer's second option: when a sync changes a person's email, the stored sign-in
  subject and that person's sessions are cleared, so whoever signed in on the old address in the window is signed out and the rightful person can store
  their own subject. D-17 still holds (the two IDs are never assumed equal). The window itself (D-17 matching by email) is left for an owner decision.
- **B-4 / B-15.** Restore works on a copy: it checks integrity, checks that the file is an Open Org backup, applies newer migrations, then copies the
  live database aside and swaps with one rename. The reviewer suggested removing the old `-wal` and `-shm` last; they are removed just before the rename
  instead, because a stale write-ahead log must never sit beside the new file. If the process stops between the two steps the old main file is still
  there, a consistent older state, and the full old data is in `pre-restore-<time>/`.
- **B-18.** A start-up check would refuse `.env.example`, which the boot test, the container smoke test and the final start-up check use as given, so
  placeholders are reported by `check-config` only.

## Findings

| Id | Status | Commit | Test that proves it | Notes |
|---|---|---|---|---|
| A-1 | fixed | 1e85113 | `src/modules/discord/link-routes.test.ts` "A-1 ..." (two tests) | Existing tests that expected a `303` now read the link from the page (`test/helpers/discord-link.ts`). |
| A-2 | fixed | d775314 | `reconcile.test.ts` "A-2 ..." (two), `service.test.ts` "A-2 ..." | The old test "the first-Admin email is never deactivated" and the keep-active test encoded the bug and were replaced. |
| A-3 | partly fixed; window left for an owner decision | 5f5304e | `reconcile.test.ts` "A-3 ..." (two) | `reconcile.test.ts` "the directory ID is matched without assuming it equals the sign-in subject" now expects the subject to be cleared on an email change. A person whose email is renamed signs in again once. Decision issue still to file. |
| A-4 | fixed (live behaviour unverified) | 41de438 | `src/adapters/discord/index.test.ts` "gateway connection (A-4)" (6), `src/modules/discord/gateway.test.ts` (3) | Needs live Discord. README live checklist updated. |
| A-5 | fixed | 027a7d5 | `config.test.ts` "A-5 / B-2 ..." | Range 5 to 1440 minutes. |
| A-6 | left for an owner decision | n/a | n/a | No spec requirement; a partial-listing brake and `domain=` need a decision and live checks. Issue to file. |
| A-7 | fixed | a4d7444 | `src/modules/auth/routes.test.tsx` "A-7 ..." | Migration `0002_oauth_attempts_expiry_index.sql`; 1000 live Google attempts at most. The Discord start has no cap (signed-in only). |
| A-8 | fixed | 2b3fcd6 | `config.test.ts` "A-8 ..." (two) | Session secret at least 32 characters; redaction also covers the key's raw text, its JSON-escaped private key, Basic-auth pairs and URL-encoded values. Buffers are not covered (no code logs one). |
| A-9 | fixed | c993885 | `settings-routes.test.tsx` "A-9 ..." | Only the server-save route. `checkConnection` already passed `invalid_token`; a 403 or rate limit there is still shown as unreachable. |
| A-10 | fixed | d9a8483 | `src/adapters/anthropic/index.test.ts` "A-10 ..." (three) and the tightened AC-5.2 test | The key is asserted as `Authorization: Bearer`, with no `x-api-key`; an environment `ANTHROPIC_AUTH_TOKEN`, key or base URL cannot replace it. `ANTHROPIC_CUSTOM_HEADERS` and `ANTHROPIC_LOG` are still read by the SDK. |
| A-11 | partly fixed | 83be6c9 | `routes.test.tsx` "A-11 ...", `test/helpers/app.test.ts` "A-11 ..." | The fake nonce is bound to its PKCE challenge, the fake checks the verifier is the S256 of the challenge, and the fake authenticator refuses inactive people. Not done: dead code in the directory fake, and the real certificate-fetch path of the sign-in adapter. |
| A-12 | partly fixed | 00e9af8 | `src/main.test.ts` "B-6 ..." | The start-up error line is redacted. Not fixed: raw JSON `401` for a "Sign out" press on an expired session (changing the gate would change the sweep's 401 rule), the redundant `ensureFirstAdmin` call (harmless), the one-login-cookie-per-browser note. |
| B-1 | fixed | 2d5de5b | `src/db/db.test.ts` "B-1 ..." (two) | The reviewer's rebuild of `people` keeps links, sessions, attempts and history actors. |
| B-2 | fixed | 027a7d5 | same as A-5 | |
| B-3 | fixed | 729b717 | `home.test.tsx` "AC-8.8 / B-3 ..." and `test/integration/control-centre.test.ts` "AC-8.8 / B-3 ..." | Sync and async nested failures. |
| B-4 | fixed | d235e74 | `src/db/backup.test.ts` "B-4 ..." (three) | Also refuses a backup made by a newer version. |
| B-5 | fixed | d3ef091 | `test/integration/readme-boot.test.ts` "B-5 ..." and `traceability-checker.test.ts` "B-5 ..." | `buildPorts` is exported and used by `run()`. AC-1.1 is reported PARTIAL through a marker in the spec line, not by counting strings in source. The container layer still has never run: needs Docker. |
| B-6 | fixed | 00e9af8 | `cli.test.ts`, `main.test.ts` "B-6 ...", secrets sweep (console lines) | |
| B-7 | fixed | b7b0c4a | `help.test.tsx` "B-7 ..." | |
| B-8 | fixed | b7b0c4a | `help.test.tsx` "B-8 ..." | |
| B-9 | fixed | eba9977 | `readme-boot.test.ts` still parses the example | README, `.env.example` and `docker-compose.example.yml` now agree; the key file form is recommended. |
| B-10 | fixed | fd6986b | `first-admin.test.ts` "B-10 ..." | |
| B-11 | fixed | eb1134e | `src/modules/settings/times.test.tsx` | |
| B-12 | fixed | e808d6e | `settings.test.ts` "B-12 ..." and the extended AC-6.5 validation test | Names must be `UTC` or contain `/`. |
| B-13 | fixed | eb1134e | `status.test.ts` "B-13 ..." | A failure after a crash is still shown with the attempt time. |
| B-14 | partly fixed | 2d5de5b | `db.test.ts` "B-14 ..." (two) | Checksums stored and checked. Not done: a warning for a lower-numbered file added later (it is still applied, as an existing test requires). |
| B-15 | fixed | d235e74 | `backup.test.ts` "B-15 ..." | |
| B-16 | fixed | ce862ac | both sweeps "B-16 ..." | |
| B-17 | fixed | e808d6e | `settings/routes.test.tsx` "B-17 ..." | |
| B-18 | fixed for `check-config` only | 2b3fcd6 | `cli.test.ts` "B-18 ...", `config.test.ts` "B-18 ..." | See rulings. Only plain variables are checked, not `_FILE` contents. |
| B-19 | not fixed | n/a | n/a | Needs the current digest from the registry; no network here. |
| B-20 | fixed | eba9977 | n/a (documentation) | |
| B-21 | fixed | eba9977 | n/a (documentation) | |

Builders' notes: the People page notice after Sync now is fixed in 16d15c5 (`directory-sync/routes.test.ts`), and the `discord.message` history kind
in bd56e43 (`messaging.test.ts`, `history.test.ts`).

Traceability items the reviewers raised: AC-1.1 (B-5) and AC-8.8 (B-3) are addressed above. AC-1.5 (restart during a sync is proved by a rollback test) is unchanged. The weak
AC-6.9 sweep test is unchanged; the stronger settings test carries the criterion.

## Spec wording changed

- AC-1.1: the line now ends with `[container layer: needs Docker]`, which the checker reads.
- AC-1.2: notes the 32-character session secret and the 5 to 1440 minute interval.
- AC-1.3: notes that restore refuses a file that is not an Open Org backup and a backup from a newer version.

## Behaviour a person would notice

- Link Discord now shows a "Continue to Discord" page before Discord.
- A person whose email is renamed in Workspace is signed out once at the next sync and signs in again.
- The first Admin is deactivated by a sync like anyone else; the start-up grant (D-14) is the recovery path.
- Sync interval and session secret are validated; an install with `OPEN_ORG_SYNC_INTERVAL_MINUTES` over 1440 or a short session secret will not start.
- Restore refuses a wrong file; People shows a notice after Sync now; times follow the configured time zone; the Google test button is labelled "Sync now (tests the key)".
