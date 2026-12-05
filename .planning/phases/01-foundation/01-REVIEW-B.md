# Phase 1 review B: data, registry, settings, status, Control Centre, CLI, packaging, docs, sweeps

Reviewer B, 2026-12-05. Branch `claude/festive-planck-ckfoon`, head `30b4d8a`, diff `45d5eba..30b4d8a`.
Scope: `src/db/**`, `src/modules/{registry,settings,control-centre,status}/**`, `src/main.ts`, `src/cli.ts`,
`scripts/**`, `test/integration/**`, `Dockerfile`, compose and env examples, CI, `README.md`, `STACK.md`.

Run here: `npm run typecheck`, `npm run lint`, `npx vitest run` (49 files, 642 tests, all pass),
`node scripts/check-traceability.mjs` (79 of 79 covered), `npm run build` once, and these probes, all
outside the repository in the scratchpad: (a) `dist/main.js` started with the `.env.example` values parsed
literally (as `docker --env-file` does), real adapters, no network; (b) a table-rebuild migration through
`migrate()`; (c) `restore` of an unrelated SQLite file; (d) Node `setInterval` with the largest allowed
sync interval; (e) Hono JSX evaluation order.

Totals: 0 critical, 1 high, 5 medium, 15 low.

## Findings

### B-1 (high) The migration runner makes `PRAGMA foreign_keys = OFF` a no-op, so a standard table rebuild deletes every linked account

- **Where:** `src/db/migrate.ts:55-58`, together with `src/db/connection.ts:9` and `src/db/migrations/0001_core.sql:37,49`.
- **What is wrong:** the runner runs each file inside `db.transaction(...)`, on a connection that already has `foreign_keys = ON`. SQLite ignores `PRAGMA foreign_keys` inside a transaction. SQLite's documented way to change a column or a CHECK constraint is to create a new table, copy the rows, drop the old table and rename. Under this runner the `DROP TABLE people` does an implicit `DELETE FROM people` with foreign keys enforced. The `ON DELETE CASCADE` on `linked_accounts`, `sessions` and `oauth_attempts` then deletes those rows, and the `ON DELETE SET NULL` on `activity_log` blanks the actor and subject of every history entry.
- **Failure scenario (reproduced):** I added `0002_rebuild_people.sql` (`PRAGMA foreign_keys=OFF; CREATE TABLE people_new AS SELECT * FROM people; DROP TABLE people; ALTER TABLE people_new RENAME TO people; PRAGMA foreign_keys=ON;`) to a database holding one linked account. After `migrate()` the linked-account count went from 1 to 0, with no error. A later phase that needs to widen `people.role`'s CHECK (a new role, for example) would silently wipe the registry's Discord, WordPress and Trello links on every install, and the activity log would lose who did what. The header of `0001_core.sql` tells authors to add additive files, but a CHECK constraint cannot be changed additively.
- **Fix:** in the runner, run `PRAGMA foreign_keys = OFF` before `BEGIN` and switch it back on after `COMMIT`. Run `PRAGMA foreign_key_check` inside the transaction and roll back if it returns any row. Add a test that rebuilds `people` and asserts the links survive.

### B-2 (medium) A large `OPEN_ORG_SYNC_INTERVAL_MINUTES` turns the hourly sync into a busy loop against Google

- **Where:** `src/config/index.ts:137` (upper bound `Number.MAX_SAFE_INTEGER`); `src/modules/directory-sync/index.ts:23`; `src/main.ts:35`.
- **What is wrong:** the interval in milliseconds is passed straight to `setInterval`. Node clamps any delay above 2^31-1 ms to 1 ms.
- **Failure scenario (reproduced):** someone sets 36000 minutes (25 days) to mean "rarely". Node prints `TimeoutOverflowWarning ... set to 1`, and the timer fired 176 times in 200 ms. The in-flight guard in `runSync` stops two syncs running at once, but syncs then run back to back for ever. That hits the Directory API continuously, risks a quota or ban, and rewrites `job_runs` endlessly.
- **Fix:** cap the variable at 35791 minutes, or at a sensible 10080 (one week), in `loadConfig`, and add a test that the over-limit value is reported by name.

### B-3 (medium) Panel error isolation does not cover errors thrown while the panel is rendered, only errors thrown by `render()` itself

