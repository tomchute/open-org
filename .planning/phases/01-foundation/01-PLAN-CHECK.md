# Phase 1: Foundation — Plan Check

**Checked:** 2026-12-05, commit `086e796`, branch `claude/festive-planck-ckfoon`
**Method:** GSD plan checker (`get-shit-done/agents/gsd-plan-checker.md`), run by hand by an independent Opus checker. `gsd-sdk`, `phase-issue` and the plan-reality grep agent were not available; every check below was done by reading the files and by a small Python parse of the plan front matter (waves, `depends_on`, `files_modified`, task `<files>`).
**Plans:** `01-01` to `01-09` (all nine read in full), with `01-CONTEXT.md`, `01-SPEC.md`, `01-TRACEABILITY.md`, `ROADMAP.md` Phase 1, `PROJECT.md`, `STACK.md`.

**Result:** 2 blockers, 13 should-fix, 10 notes. Every blocker and should-fix is an edit inside an existing plan file; none needs a new plan file or a replan.

## What passed

- **Decision format.** All 20 lines in `01-CONTEXT.md` match `^- \*\*D-NN:\*\* ` exactly (bold closes right after the colon). A decision-coverage parser will see 20 decisions, not zero.
- **Decision coverage.** Every D-01 to D-20 is cited by at least one plan and honoured in its tasks. No plan contradicts one. Checked closely: D-02 (one directory scope, asserted in 07.T1 and 05.T4), D-03 (domain decided in `decision.ts` from verified claims), D-13 (no key field, no key in the database, sentinel sweeps), D-17 (`google_id` and `google_sub` stored apart), D-19 (Admin can remove but not create a Discord link), D-20 (`config.anthropic.model` undefined when unset).
- **Wave safety.** By my own parse: no two plans in one wave share a path in `files_modified`. Waves: 1 = {01}; 2 = {02, 03, 04}; 3 = {05, 06, 07}; 4 = {08, 09}. The only shared path across all plans is `STACK.md` (plan 01, wave 1, and plan 09, wave 4), and both list it. Every `depends_on` points to an earlier wave. In every plan, the union of the task `<files>` equals `files_modified`.
- **Acceptance coverage.** Every AC in the spec that is not marked removed is mapped to a named test. I checked 24 rows of `01-TRACEABILITY.md` against the plan texts: AC-1.1, 1.2, 1.5, 1.6, 2.4, 2.7, 2.10, 3.1, 3.7, 3.8, 3.9, 4.2, 4.9, 5.7, 6.2, 6.9, 6.10, 7.9, 7.10, 7.11, 8.3, 8.4, 8.5, 8.7, 9.7 and 9.9. All of them exist as titled tests in the plan and task named. The exceptions are covered by B-2, S-5, S-6 and S-7 below.
- **Roadmap success criteria.** All eight can be proved from planned tests. SC-1 is proved offline by `readme-boot` plus the container smoke test in CI, once B-1 is fixed. SC-6 is proved by `restore.test.ts`, once S-6 is fixed.
- **No live credentials.** No test needs Google, Discord or Anthropic access. Adapters are tested against loopback servers on `127.0.0.1` or injected clients. Plan 01 is the only plan that runs `npm install`, and it checks each version with `npm view` first.
- **Unverified external behaviour is behind ports.** Directory fields and paging live in `adapters/google/directory.ts`. Discord error codes live in `mapDiscordError`. The Anthropic error mapping lives in its adapter. The model ID comes from config. Every unverified item appears in the spec's "Live checks only the owner can do" list. `claude-sonnet-5-5` is a valid current model ID.
- **No string-count checks.** No acceptance step counts occurrences of a string in a file. The two review-by-reading steps (09.T3 README and 01.T6 STACK.md) say outright that they do not count.

## Blockers

### B-1 — Plan 01, Task 1: the compiled output layout does not match the paths every later plan relies on
`tsconfig.json` sets `rootDir: .` and `include` covers both `src` and `test`, so `tsc` writes `dist/src/main.js`, `dist/src/db/migrate.js` and also `dist/test/...`. But:
- `start` and the Dockerfile `CMD` run `node dist/main.js`, and the CLI is `node dist/cli.js`;
- `copy-assets.mjs` copies migrations to `dist/db/migrations/` and static files to `dist/web/static/`;
- `defaultMigrationsDir()` looks for migrations next to the compiled file.

