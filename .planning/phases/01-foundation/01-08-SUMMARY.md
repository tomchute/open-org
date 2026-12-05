---
phase: 01-foundation
plan: 08
subsystem: status-and-proofs
tags: [status-panel, sweeps, traceability, asvs]
requires: [01-01, 01-02, 01-03, 01-04, 01-05, 01-06, 01-07]
provides:
  - Status module (id status, order 50): Admin-only Status panel (order 10), GET /api/status, POST /status/check
  - Whole-system sweeps over the run-time route table (sign-in gate, CSRF, role matrix, security headers, secrets)
  - Control Centre journey tests (AC-8.1, 8.7, 6.2, 8.8, 9.5, render guard)
  - Traceability checker (scripts/check-traceability.mjs)
affects: [plan 09, later phases that add routes or panels]
requirements-completed: [CC-01, FOUND-02, FOUND-06, FOUND-07]
completed: 2026-12-05
---

# Phase 1 Plan 08: Status panel, sweeps, traceability Summary

**The Status panel reads stored facts only; the sweeps build the real application with every module and the real authenticator, read `hono.routes` at run time and fail on any route the expectation table does not name.**

## Task commits

1. Task 1 status service, panel, routes: `57f19a1`
2. Task 2 sweeps and Control Centre journey: `3710723`
3. Task 3 traceability checker: see `git log` (third `feat(phase-1)` commit)

## What was built

- `src/modules/status/status.ts`: `buildStatus({ db, config, clock })` (database only), plus `formatTime(iso, tz)` and `statusTimeZone(db)`.
- `panel.tsx` (`statusPanel`, roles `["admin"]`, order 10), `routes.ts` (`GET /api/status`, `POST /status/check` runs `checkDiscord` then `runClaudeCheck`, each in its own try/catch, then 303 to `/`), `index.ts` (module order 50).
- `test/integration/routes-sweep.test.ts`: expectation table `EXPECTED` (`public`, `signed-in`, `admin`) keyed by `METHOD pattern`; a registered route missing from it fails, and a table entry for an unregistered route fails. Walk filter: methods GET, POST, PUT, PATCH, DELETE; no `*`; deduped. Sweeps: signed-out gate (AC-2.7), role matrix per route and per role, panels per registered panel from the panel registry, CSRF (two assertions per state-changing route), security headers on every response of every actor. `KNOWN_DEFECTS` is empty.
- `test/integration/secrets-sweep.test.ts`: wraps `app.fetch` so every response of the whole file (journey, forced failures from each fake including raw error messages that carry sentinels, every route as every actor) is recorded; searches body, every header and redirect, and every log line for each sentinel raw, URL-encoded and JSON-escaped. A planted-secret test proves the search can find one.
- `test/integration/control-centre.test.ts`, `traceability-checker.test.ts`, fixtures under `test/fixtures/traceability/`.
- `scripts/check-traceability.mjs`: `checkTraceability(spec, report)` and `acceptanceIds(spec)`; CLI runs vitest itself when no `--report`.

## Deviations

1. Status line text: a `not_set_up` line shows "Not set up" and the stored message in a muted suffix (for example "No Discord server set"); `connected` shows "Connected"; `problem` shows "Problem: <reason>".
2. Extra exports in `status.ts` (`formatTime`, `statusTimeZone`, `Line`, `StatusView`); times render as `YYYY-MM-DD HH:mm (<zone>)`, falling back to UTC for an invalid zone.
3. The routes sweep treats `GET /auth/google/callback` as public (no role rule): a signed-in request with no state gets its own 403 refusal page, which is not a role refusal.
4. `buildTestApp` was given `realAuth: true` and no `modules`, as the plan says; the people were created by the fake directory sync (first Admin signs in, `/sync/run`, promote one to Board member), not by `signInAsRole`.
5. `control-centre.test.ts` registers its dummy panel with `jsx()` from `hono/jsx` because `test/**` only runs `*.test.ts`.
6. The traceability id match is `AC-n.m` at the start of a bullet line followed by a space or punctuation; a title covers it when it equals the id or starts with the id and a space.
7. The secrets sweep does not assert that no log line contains a raw error message: the app logs `unhandled error` for a port that rejects (outside the port contract), already redacted by the logger; the redaction is what the sweep proves.

## Traceability result

Run against the full suite of this worktree (plan 09 not merged): 77 covered, 2 missing: AC-1.3 and AC-1.6, both restore tests owned by plan 09 (`test/integration/restore.test.ts`). No AC-8.x, AC-2.7, AC-6.x or AC-9.5 id is missing.

## Commands that pass (no network)

`npm run typecheck`, `npm run lint`, `npx vitest run` (44 files, 606 tests).

## Notes for later phases

A new route needs one line in `EXPECTED` in `routes-sweep.test.ts` (who may use it), or the sweep fails and names it. A new panel is covered automatically from the panel registry.