- **Where:** `src/modules/control-centre/home.tsx:35-44`, `:46-56`.
- **What is wrong:** `renderPanel` wraps `panel.render()` in try/catch. Hono JSX function components are evaluated lazily, when `c.html()` turns the tree into a string, after the try block has returned. I confirmed this: `jsx(C, {})` with a throwing `C` builds without error and throws only at `toString()`. So a throw inside any child component of a panel escapes the catch. The whole home page then returns 500, through `onError`. The Status panel already uses this pattern (`StatusLine`); it is only safe today because `formatTime` guards itself.
- **Failure scenario:** a Phase 2 panel reads the database inside a sub-component. When that query fails, every person's home page returns 500 instead of the placeholder AC-8.8 promises. Both AC-8.8 tests (`home.test.tsx:62`, `test/integration/control-centre.test.ts:103`) only throw from `render()` itself or from the eager `buildStatus`, so they pass anyway.
- **Fix:** inside the try, render the panel's content to a string (`await content.toString()`) and insert it with `raw()`. Add an AC-8.8 test whose panel throws from a child component.

### B-4 (medium) `restore` accepts any SQLite file, puts an empty schema in place of the live database and reports success

- **Where:** `src/db/backup.ts:225-260`; the message at `:227`.
- **What is wrong:** the only check is `PRAGMA integrity_check`. Nothing checks that the file is an Open Org database. The message "is not an Open Org database" claims a check that does not exist. After the live database is moved aside, `migrate` creates the Phase 1 tables inside whatever file was given.
- **Failure scenario (reproduced):** `restore other.db`, where `other.db` holds one unrelated table, exited 0 and printed "Restored ... Start Open Org again." The registry then held 0 people, and the real database sat in `pre-restore-<stamp>/`. An Admin who picks the wrong file, such as some other app's backup in the same folder, restarts into an empty registry. The first-Admin email then signs in and a sync recreates people without roles or links. A backup made by a newer version (with `schema_migrations` rows this version does not know) is also accepted without a warning.
- **Fix:** before touching the live files, open the staged copy and require that `schema_migrations` contains `0001_core.sql` and that the `people` table exists. Refuse, with a reason, a backup that records a migration this build does not have.

### B-5 (medium) The production wiring of `main.ts` (real adapters) has no test, yet AC-1.1 counts as covered

- **Where:** `src/main.ts:81-94`; `test/integration/readme-boot.test.ts:55`; `src/main.test.ts:66,87,...`; `scripts/check-traceability.mjs:162`.
- **What is wrong:** every call to `run()` in the suite passes `ports: makeFakes().ports`, so the branch that builds `createGoogleSignInPort`, `createGoogleDirectoryPort`, `createDiscordPort` and `createAnthropicPort` from the configuration never runs in a test. AC-1.1's layer (b), the container smoke, has never run anywhere. The traceability checker still reports AC-1.1 as covered, because layer (a) tests carry the id in their titles.
- **Evidence it works today:** I ran `node dist/main.js` with the `.env.example` values parsed literally, real adapters and no network. `/healthz` returned 200, `/` returned 302 to `/login`, `/login` returned 200 with "Sign in with Google", the start-up sync failed cleanly ("Google returned an unexpected answer."), and SIGTERM exited 0. So this is a coverage gap, not a defect found.
- **Fix:** add a `run()` test that omits `ports` (with `listen: false`) and asserts that start-up completes and the first sync fails cleanly offline. Mark AC-1.1(b) in `01-TRACEABILITY.md` as proved only by CI or the owner, until CI has run it once.

### B-6 (medium) The secrets sweep never sees start-up and CLI output, and `main.ts` prints raw error messages there

- **Where:** `src/main.ts:71`, `:111`; `src/cli.ts:73`, `:92`; `test/integration/secrets-sweep.test.ts:57`.
- **What is wrong:** `io.err(\`Open Org could not start: ${describe(err)}\`)` and the backup and restore failure lines print `err.message` straight to stderr, bypassing the redacting logger. The sweep checks HTTP responses and `t.logLines` only.
- **Failure scenario:** unconfirmed. I found no current path where an error message carries a secret. Module `start()` (Discord and Google setup in later phases) and `migrate` errors flow through this line, though. A library error that echoes a token, such as a URL with a credential, would reach `docker logs` unredacted, and no test would notice.
- **Fix:** pass these lines through `createLogger({ redact: secretValues(config) })`, or redact them with the same function. Add a sweep case that forces a `start()` failure carrying a sentinel and checks the captured stderr.