The container would fail to start, or would run with no migrations or static files. No offline test catches this, because every test runs from `src`. The mismatch only shows up in plan 09 or in CI. By then the fix touches files that plan 01 owns and that later plans must not edit.

**Change (plan 01, Task 1):**
- Add `tsconfig.build.json` to the task `<files>` and to `files_modified`. It should set `rootDir: "src"`, `outDir: "dist"`, `include: ["src"]` and `exclude: ["src/**/*.test.ts", "src/**/*.test.tsx"]`.
- Set `build` to `tsc -p tsconfig.build.json && node scripts/copy-assets.mjs`.
- Keep `tsconfig.json` for `typecheck` with `noEmit: true` over `src` and `test`.
- Add this acceptance criterion: "after `npm run build`, `dist/main.js` exists once plan 09 lands (for now `dist/web/app.js` exists), `dist/db/migrations/0001_core.sql` sits beside `dist/db/migrate.js`, and `dist/` contains no `*.test.js` and no `test/` directory".

### B-2 — Plan 09, Task 4: the AC-1.6 journey leaves out the test message, so the test title claims more than the test does
The AC-1.6 test title says "after sign-in, sync, link, test message and Claude test". The `restore.test.ts` action lists sign-in, sync, Discord link, adding a link, time zone and the Claude test, but no test message. The spec's AC-1.6 requires the test message. The activity log row the test message writes is exactly the place where a careless implementation would store detail.

**Change (plan 09, Task 4 action):** after "link one fake Discord account", add "send the Admin test message to that person through `POST /settings/discord/test-message`". Also add the first-Admin email to the 5 fake directory users: "the fake directory's 5 people include the first-Admin email". Without that, the Admin record has no directory ID, is never deactivated for being absent, and `GET /api/people` returns 6 people, not the 5 the AC names.

## Should-fix

