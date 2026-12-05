# Hand-off: v1.0 orchestration

Orchestrator's running record (estate `docs/ORCHESTRATION.md` §3). Read the last STATE block
before acting after a compaction. Kept in the repo because the cloud container is ephemeral;
commits that touch only this file never make a review stale.

Standing facts for this run:

- Cloud session: work and pushes go to branch `claude/festive-planck-ckfoon` only. `main` does
  not exist yet, so no PR can be opened until the owner creates it or says where to merge.
- The estate's `bin/` tools (`gate-check`, `phase-issue`, `owner-view`) use `gh` commands this
  container refuses. Issues are filed through `gh api`; gate verdicts are written by the
  reviewing agent as `{PRE,POST}-EXECUTE.verdict.json` in the phase directory, unverified by
  `gate-check` until run on the owner's machine.
- GSD templates and workflows are read from `/home/user/tomchute/get-shit-done/get-shit-done/`;
  estate rules from `/home/user/tc-claude-estate/`.
- No live Google, Discord or Anthropic credentials here. Builds are proved by tests against
  fakes; live checks are parked for the owner.
- Models: Sonnet for specs, plans, builds, fixers; Opus for plan check, code review,
  sense-check and post-execute.

## STATE 2026-12-05 (1) — run started

- Owner (verbatim): "Ok get going, use the orchestration rules in Claude estate".
  My reading: start Phase 1 (Foundation) through the full chain; plan ahead where independent.
- Running: Phase 1 research (Sonnet) and Phase 1 spec (Sonnet), in parallel, files only.
- Next: owner decisions #41 (Google access) and #40 (approval of scheduled messages), then
  plan → plan check (Opus) → pre-execute → builds in worktrees under `/home/user/worktrees/`.
- Waiting on owner: #41, #40.
- Worktrees: none.

## Morning list

(empty)

## STATE 2026-12-05 (2) — owner decisions

- #41 answered (verbatim option): "Admin grants once for everyone". Recorded as KD-15. My reading: service account with domain-wide delegation, read-only scopes, minimum per phase.
- #40 answered (verbatim option): "Routine goes automatically (Recommended)". Recorded as KD-16.
- Running: Phase 1 research and spec (Sonnet). Both were briefed before #41 was answered; reconcile through 01-CONTEXT.md and the planner brief.
- Next: 01-CONTEXT.md, plan, plan check (Opus).
- Waiting on owner: nothing.

## STATE 2026-12-05 (3) — Phase 1 spec and research back

- Phase 1 spec (75 acceptance criteria) and research written. Research could not reach Google or Discord documentation from this network: those behaviours are marked unverified and go on the owner's live checklist (D-16).
- Orchestrator decisions D-13..D-20 added to 01-CONTEXT.md (secrets from the environment, stack as researched, sync and linking rules). These are mine, not the owner's; he was told the product-facing ones in chat and has not objected.
- Running: Phase 1 planner (Sonnet: amends spec to D-01..D-20, writes plans); Phase 2 spec (Sonnet, writes only in `02-daily-brief/`).
- Next: Phase 1 plan check + sense-check (Opus) → pre-execute verdict → wave-1 build in a worktree under `/home/user/worktrees/`.
- Waiting on owner: nothing.

## STATE 2026-12-05 (4) — Phase 2 spec back

- 02-SPEC.md written (9 requirements, 70 acceptance criteria). Spike filed for how assigned Doc comments are read and with which Drive permission; full Drive read would be an owner decision.
- Phase 2 owner questions are parked until Phase 2 is planned (see Morning list). Phase 2 planning does not start until Phase 1 wave 1 exists.
- Running: Phase 1 planner (Sonnet).

### Morning list additions (Phase 2, ask one at a time when Phase 2 planning starts)

1. Document to-dos need a Drive permission; if only full Drive read works, accept it or drop document to-dos? (after the spike)
2. Time zone and working days: one setting for the organisation, or per person? (spec recommends organisation-wide)
3. A day with nothing on: send a short "nothing today" line, or no message? (recommends a short line)
4. How long to keep sent brief text (recommends 30 days) and delivery log rows (13 months).
5. Admin pause: all briefs, plus a per-person hold? (recommends both)

## STATE 2026-12-05 (5) — Phase 1 planned