### B-7 (low) A help page says something false about unlinking Discord and describes behaviour that does not exist

- **Where:** `src/modules/control-centre/help.tsx:75-76`, `:70-72`.
- **What is wrong:** "If you want your Discord account removed from your record, ask your Admin." A person can remove their own link (AC-4.5; `/me` shows a Remove button that posts to `/me/links/discord/delete`). The same page says Open Org "records that it could not reach you, and your Admin can see that". In Phase 1 the only direct message is the Admin's test message.
- **Fix:** say "Choose My record, then Remove under Discord", and limit the direct-message paragraph to the test message.

### B-8 (low) "What Open Org stores about you" is incomplete

- **Where:** `src/modules/control-centre/help.tsx:115-121`.
- **What is wrong:** the page does not mention the Google directory ID, the sign-in subject, the change history (who changed your role or links, and when), the test-message log entries, or sign-in sessions. All of these are stored (`people.google_id`, `people.google_sub`, `activity_log`, `sessions`).
- **Fix:** add one line for each.

### B-9 (low) Secrets as plain variables, against the README's own single-mount promise

- **Where:** `.env.example:15-32`, `README.md:135-161`, `STACK.md:32`, `scripts/container-smoke.sh:71`.
- **Judgement against D-13:** D-13 permits "environment variables or `_FILE` paths", so plain variables comply. Two problems remain:
  - Plain variables are readable through `docker inspect` by anyone in the docker group, and through `/proc/1/environ`. The README warns only about the `.env` file.
  - The `_FILE` route needs a second bind mount (or Compose `secrets:`, which is also a mount). That contradicts "one data volume `/data` (the only volume), no other mount" in STACK.md and the smoke check's "exactly one mount". The README gives no worked `_FILE` example, so a stranger cannot follow it without breaking the stated posture.
- **Fix:** in the README, state that a read-only secrets mount is the one permitted exception, and add a Compose `secrets:` example for at least `GOOGLE_SERVICE_ACCOUNT_KEY_FILE`.

### B-10 (low) A fresh install logs a recovery warning on every start until the first sign-in

- **Where:** `src/modules/auth/first-admin.ts:19` (auth module, observed through `main.ts` start).
- **What is wrong:** when `dist/main.js` starts on an empty database it logs "no active admin and the first admin is not active; see the README recovery section". On a new install this is normal, not a recovery case. (The sign-in page correctly does not show the notice on an empty registry.)
- **Fix:** skip the warning when the registry holds no people.

### B-11 (low) Times are shown as raw UTC ISO strings outside the Status panel

- **Where:** `src/modules/settings/secrets-status.ts:36,46`; `src/modules/settings/routes.tsx:160`; `src/modules/registry/pages.tsx:168`.
- **What is wrong:** the spec constraint is that "Dates shown to people use the configured time zone". The Status panel uses `formatTime`; the settings index, the Claude page and a person's history do not.
- **Fix:** use `formatTime(..., getTimeZone(db))` in these places too.

### B-12 (low) Time-zone validation accepts non-IANA values, and the trim never takes effect

- **Where:** `src/modules/settings/settings.ts:24-31`, `:84`.
- **What is wrong:** `Intl.DateTimeFormat` accepts `+05:00`, `EST` and `europe/london`; all three are saved as typed. Validation runs on the untrimmed value, so `" Europe/London"` is refused, which makes the `.trim()` at save time dead code.
- **Fix:** trim first. Then accept only names in `Intl.supportedValuesOf("timeZone")`, and store the canonical form from `resolvedOptions().timeZone`.

### B-13 (low) The Google status line uses the attempt time, not the success time

- **Where:** `src/modules/status/status.ts:38-45`; `src/modules/settings/secrets-status.ts:36`.
- **What is wrong:** `recordAttempt` moves `last_attempt_at` before the outcome is known. While a sync is running, or after a crash mid-sync, the panel shows "Connected (checked <time of an unfinished attempt>)", and the settings index shows "Synced at <attempt time>".
- **Fix:** for a connected line, show `last_success_at`; show "running" when `last_attempt_at` is newer than both the success and the failure.

### B-14 (low) The migration runner does not notice an edited or out-of-order migration