| # | Plan.Task | Finding | Exact change |
|---|---|---|---|
| S-1 | 01.T5 and all module plans | `buildTestApp()` with no `modules` discovers every module under `src/modules`. A wave-2 or wave-3 test written in a worktree that holds only its own module will change behaviour once siblings merge. Example: plan 04's AC-8.1 exact-panel assertions break when plan 08 adds the Status panel. Each plan forbids editing the others' tests. | In plan 01's conventions, add item 8: "Module tests in plans 02 to 07 pass `modules: [<own module>, ...the modules they need, named explicitly>]` to `buildTestApp`. Only the whole-system tests in `test/integration/` (plans 08 and 09) rely on discovery." Plans 05, 06 and 07 already say which modules they combine; make it explicit in each Task's action. |
| S-2 | 05.T2 | `decideSignIn` step 3 says "find the person by verified primary email among all records; if inactive: refuse". After AC-3.3 (email reuse) an email can sit on one active record and one or more inactive ones. A builder who picks the first match will lock out the active person. | Replace step 3 with: "look up the active record with this email (`findByEmail(db, email, { activeOnly: true })`). If none, look for an inactive one: found means refuse `inactive`; not found means go to step 4." Add a test: `AC-2.5 an email held by an inactive old record and an active new record signs in as the active one`. |
| S-3 | 05.T2 (security) | `hd` is never checked. An unmanaged consumer Google account whose email is on the Workspace domain carries no `hd`. The registry email match limits the damage, but the first-Admin path is open before the first sync. D-03 says the domain is verified from the ID token. | Add step (2b): "`claims.hd` must equal `config.workspaceDomain` (case-insensitive); missing `hd` is refused `domain`". This stays one line in `decision.ts`, so a wrong live assumption is a one-file fix. It is already on the owner's live checklist. Add an AC-2.3 test case: verified in-domain email with no `hd` is refused. |
| S-4 | 06.T1 | `@discordjs/rest` retries 5xx responses (3 times by default) and waits on 429s. AC-4.7 allows at most one retry without an Admin press, and the test sends a DM. The plan says "one attempt, no retry" but does not set the option, and its only retry test uses a 403 (50007), which is never retried. | Action: "construct `new REST({ version: "10", retries: 0, timeout: 15000, api: apiBase })`; for 429 do not wait: map it to `unreachable`". Acceptance: add `sendDirectMessage against a loopback server answering 500 makes exactly one message request and returns unreachable`. |
| S-5 | 08.T3 and 05.T2, 07.T3 | The traceability checker credits only the id that begins a title. `AC-6.4 and AC-3.9 ...` (05.T2) does not credit AC-3.9. AC-3.9 then counts as covered only by 07.T3's deactivation test, which does not prove the re-grant. | Change the 05.T2 test to two titles: `AC-3.9 with no active Admin, ensureFirstAdmin grants Admin to the active first-Admin person` and `AC-6.4 ... returns no_active_admin when that person is inactive`. Rename 07.T3's test to `AC-2.5 a person deactivated by a sync has no session afterwards` plus a separate `AC-3.9 a sync can leave no active Admin`. Add a rule to plan 01's conventions item 2: one AC id per title prefix. |
| S-6 | 07.T2 / 07.T3 | AC-3.1 says "returned over several pages", but its test feeds `reconcile` a 250-user array directly. Paging into a sync is never tested under AC-3.1. | Add to 07.T3: `AC-3.1 runSync over a fake directory of 250 users with page size 100 creates 250 records, and a second run changes nothing`. |
| S-7 | 08.T2 | The CSRF sweep sends one request "without the token and with a cross-origin Origin". A route that checks only Origin passes, and so does one that checks only the token. | Split it into two assertions per route: same-origin with no token is 403, and a valid token with a cross-origin `Origin` is 403. |
| S-8 | 08.T2 | The sweeps enumerate `hono.routes`. That list also holds middleware entries (`ALL /*`) and one entry per handler, so a route with `requireRole` appears twice. `SELF_AND_SHARED` mixes concrete paths (`/panels/links`) with patterns (`/help/:slug`), but the table holds `/panels/:id`. | Action: "keep only methods GET, POST, PUT, PATCH, DELETE; drop paths containing `*`; dedupe by method and path. `SELF_AND_SHARED` is a list of route patterns. `/panels/:id` is filled with `status` for the role matrix (403 expected) and with `links` and `help` for the shared check." Also add: "signed-out requests carrying `x-test-actor: admin:1` are still 302 or 401", which proves the test authenticator cannot reach production wiring. |
| S-9 | 09.T1 | The restore "in use" check (`BEGIN EXCLUSIVE` with a 1 s timeout) succeeds against an idle running instance, because WAL readers and an idle open connection do not block it. A restore run while the container is up swaps the file under the live process, which keeps writing to the moved-aside copy. Data is lost without warning. The test only passes because it holds an open transaction. | Either (a) keep the check, rename the test `refuses while another connection holds a write transaction`, and have `restore` print "Make sure Open Org is stopped" with the README saying the same (the cheapest option), or (b) have `main.ts` write `<dataDir>/openorg.lock` (pid, start time, heartbeat every 30 s) and have restore refuse when the heartbeat is under 90 s old. Recommend (a) at this volume. |
| S-10 | 01.T5 | Task 5 holds 24 files (the whole web shell, middleware, views, OAuth attempts and test helpers). With plan 01's 56 files overall, this is too much for one mid-tier build session (see "Plan 01 size" below). | Split Task 5 into 5a (types, module, loader, panels, app, health, middleware and their tests) and 5b (respond, oauth-attempts, views, static, `test/helpers/app.ts`, fixtures). Add a `<checkpoint>`, or an instruction to the executor, to commit and write an interim SUMMARY after Task 3. |
| S-11 | 02.T2 / 06.T3 | AC-7.11 covers every create of a linked account, but `linkDiscord(db, {...}, now)` takes no actor and records no history. 06.T3 says "record history through the registry service", but no test proves it. | 06.T3 acceptance: add `AC-7.11 completing a Discord link records link.added with the person as actor`. |
| S-12 | Phase close-out (no plan) | CLAUDE.md requires `docs/owner/phases/01-foundation.md` to stay current, and the spec says the live-check results go there. Plan 09 forbids touching it, and no other plan owns it. Its "Status" still says "Not yet specced". | Name the orchestrator's close-out step as the owner of this page: copy the spec's live checklist into it and update Status and Safeguards. Record that in `01-09-PLAN.md`'s success criteria ("owner page updated by the orchestrator at close-out, not by this plan"). |
| S-13 | 01 conventions item 6, 09.T3 | `OPEN_ORG_TRUST_PROXY` has no reader. No plan reads forwarded headers: redirect URIs and the CSRF Origin check both use `baseUrl`. A setting that does nothing, but which the README documents as a security switch, will mislead. | Delete the variable from conventions item 6, from `Config`, from `.env.example` and from the README. The README says "the app builds every URL from `OPEN_ORG_BASE_URL` and ignores forwarded headers". This also cuts T-09-06. |

