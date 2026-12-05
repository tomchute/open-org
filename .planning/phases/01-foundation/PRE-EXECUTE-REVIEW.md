# Pre-Execute Review — Phase 1

**Plan reviewed:** `.planning/phases/01-foundation/01-01-PLAN.md` to `01-09-PLAN.md` (all nine, read in full)
**Commit reviewed:** `086e796` (branch `claude/festive-planck-ckfoon`)
**Date:** 2026-12-05
**Gates run:** sense-checker, test-driven-development, security-and-hardening (mode: default)
**Stack:** claude-api, discord, google-workspace, node, sqlite, typescript (from `gate-check profile`, run read-only from the estate checkout)
**Overall verdict:** PROCEED-WITH-EDITS

**How this run differs from the command file.** This report was produced by hand, non-interactively, by one independent Opus checker. No `gate-check pre` run produced it, and no subagents were spawned:
- The three gates were applied by this checker in sequence, not as parallel subagents. The `sense-checker` agent definition is not present in this environment, so its taxonomy and rubric were applied as `/sense-check` and `/pre-execute` describe them.
- Step 1b (the plan-reality grep gate) was done by hand. Every file the plans cite as already existing does exist: `CLAUDE.md`, `.planning/*`, `STACK.md`, `README.md`, `docs/owner/PROJECT.md`, `.github/`. Everything else is marked as created by an earlier plan. Result: PASS.
- Step 1d (related issues) was done with `gh api search/issues` in place of `phase-issue related`. Stack-tag searches (`stack:discord`, `stack:google-workspace`, `stack:sqlite`, `stack:claude-api`, `stack:typescript`) and term searches (better-sqlite3, hono, discord.js, domain-wide delegation, WAL backup, csrf) over the owner's other repositories found nothing relevant. The only `stack:node` hits are tc-claude-estate recall/watchdog issues. Search can only see repositories this session's token can read.
- `gate-check required pre --phase 1` printed `sense-checker` and `test-driven-development`. `security-and-hardening` is added because the plans implement sign-in, sessions, secrets and external integrations.
- The command names the report `PRE-EXECUTE-REVIEW.md`. The orchestrator asked for `01-PRE-EXECUTE.md`, so it is written here under that name. Loop limit: no earlier review exists, so this is round 1.

The GSD plan check that ran before this gate is in `01-PLAN-CHECK.md`. Its two blockers are tagged CONCERN in the gate taxonomy below. Both are targeted edits inside existing plan files, not violations of a core principle that need a replan. They are still mandatory before `/gsd-execute-phase`.

## Related issues in other projects
| Issue | Why it matters here |
|---|---|
| None relevant | tc-claude-estate#66 to #74 (`stack:node`) are about the estate's recall probe and watchdog, not this stack's libraries |

## Verdicts by gate
| Gate | Verdict | Headline |
|---|---|---|
| sense-checker | PROCEED-WITH-EDITS | Right-sized for one small organisation. Cut a dead proxy setting and run plan 01 in two sessions. Nothing on the core path is under-built. |
| test-driven-development | PROCEED-WITH-EDITS | Every AC has a titled test against fakes. Fix the build-layout gap no test sees, test isolation across merges, and five tests that prove less than their titles. |
| security-and-hardening | PROCEED-WITH-EDITS | ASVS L1 is mostly covered and is proved route by route. Add the `hd` check, stop Discord's built-in retries, add HSTS, and make the restore guard honest. |

## Findings detail

### sense-checker (judged against `PROJECT.md` → Delivery Posture)
Rationale: the phase builds what the spec requires and little else. The extras the planner flagged are cheap and each traces to an AC or a D-NN. The one real cost driver is plan 01's size, which is a sequencing problem, not over-build.

| # | Tag | Severity | Ref | Finding |
|---|---|---|---|---|
| 1 | GOLD-PLATING | CONCERN | 01 conventions 6; 09.T3 | `OPEN_ORG_TRUST_PROXY` has no reader. It is configuration nobody uses, and the README presents it as a security switch. *Instead:* delete it; every URL comes from `OPEN_ORG_BASE_URL`. *Trigger:* a feature that needs the client IP (for example rate limiting). |
| 2 | WRONG-ORDER | CONCERN | 01 (56 files, Task 5 = 24) | Too much for one builder, and every later plan depends on it. *Instead:* two sessions inside the same plan, Tasks 1 to 3, then 4, 5a, 5b and 6, with an interim summary. *Trigger for a separate plan file:* if Session A cannot finish green. |
| 3 | HUMAN-CAN-DO-THIS | NIT | 09.T1 restore guard | A process-detection guard for restore is more machinery than one owner who stops the container needs. *Instead:* print "Make sure Open Org is stopped" and keep the README instruction. *Trigger:* more than one operator, or a reported bad restore. |
| 4 | UNDER-BUILD | CONCERN | phase close-out | The owner page `docs/owner/phases/01-foundation.md`, which CLAUDE.md requires to stay current and which should hold the live checklist, belongs to no plan. *Instead:* the orchestrator's close-out updates it. *Trigger:* now. |
| 5 | (kept) | NIT | 02.T2 `registerTool` | The `registerTool` seam is used only by AC-7.10. It is a two-line function over a list and AC-7.10 asks for exactly this. Keep it. |
| 6 | (kept) | NIT | AC-1.6, AC-2.10, AC-6.10 | The three added ACs come from D-13 and D-17 and reuse journeys already built. They add a few test cases, not features. Keep them. |
| 7 | (kept) | NIT | 08.T3 traceability script | SC-9 names `scripts/check-traceability.mjs`. It is a few dozen lines, so keep it. Optional cut: drop the "runs vitest itself" mode and require `--report`. |