- **Where:** `src/db/migrate.ts:46-60`.
- **What is wrong:** migrations are keyed by file name only. If an already-applied file is edited, existing installs ignore the edit while new installs run it, and the two schemas drift apart. If a lower-numbered file merges after a higher one has been applied, it is applied later, silently.
- **Fix:** store a sha256 of each file in `schema_migrations` and refuse to start on a mismatch. Warn when a pending file sorts before an applied one.

### B-15 (low) An interrupted restore can leave no database, and the next start silently creates an empty one

- **Where:** `src/db/backup.ts:236-246`.
- **What is wrong:** the live files are moved aside first, and the staged copy is renamed into place second. If the process is killed between the two (a narrow window), `openorg.db` does not exist. The next `docker start` then creates a new empty database without complaint.
- **Fix:** copy the live files aside (not move), then `rename(staged, live)`, which atomically replaces the live file. Remove the old `-wal` and `-shm` last.

### B-16 (low) The route sweeps skip `ALL` routes and wildcard paths without failing

- **Where:** `test/integration/routes-sweep.test.ts:83`; `test/integration/secrets-sweep.test.ts:145`.
- **What is wrong:** a later module that registers with `app.all(...)` or under `/x/*` drops out of the "every registered route has an expectation" check without any failure.
- **Fix:** fail on any route of method `ALL`, or with `*` in its path, that is not in an explicit list of middleware-only entries.

### B-17 (low) The Google "Test" button runs a full directory sync

- **Where:** `src/modules/settings/routes.tsx:29`.
- **What is wrong:** the key's "Test" posts to `/sync/run`, which can deactivate leavers and end their sessions. AC-6.9 asks for a test button, and a sync is the honest test of delegation, but the label does not say that it changes data.
- **Fix:** label it "Sync now (tests the key)".

### B-18 (low) Unedited placeholders pass validation

- **Where:** `.env.example`; `src/config/index.ts`.
- **What is wrong:** every `replace-with-...` value is accepted, so `check-config` reports "The configuration is complete." for an unedited `.env`. The resulting failures (a sync that fails with "Google returned an unexpected answer.", a Discord token rejected) are much less clear than "Missing: X".
- **Fix:** report values starting with `replace-with-` as invalid, and have the smoke script substitute its own placeholders.

### B-19 (low) The base image tag floats

- **Where:** `Dockerfile:5,14,26`.
- **What is wrong:** `node:22-bookworm-slim` has no digest, so builds are not reproducible. STACK.md acknowledges this. All three stages use the same tag, so within one build the native binary matches.
- **Fix:** pin `@sha256:...` and refresh it deliberately.

### B-20 (low) STACK.md contradicts itself and omits a module

- **Where:** `STACK.md:53-54`.
- **What is wrong:** it says "One process ... runs the Discord bot", while the Discord row says Phase 1 uses REST only and no gateway. The "Where" list omits `src/modules/status`.
- **Fix:** correct the sentence and add the module.

### B-21 (low) The README states unverified Google behaviour as fact

- **Where:** `README.md:285-286`.
- **What is wrong:** "This stops the key working at once, whoever holds it." This is unverified (D-16). Removing the delegation entry stops impersonation, but the key can still authenticate as the service account itself, and propagation may not be immediate.
- **Fix:** add "check against the current console", and say that deleting the key (step 2) is what actually disables it.

## Traceability: three criteria whose named test does not prove the criterion

1. **AC-1.1.** Layer (b), the container smoke, has never run. Layer (a) runs with fake ports, so the real adapter wiring is untested (B-5). The checker passes AC-1.1 on layer (a)'s titles alone. The checker only proves that a passing test title starts with the id; it cannot see that a criterion has two layers.
2. **AC-8.8.** Only a throw from `render()` itself is tested. The common failure, a throw inside a nested component, returns 500 (B-3).
3. **AC-1.5.** "Stopping the container during a sync" is proved by an exception inside `reconcile`'s transaction (`reconcile.test.ts:160`), not by killing a process. The proxy is reasonable for SQLite's atomicity. It does not cover `recordSuccess` running after the reconcile transaction has committed (`service.ts:118-121`), although that gap only leaves the status stale.
4. **Also weak:** the AC-6.9 test in the secrets sweep (`secrets-sweep.test.ts:214`) asserts only `/Present|Missing/`. The stronger AC-6.9 test in `src/modules/settings/routes.test.tsx:78` carries the criterion.

`KNOWN_DEFECTS` is empty because every route answers as the table expects. I read the expectation table line by line against the code and found no row that encodes a bug.