## Notes

1. **Plan 01, conventions 5 (migrations).** Using per-plan number blocks with `user_version` means a file numbered below the current version is skipped on an existing database (merge plan 03's 0200, then plan 02's 0150). That is harmless while every database is fresh, as in Phase 1. Before Phase 2, switch to a `schema_migrations` table or keep numbers strictly increasing per merge.
2. **Plan 04, Tasks 2 and 3** extend `index.ts`, which only Task 1 lists in its `<files>`. This is fine at plan level. Add `src/modules/control-centre/index.ts` to the `<files>` of Tasks 2 and 3 for the executor's benefit.
3. **ESLint `no-console` in `src`.** Plan 09's `main.ts` and `cli.ts` tails need output. Tell them to use `process.stdout.write` and `process.stderr.write` in the `io` object, or add an eslint override for those two files in plan 01's config.
4. **Security headers (01.T5).** Add `Strict-Transport-Security: max-age=31536000` when `baseUrl` is `https:`. This is ASVS L1 14.4.5. The reverse proxy can also set it, but the app should not rely on that.
5. **AC-1.5** is proved by an exception thrown inside the transaction plus `integrity_check`, not by killing a process. That is acceptable given SQLite's atomic commit. Say so in the 07 SUMMARY.
6. **AC-1.1 `/healthz` test location.** The traceability table says `middleware.test.ts`, but 01.T5 does not say which file. Either is fine. The checker reads test titles, not files.
7. **`decideSignIn` is described as "pure", but it writes** (`insertPerson`, `attachSubject`, `grantAdmin`). Reword it to "a single policy function" so a builder does not try to make it side-effect free.
8. **Plan 09 CI** runs `node scripts/check-traceability.mjs`, which plan 08 (same wave) writes. This is fine once both merge, but plan 09's builder cannot run the CI file locally. Say so in its SUMMARY.
9. **Anthropic test call.** `max_tokens: 1` against `claude-sonnet-5-5`, which has adaptive thinking on by default, should still return 200 with a `max_tokens` stop. This is untested live and is already the item "the configured model ID answers a one-token call" on the owner's checklist. The adapter must also send no `temperature` (API version 2026-10-21 refuses it).
10. **Main's system Clock.** `src/ports/clock.ts` holds types only, and plan 09 builds "a system Clock" with no named file. Say "implement `systemClock` inline in `src/main.ts`" so nobody edits `src/ports`.

## Plan 01 size

Plan 01 has 56 paths (the planner said 54) in six tasks, and Task 5 alone has 24. A mid-tier builder with no other context will run out of attention before Task 5's middleware and test helpers, and every later plan depends on those. It **should be split**. A new plan file in wave 1.5 would push every later wave back by one and needs a replan under `/pre-execute`'s "no new plan files" rule. So split inside the file instead:

- **Session A:** Tasks 1, 2 and 3 (toolchain, config and logger, database), then commit and write an interim summary.
- **Session B:** Tasks 4, 5a, 5b and 6 (ports and fakes, web shell, middleware and helpers, STACK.md), run by a fresh builder that reads the interim summary.

Wave rules do not change: it is still one plan in wave 1 that owns every shared file, and plans 02 to 04 start only after Session B merges.

## Things to file as issues (not created here)

- S-12 owner page ownership at close-out (`phase-1`, `P2`, `decision` not needed; orchestrator task).
- Note 1 migration bookkeeping before Phase 2 (`tech-debt`, `P3`, `stack:sqlite`).
- S-9 if option (b) is wanted later (`backlog`, `P4`).