Verdict: PROCEED-WITH-EDITS.

### test-driven-development
Rationale: test-first is planned throughout, and each test title carries its AC id. The weaknesses are (a) a build path no test runs, (b) shared discovery that makes module tests depend on what else has merged, and (c) a handful of tests narrower than the AC they claim.

- **CONCERN (plan-check B-1)** — 01.T1. The `rootDir: .` output layout does not match `dist/main.js`, `dist/cli.js` or the asset copy paths. Every test runs from `src`, so nothing catches it before the container. Fix: add `tsconfig.build.json` (rootDir `src`, tests excluded) and an acceptance check on the layout of `dist/`.
- **CONCERN (B-2)** — 09.T4. The AC-1.6 journey leaves out the test message its title claims, and AC-1.3's "5 people" excludes the first Admin. Fix: add both to the action.
- **CONCERN (S-1)** — 01.T5 and plans 02 to 07. `buildTestApp()` discovers every module by default, so wave-2 and wave-3 tests change once siblings merge. Fix: module tests name their modules explicitly; only `test/integration/` uses discovery.
- **CONCERN (S-5)** — 05.T2 and 07.T3. Titles with two ids credit only the first, so the AC-3.9 re-grant is proved under AC-6.4's id. Fix: one id per title.
- **CONCERN (S-6)** — 07. AC-3.1 paging is never exercised through `runSync`. Add a 250-user, page-size-100 sync test.
- **CONCERN (S-7)** — 08.T2. The CSRF sweep combines a missing token with a foreign Origin. Split it into two assertions.
- **CONCERN (S-8)** — 08.T2. The route enumeration needs filtering (middleware entries, duplicates, patterns against paths).
- **NIT (S-11)** — 06.T3. Add an AC-7.11 test that a Discord link writes history.
- **NIT** — 01.T5. Split the 24-file task into 5a and 5b.

Verdict: PROCEED-WITH-EDITS.

### security-and-hardening (ASVS level 1)
Rationale: the plans already have server-side domain enforcement on a signature-verified ID token, state, nonce and PKCE, a state bound to a cookie, `__Host-` session cookies (HttpOnly, Secure, SameSite=Lax), keyed hashes of session IDs, role and active state re-read on every request, global CSRF (Origin plus token), a role matrix and a signed-out sweep over the run-time route table, sentinel sweeps over bodies, headers, redirects, logs, the database and backups, https-only link URLs with JSX escaping and `rel=noopener`, no `next` parameter (so no open redirect), a Discord OAuth state bound to the starting person, and a service-account key never readable through any route. Remaining gaps:

- **CONCERN (S-3)** — 05.T2. `hd` is never required. An unmanaged consumer account on the Workspace domain carries none. Require `hd === workspaceDomain` beside the email check, in `decision.ts` only.
- **CONCERN (S-2)** — 05.T2. Email lookup "among all records" can pick an inactive duplicate. Prefer the active record.
- **CONCERN (S-4)** — 06.T1. `@discordjs/rest` retries 5xx responses three times by default, which breaks AC-4.7. Set `retries: 0` and do not wait on 429. Test with a 500.
- **CONCERN (S-9)** — 09.T1. `BEGIN EXCLUSIVE` does not detect an idle running instance. Rename the test honestly and print a stop-first warning.
- **NIT** — 01.T5. Add HSTS when `baseUrl` is https.
- **NIT (S-8)** — 08.T2. Assert that a signed-out request carrying `x-test-actor` is still refused, which proves the test authenticator cannot reach production.

Verdict: PROCEED-WITH-EDITS.

## Suggested edits (PROCEED-WITH-EDITS)
Apply these before `/gsd-execute-phase`. Exact wording is in `01-PLAN-CHECK.md`. Every edit fits inside an existing plan file.

1. **01-01:** B-1 (`tsconfig.build.json`, build script, acceptance on `dist/`); S-1 (conventions item 8: explicit modules in module tests); S-5 (one AC id per title in conventions item 2); S-10 (split Task 5 into 5a and 5b, plus an interim-summary checkpoint after Task 3); S-13 (delete `OPEN_ORG_TRUST_PROXY`); note 4 (HSTS).
2. **01-05:** S-2 (active-record-first lookup and a test); S-3 (`hd` check and a test); S-5 (split the AC-6.4 and AC-3.9 title).
3. **01-06:** S-4 (`retries: 0`, 429 handling, 500 test); S-11 (AC-7.11 link-history test).
4. **01-07:** S-5 (split the AC-3.9 and AC-2.5 title); S-6 (paged AC-3.1 sync test).
5. **01-08:** S-7 (split the CSRF assertions); S-8 (filter routes, patterns list, `x-test-actor` check).
6. **01-09:** B-2 (test message in the journey; first Admin among the 5); S-9 (option a); S-13 (README and `.env.example` without the proxy variable); S-12 (state that the orchestrator updates the owner page at close-out).

## Recommendation
- PROCEED-WITH-EDITS: apply the edits above, then `/gsd-execute-phase`. No replan is needed. Run plan 01 as two builder sessions.

## Items for the owner
None of the findings conflicts with a locked decision. One choice is worth a line from the owner:
- **Restore while running (S-9).** Should a restore simply tell the person to stop Open Org first (recommended: no new code, right for one owner), or should Open Org detect a running copy and refuse (about 40 lines plus a heartbeat file)?