## Checked and found sound

- **Schema:**
  - `google_id` and `google_sub` are UNIQUE, and `google_id` is immutable by trigger.
  - A partial unique index on `email` for active rows, with NOCASE inherited from the column, enforces one active record per email.
  - `UNIQUE(tool, external_id)` and `UNIQUE(person_id, tool)` enforce D-05 and D-19.
  - Every external ID is TEXT; nothing deletes a person.
  - `foreign_keys = ON` is set on every connection; WAL mode is on.
  - Every multi-statement registry write runs in a transaction.
- **Migration runner:** each file and its record commit together; a failure leaves earlier files applied and names the failing file; duplicate numbers are refused.
- **Registry:**
  - Every person-scoped route except `/api/me` and `/me` is Admin only, and those two read only the caller's own record.
  - An Admin is refused a Discord create or edit with 409 (D-19), and can remove any link; a person can remove only their own Discord link.
  - Last-Admin protection holds.
  - History is written for every role and link change and shows the last 20 entries.
  - Error messages come from fixed maps; flash codes are never reflected from the request.
- **Settings:** Admin only. Secrets are shown as Present or Missing only. The Claude test reads the key from configuration only. Working-days validation is correct.
- **Status:** the panel and `/api/status` read the database only, so a page load makes no external call. "Check now" is Admin only, and its failures are swallowed and logged by check name.
- **Control Centre:**
  - Panels are filtered by role before rendering, so a hidden panel is absent from the HTML, and a direct fetch of its content returns 403.
  - Link URL validation uses the WHATWG parser and an exact `https:` match. This refuses `javascript:` with whitespace, tabs or mixed case, encoded forms, `data:`, `http:` and protocol-relative URLs, and the credentials check refuses `user:pass@`. URLs are stored normalised.
  - Labels are escaped by JSX; anchors carry `target=_blank rel="noopener noreferrer"`; the 200-link limit holds.
- **Backup:** uses SQLite's online backup into a `.partial` file, checks it with `integrity_check`, then renames it into place. Restore checks the backup before touching anything, moves the old database aside rather than deleting it, and the stop-first warning is printed before any write. Exit codes are 0, 1 and 2.
- **`main.ts`:**
  - Configuration is validated before the data directory or database is touched, and problems are named by variable, never by value.
  - `authenticator` is never passed.
  - The start-up sync is not awaited, so an unreachable Google does not block start-up (verified).
  - On SIGTERM it closes the server, then the modules, then the database, and exits 0 (verified).
- **Packaging:**
  - All three stages use the same base, so the `better-sqlite3` binary built in `deps` loads in the final image.
  - The final image contains no `.env`, no tests, no dev dependencies and no build tools.
  - It runs as `node`, and `/data` is owned by `node`.
  - `npm run build` produces exactly the layout `CMD ["node","dist/main.js"]` and `defaultMigrationsDir()` expect; `copy-assets` checks it.
  - The health check uses Node 22's built-in `fetch`.
- **Environment variables:** the 16 variables plus the `_FILE` forms are the same in `src/config`, the README table, STACK.md and `.env.example`, with none missing on either side. The README covers backup, restore, cold copy, recovery and revoking the grant. No real organisation name or domain appears.
- **CI:** every script it calls exists; Node 22; only `actions/checkout` and `actions/setup-node`. Typecheck, lint, 642 tests and the traceability check all pass here.
- **Model ID:** `claude-sonnet-5-5` is a current Anthropic model ID (checked against the Anthropic SDK reference).

## Cannot be judged without Docker or live services

- Whether `docker build` succeeds: the `better-sqlite3` prebuilt download versus a source build, and the network access this needs at build time.
- Named-volume ownership on first creation, and the bind-mount ownership fix the README gives.
- Whether `read_only: true` plus a `/tmp` tmpfs is enough at runtime.
- The `HEALTHCHECK` inside a container.
- Whether Compose's `env_file` parser takes the one-line JSON key unchanged (`docker run --env-file` takes it literally).
- `scripts/container-smoke.sh` end to end on a runner, including the `sed` renaming of the README commands.
- Every Google, Discord and Anthropic behaviour on the owner's live checklist. In particular: whether a `max_tokens: 1` call to `claude-sonnet-5-5`, which has adaptive thinking on by default, returns 200 or a 400 that would be shown as "Claude returned an unexpected answer".