## Edits applied (2026-12-05)

Applied by hand inside the existing plan files; no new plan file, no application code. Orchestrator decision D-21 (restore does not detect a running instance) is recorded in `01-CONTEXT.md`.

| Id | Result | Where |
|---|---|---|
| B-1 | applied | 01.T1 (`tsconfig.build.json`, `build` script, layout check in `scripts/copy-assets.mjs`, acceptance on `dist/`), frontmatter, must_haves. The `dist/` check lives in the existing `copy-assets.mjs`, so no new file |
| B-2 | applied | 09.T4 action (test message through `POST /settings/discord/test-message`; first Admin among the 5, "5 not 6"); spec AC-1.3 |
| S-1 | applied | 01 conventions item 8; explicit `modules: [...]` in 02.T3/T4, 03.T4, 04.T1, 05.T4, 06.T3/T4, 07.T3. No guard in `buildTestApp`; convention only |
| S-2 | applied | 05.T2 step 3 (active-record-first) and test `AC-2.5 an email held by an inactive old record...` |
| S-3 | applied | 05.T2 step 2b, AC-2.3 test cases, sign-in helper sets `hd` by default; spec AC-2.3 and live checklist |
| S-4 | applied | 06.T1 (`retries: 0`, timeout, no wait on 429, `mapDiscordError`, 500 test under `AC-4.7`) |
| S-5 | applied | 01 conventions item 2; 05.T2 split into `AC-3.9` and `AC-6.4` titles; 07.T3 split into `AC-2.5` and `AC-3.9`; 03.T4 title with two ids also split (same rule). 08.T3: no change needed |
| S-6 | applied | 07.T3 `AC-3.1 runSync over a fake directory of 250 users...` |
| S-7 | applied | 08.T2 CSRF split into two assertions per route |
| S-8 | applied | 08.T2 filtered route list, `SELF_AND_SHARED` as patterns, `/panels/:id` filled twice, `x-test-actor` test |
| S-9 | applied, going further than option (a) | 09.T1: per D-21 the `BEGIN EXCLUSIVE` check is removed altogether (it would be a form of detection); the CLI prints "Make sure Open Org is stopped before restoring."; test `refuses while another connection holds...` replaced by a warning test; README instruction; T-09-04 reworded; spec AC-1.3 |
| S-10 | applied | 01 split into Session A (Tasks 1-3, interim summary) and Session B (Tasks 4, 5a, 5b, 6); 57 files (19 + 38) after adding `tsconfig.build.json`; boundary heading `SESSION A ENDS HERE`. The two fixture module files sit in 5a, not 5b, because 5a's `loader.test.ts` and `app.test.ts` import them |
| S-11 | applied | 02.T2 (`linkDiscord` records `link.added`, test) and 06.T3 test `AC-7.11 completing a Discord link...` |
| S-12 | applied | 09 success criteria (orchestrator updates the owner page at close-out); spec Boundaries |
| S-13 | applied | `OPEN_ORG_TRUST_PROXY` and `trustProxy` removed from 01 conventions 6 and 01.T2; 09.T3 README text; T-09-06 and its boundary row replaced. `.env.example` is built from conventions item 6, so it follows |
| Note 1 | applied (fixed now, not deferred) | 01 conventions 5 and 01.T3: `schema_migrations` keyed on file name, applied in name order, per-plan number blocks kept; 02.T2 AC-7.10 test compares `schema_migrations` rows |
| Note 2 | applied | 04.T2 and T3 `<files>` list `index.ts` |
| Note 3 | applied | 09 interface comment: io backed by `process.stdout.write` and `process.stderr.write` |
| Note 4 | applied | 01.T5a HSTS and test |
| Note 5 | applied | 07 output line |
| Note 6 | applied | `/healthz` test in `src/web/app.test.ts`; traceability updated |
| Note 7 | applied | 05 artifacts and Task 2 wording |
| Note 8 | applied | 09 output line |
| Note 9 | applied | 03.T2 (no `temperature`; live check) |
| Note 10 | applied | 09.T2 `systemClock` inline in `src/main.ts` |

`01-TRACEABILITY.md` and `01-SPEC.md` were updated where a test or AC text changed.