- Plans 01-01..01-09 written in 4 waves (wave 1: 01; wave 2: 02, 03, 04; wave 3: 05, 06, 07; wave 4: 08, 09), with 01-TRACEABILITY.md. Spec amended to D-01..D-20 (79 live acceptance criteria). Committed at 086e796.
- FOUND-05 and FOUND-06 reworded (requirements file and issues #5, #6) to match D-13, D-14.
- Running: plan check + /pre-execute incl. sense-check (Opus), reviewing 086e796. Writes 01-PLAN-CHECK.md, 01-PRE-EXECUTE.md, PRE-EXECUTE.verdict.json (by hand, no gate-check).
- Next: apply plan-check edits (Sonnet), then build wave 1 in `/home/user/worktrees/p1-01` on a branch off `claude/festive-planck-ckfoon`, merged back locally. No build starts without a passing pre-execute verdict.
- Waiting on owner: nothing.

## STATE 2026-12-05 (6) — pre-execute passed with edits; build starting

- Plan check + /pre-execute (Opus) on 086e796: PROCEED-WITH-EDITS (2 blockers, 13 should-fix, 10 notes). All applied by a Sonnet reviser; record at the end of 01-PLAN-CHECK.md. D-21 added (restore does not detect a running instance; orchestrator's call). Migrations now tracked by file name in `schema_migrations`.
- Verdict file written by hand (no gate-check). Report renamed to PRE-EXECUTE-REVIEW.md as gate-check expects.
- Issue #65 filed: close-out must update the owner view (no plan owns it).
- Running: plan 01 Session A (Tasks 1-3), Sonnet, worktree `/home/user/worktrees/p1-01`, branch `feat/phase-1-plan-01` (local only; merged into `claude/festive-planck-ckfoon` here, since only that branch may be pushed).
- Next: plan 01 Session B in the same worktree → merge → wave 2 (plans 02, 03, 04) in three worktrees sharing node_modules by symlink (no npm install there).
- Do not remove: `/home/user/worktrees/p1-01` until plan 01 is merged.

## STATE 2026-12-05 (7) — wave 1 merged, wave 2 building

- Plan 01 (skeleton) built in two Sonnet sessions, fast-forward merged into `claude/festive-planck-ckfoon` at d5ab41e and pushed. In the main checkout: 58 tests pass (12 files); builder reported typecheck, lint and build green. Deviations in 01-01-SUMMARY.md (TypeScript 6.0.3 because typescript-eslint needs <6.1; own static-file handler; others minor).
- Running (3 Sonnet builders, parallel): plan 02 in `/home/user/worktrees/p1-02`, plan 03 in `p1-03`, plan 04 in `p1-04`, branches `feat/phase-1-plan-0N`, each with `node_modules` symlinked to `/home/user/open-org/node_modules` (no install or build in worktrees).
- Next: merge 02, 03, 04 into the working branch (no shared files expected), run the full suite once here, push, then wave 3 (plans 05, 06, 07) the same way, then wave 4 (08, 09). After wave 4: code review (Opus) → fixer → close-out (owner view, #65) → /post-execute (Opus).
- Not parallel and why: waves are sequential by dependency; nothing else is independent (Phase 2 planning waits on spike #64 and owner questions).
- Do not remove: worktrees p1-02, p1-03, p1-04 until merged. p1-01 can go.
- Waiting on owner: nothing.

## STATE 2026-12-05 (8) — wave 2 merged, wave 3 building

- Plans 02, 03, 04 merged (no conflicts) at 37345da and pushed. Main checkout: typecheck and lint clean, 147 tests pass (25 files).
- For code review: plan 03's Anthropic adapter test accepts the key as either `x-api-key` or `Authorization: Bearer`; check the adapter passes the key through the right SDK option.
- Running (3 Sonnet builders, parallel): plan 05 sign-in (`/home/user/worktrees/p1-05`), plan 06 Discord (`p1-06`), plan 07 directory sync (`p1-07`), branches `feat/phase-1-plan-0N`, node_modules symlinked.
- Next: merge wave 3, full suite, push; wave 4 (plans 08, 09; 09 runs the build and the container smoke); then code review (Opus) → fixer → close-out (owner view, #65) → /post-execute (Opus).
- Do not remove: worktrees p1-05, p1-06, p1-07 until merged.
- Waiting on owner: nothing.

## STATE 2026-12-05 (9) — wave 3 merged, wave 4 building

- Plans 05, 06, 07 merged (no conflicts) at 6b93efb and pushed. Main checkout: typecheck and lint clean, 273 tests pass (39 files).
- For the fixer after code review: People page shows no notice after "Sync now" (`REGISTRY_MESSAGES` lacks `sync_ok` / `sync_failed`; plan 02's file). Plan 06 inserts its `activity_log` row directly because `HistoryKind` has no `discord.message`.
- Running (2 Sonnet builders, parallel): plan 08 status panel and whole-system sweeps (`/home/user/worktrees/p1-08`, symlinked node_modules); plan 09 main, CLI, Docker, README, CI (`p1-09`, its own `npm ci` so it may build). Docker daemon may not be running here; 09 reports plainly if the image was never built.
- Next: merge wave 4, full suite + build here, push → code review (Opus) → fixer (Sonnet) → close-out: owner view (#65), requirement issues, STATE → /post-execute (Opus).
- Do not remove: worktrees p1-08, p1-09 until merged.
- Waiting on owner: nothing.

## STATE 2026-12-05 (10) — all nine plans merged; code review running

- Plans 08, 09 merged at 30b4d8a and pushed. Main checkout: typecheck, lint and build clean; 642 tests pass (49 files); traceability checker: all 79 acceptance criteria have a passing test.
- Plan 09: built app run directly with Node answered /healthz and /login and shut down cleanly; start-up needs no network. NEVER VERIFIED: the Docker image was not built or run (no daemon here), so the Dockerfile, health check, volume ownership and the native SQLite binary on the base image are unproven. CI file never run.
- Running (2 Opus reviewers, parallel): review A (config, web shell and middleware, sign-in, Discord, directory sync, adapters) → 01-REVIEW-A.md; review B (database, registry, settings, Control Centre, status, CLI, Docker, README, CI, sweeps) → 01-REVIEW-B.md. Both reviewing 30b4d8a.
- Known items for the fixer: People page shows no notice after "Sync now"; plan 06 writes its activity row directly (no `discord.message` history kind); `.env.example` gives secrets as plain variables, to judge against D-13.
- Next: fixer (Sonnet) on the review findings → full suite → close-out (owner view #65, requirement issues, STATE) → /post-execute (Opus).
- Worktrees: none.
- Waiting on owner: nothing. For the owner later: there is no `main`, so no PR; Docker and live checks are his.

## STATE 2026-12-05 (11) — reviews back, fixer running

- Review A (92a9a65 tree at 30b4d8a): 0 critical, 2 high, 3 medium, 9 low. Review B: 0 critical, 1 high, 5 medium, 15 low. Reports 01-REVIEW-A.md, 01-REVIEW-B.md.
- Highs: A-1 Discord link form blocked by `form-action 'self'`; A-2 first-Admin sync exemption breaks later syncs; B-1 migration runner lets a table rebuild cascade-delete links and sessions.
- Running: fixer (Sonnet) in `/home/user/worktrees/p1-fix`, branch `fix/phase-1-review`, own node_modules. Fixes all high and medium, small lows; writes 01-REVIEW-FIX.md. A-3 (reassigned email before next sync) is left for an owner decision unless a narrow hardening exists.
- Next: merge fix branch, full suite + build here, push; file unfixed findings as issues; close-out (owner view #65, STATE, requirement issues commented not closed, since nothing is merged to a default branch or live); /post-execute (Opus), which also checks the fixes.
- Do not remove: worktree p1-fix until merged.
- Waiting on owner: nothing yet.

## STATE (12) 2026-12-05

- Close-out done: owner view (Phase 1 Building), ROADMAP plans, STATE.
- /post-execute (Opus, by hand, no gate-check): FIX-BEFORE-MERGE at 1e3fe6a. One medium finding S-1 (#71: anonymous flood of /auth/google/start blocked all sign-ins), one low D-1 (#72, owner view), two nits added to #70.
- S-1 fixed (signed login cookie, cap removed) and merged at 1d19bc0; 697 tests, typecheck, lint, build, traceability clean. Fix read by the orchestrator only; a second gate pass has not been run.
- Not merged: no `main`. Owner: #66 Docker, #67 CI, live checklist, #68, #69, where to merge.
- Next: Phase 2 planning, after spike #64 and the parked owner questions in the Morning list.
- Flaky: 1 of 697 failed once in 13 full runs, not identified, not reproduced (#73).
