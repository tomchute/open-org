# Phase 1: Foundation — Traceability

Maps every acceptance criterion in `01-SPEC.md` (as amended for D-01 to D-20) to the plan and task that builds it and the automated test that proves it. Every test title starts with its AC-id; `node scripts/check-traceability.mjs` (plan 08, Task 3) is the gate that fails on any id below with no passing test. Everything is proved with Vitest against fakes and no network, except the container layer of AC-1.1, which runs in CI through `scripts/container-smoke.sh`.

Test locations are given as `plan.task: file` (paths relative to the repository root). "T" is the task number in that plan. Plan 01 Task 5 is split into T5a (web shell and middleware) and T5b (views, OAuth attempts and test helpers). One AC id begins each test title, so an id is credited only by tests whose titles start with it.

| AC | Built and proved in |
|---|---|
| AC-1.1 | 09.T4: `test/integration/readme-boot.test.ts` (layer a, offline, with fake ports; and, from the review fix B-5, with the real adapter factories built from the template, no network). The checker reports AC-1.1 as PARTIAL: covered by tests except the container layer, which needs Docker. Layer b (one volume, non-root, 30 s health): 09.T3 `scripts/container-smoke.sh`, CI job `container`. Supporting: 01.T5a `src/web/app.test.ts` (healthz), 05.T4 `src/modules/auth/routes.test.tsx` |
| AC-1.2 | 01.T2 `src/config/config.test.ts`; 09.T2 `src/main.test.ts`; 09.T1 `src/cli.test.ts` |
| AC-1.3 | 09.T1 `src/db/backup.test.ts`, `src/cli.test.ts`; 09.T4 `test/integration/restore.test.ts` |
| AC-1.4 | removed (D-13) |
| AC-1.5 | 07.T2 `src/modules/directory-sync/reconcile.test.ts` |
| AC-1.6 | 09.T4 `test/integration/restore.test.ts` |
| AC-2.1 | 05.T2 `src/modules/auth/decision.test.ts`; 05.T4 `src/modules/auth/routes.test.tsx` |
| AC-2.2 | 05.T2 `decision.test.ts`; 05.T4 `routes.test.tsx` |
| AC-2.3 | 05.T2 `decision.test.ts` (including no `hd`); 05.T4 `routes.test.tsx` |
| AC-2.4 | 05.T4 `routes.test.tsx` |
| AC-2.5 | 05.T1 `src/modules/auth/sessions.test.ts`; 05.T2 `decision.test.ts`; 05.T4 `routes.test.tsx`; 07.T3 `src/modules/directory-sync/service.test.ts` |
| AC-2.6 | 05.T2 `decision.test.ts`; 05.T4 `routes.test.tsx` |
| AC-2.7 | 01.T5a `src/web/app.test.ts`, `middleware.test.ts`; 01.T5b `src/web/views/layout.test.tsx` (static); 08.T2 `test/integration/routes-sweep.test.ts` (every registered route; `x-test-actor` refused signed out) |
| AC-2.8 | 05.T1 `sessions.test.ts`; 05.T4 `routes.test.tsx` |
| AC-2.9 | 05.T3 `src/adapters/google/signin.test.ts`; 05.T4 `routes.test.tsx` |
| AC-2.10 | 02.T1 `src/modules/registry/people.test.ts`; 05.T2 `decision.test.ts` |
| AC-3.1 | 07.T2 `reconcile.test.ts`; 07.T3 `service.test.ts` (250 users, page size 100, through `runSync`) |
| AC-3.2 | 07.T2 `reconcile.test.ts` |
| AC-3.3 | 01.T3 `src/db/db.test.ts` (constraint); 07.T2 `reconcile.test.ts` |
| AC-3.4 | 07.T2 `reconcile.test.ts` |
| AC-3.5 | 07.T3 `service.test.ts` |
| AC-3.6 | 07.T3 `service.test.ts` |
| AC-3.7 | 07.T3 `service.test.ts`, `src/modules/directory-sync/routes.test.ts` |
| AC-3.8 | 02.T3 `src/modules/registry/api-routes.test.ts`; 06.T2 `src/modules/discord/messaging.test.ts` |
| AC-3.9 | 05.T2 `src/modules/auth/first-admin.test.ts` (re-grant, own title); 07.T3 `service.test.ts` (a sync can leave no active Admin) |
| AC-3.10 | 07.T1 `src/adapters/google/directory.test.ts`; 07.T3 `service.test.ts` |
| AC-3.11 | 07.T2 `reconcile.test.ts` |
| AC-4.1 | 06.T1 `src/adapters/discord/index.test.ts`; 06.T3 `src/modules/discord/link-routes.test.ts` |
| AC-4.2 | 06.T3 `link-routes.test.ts` |
| AC-4.3 | 06.T3 `link-routes.test.ts` |
| AC-4.4 | 06.T3 `link-routes.test.ts` |
| AC-4.5 | 02.T2 `src/modules/registry/linked-accounts.test.ts`; 02.T3 `api-routes.test.ts`; 06.T2 `messaging.test.ts` |
| AC-4.6 | 06.T2 `messaging.test.ts`; 06.T4 `src/modules/discord/settings-routes.test.tsx` |
| AC-4.7 | 06.T1 `src/adapters/discord/index.test.ts` (one request on a 500); 06.T2 `messaging.test.ts`; 06.T4 `settings-routes.test.tsx` |
| AC-4.8 | 06.T2 `messaging.test.ts`; 06.T4 `settings-routes.test.tsx` |
| AC-4.9 | 01.T2 `src/log.test.ts`; 06.T1 `index.test.ts`; 06.T4 `settings-routes.test.tsx`; 08.T2 `test/integration/secrets-sweep.test.ts` |
| AC-5.1 | 03.T3 `src/modules/settings/claude.test.ts`; 03.T4 `src/modules/settings/routes.test.tsx` |
| AC-5.2 | 01.T2 `config.test.ts`; 03.T2 `src/adapters/anthropic/index.test.ts`; 03.T3 `claude.test.ts`; 08.T2 `secrets-sweep.test.ts` |
| AC-5.3 | 03.T4 `routes.test.tsx` |
| AC-5.4 | 03.T2 `index.test.ts`; 03.T3 `claude.test.ts`; 03.T4 `routes.test.tsx` |
| AC-5.5 | removed (D-13) |
| AC-5.6 | 03.T4 `routes.test.tsx` |
| AC-5.7 | 03.T2 `index.test.ts` |
| AC-5.8 | 01.T2 `config.test.ts`; 03.T2 `index.test.ts`; 03.T3 `claude.test.ts` |
| AC-6.1 | 05.T2 `decision.test.ts`; 05.T4 `routes.test.tsx` |
| AC-6.2 | 02.T3 `api-routes.test.ts`; 05.T1 `sessions.test.ts`; 05.T4 `routes.test.tsx`; 08.T2 `test/integration/control-centre.test.ts` |
| AC-6.3 | 02.T1 `people.test.ts`; 02.T3 `api-routes.test.ts` |
| AC-6.4 | 05.T2 `first-admin.test.ts`; 05.T4 `routes.test.tsx` |
| AC-6.5 | 03.T1 `src/modules/settings/settings.test.ts`; 03.T4 `routes.test.tsx`; 06.T4 `settings-routes.test.tsx` (Discord server) |
| AC-6.6 | 03.T1 `settings.test.ts`; 03.T4 `routes.test.tsx`; 09.T4 `restore.test.ts` |
| AC-6.7 | removed (D-14) |
| AC-6.8 | 03.T4 `routes.test.tsx`; 06.T4 `settings-routes.test.tsx`; 08.T2 `routes-sweep.test.ts` |
| AC-6.9 | 03.T4 `routes.test.tsx` |
| AC-6.10 | 08.T2 `secrets-sweep.test.ts` |
| AC-7.1 | 01.T3 `db.test.ts`; 02.T1 `people.test.ts`; 02.T3 `api-routes.test.ts` |
| AC-7.2 | 02.T2 `linked-accounts.test.ts` |
| AC-7.3 | 02.T2 `linked-accounts.test.ts`; 02.T3 `api-routes.test.ts` |
| AC-7.4 | 02.T2 `linked-accounts.test.ts`; 02.T3 `api-routes.test.ts` |
| AC-7.5 | 01.T3 `db.test.ts`; 02.T2 `linked-accounts.test.ts` |
| AC-7.6 | 01.T3 `db.test.ts`; 02.T2 `linked-accounts.test.ts` |
| AC-7.7 | 02.T3 `api-routes.test.ts`; 02.T4 `src/modules/registry/pages.test.tsx` |
| AC-7.8 | 02.T3 `api-routes.test.ts` |
| AC-7.9 | 02.T1 `people.test.ts` |
| AC-7.10 | 02.T2 `linked-accounts.test.ts` |
| AC-7.11 | 02.T1 `src/modules/registry/history.test.ts`, `people.test.ts`; 02.T2 `linked-accounts.test.ts` (`linkDiscord` history); 06.T3 `link-routes.test.ts`; 02.T3 `api-routes.test.ts`; 02.T4 `pages.test.tsx` |
| AC-8.1 | 04.T1 `src/modules/control-centre/home.test.tsx`; 08.T2 `control-centre.test.ts` (real panels) |
| AC-8.2 | 01.T5a `src/web/panels.test.ts`; 04.T1 `home.test.tsx` |
| AC-8.3 | 03.T3 `claude.test.ts` (Claude states); 06.T2 `src/modules/discord/status.test.ts`, 06.T4 `settings-routes.test.tsx` (Discord states); 08.T1 `src/modules/status/status.test.ts` (all three lines, one test per state) |
| AC-8.4 | 07.T3 `service.test.ts`; 08.T1 `status.test.ts` |
| AC-8.5 | 08.T1 `status.test.ts` |
| AC-8.6 | 08.T1 `status.test.ts` |
| AC-8.7 | 01.T5b `src/web/views/layout.test.tsx`; 04.T1 `home.test.tsx`; 08.T1 `status.test.ts`; 08.T2 `control-centre.test.ts` |
| AC-8.8 | 04.T1 `home.test.tsx`; 08.T2 `control-centre.test.ts` |
| AC-9.1 | 04.T2 `src/modules/control-centre/links-routes.test.tsx` |
| AC-9.2 | 04.T2 `links-routes.test.tsx` |
| AC-9.3 | 04.T2 `src/modules/control-centre/links.test.ts`, `links-routes.test.tsx` |
| AC-9.4 | 04.T2 `links-routes.test.tsx` |
| AC-9.5 | 04.T2 `links-routes.test.tsx`; 08.T2 `control-centre.test.ts` |
| AC-9.6 | 04.T2 `links.test.ts` |
| AC-9.7 | 04.T3 `src/modules/control-centre/help.test.tsx` |
| AC-9.8 | 04.T2 `links-routes.test.tsx` |
| AC-9.9 | 04.T2 `links.test.ts` |

## Success criteria (spec SC-1 to SC-9)

| SC | Proved by |
|---|---|
| SC-1 | AC-1.1, AC-1.2 (09.T2, T4; container layer in CI) |
| SC-2 | AC-2.1 to AC-2.10 (plan 05) |
| SC-3 | AC-3.1 to AC-3.11 (plan 07), AC-6.2 (plans 02, 05, 08) |
| SC-4 | AC-4.1 to AC-4.9 (plan 06) |
| SC-5 | AC-5.1 to AC-5.8 (plan 03) |
| SC-6 | AC-1.3, AC-1.5, AC-1.6, AC-6.6 (plans 07, 09) |
| SC-7 | AC-7.1 to AC-7.11 (plan 02) |
| SC-8 | AC-8.1 to AC-8.8 (plans 04, 08), AC-9.1 to AC-9.9 (plan 04) |
| SC-9 | `node scripts/check-traceability.mjs` (08.T3), run as the last step of CI and of phase verification |

## Checks not tied to an AC

| Check | Where |
|---|---|
| Build output layout (`dist/main.js`, `dist/cli.js`, migrations and static files beside the compiled code, no test files) | 01.T1 layout check at the end of `scripts/copy-assets.mjs`, run by `npm run build` (01.T5b, 01.T6, plan 09 Dockerfile) |
| Migrations recorded by file name, applied out of order | 01.T3 `src/db/db.test.ts` |

## Not automated (owner's live checklist in the spec)

Real Google, Discord and Anthropic behaviour, the Docker run on a real host, HTTPS and cookie behaviour behind the reverse proxy, and every item research marked unverified are listed under "Live checks only the owner can do after install" in `01-SPEC.md`. No acceptance criterion depends on them.

## Security (ASVS level 1) evidence

| Control | Where proved |
|---|---|
| Server-side domain check on the verified ID token (email domain and `hd`) | AC-2.2, AC-2.3 (05.T2, T4) |
| Session cookie HttpOnly, Secure, SameSite, `__Host-` | 05.T4 cookie attribute test |
| Session fixation, expiry, logout, deactivation | 05.T1 |
| CSRF on every state-changing route | 01.T5a middleware test; 08.T2 sweep over every registered route (missing token and foreign Origin asserted separately) |
| Role check on every route, a test per role | per-module role tests (02.T3, 03.T4, 04.T1/T2, 06.T4, 07.T3, 08.T1); 08.T2 role matrix over the run-time route table |
| Signed-out refusal | AC-2.7 (01.T5; 08.T2 sweep) |
| No secret in any response, header, redirect, log, database or backup | AC-4.9, AC-5.2, AC-6.9, AC-6.10, AC-1.6 (01.T2, 03, 06, 08.T2, 09.T4) |
| Service-account key never readable through any route | AC-6.10 (08.T2) |
| Output escaping, https-only links | AC-9.3 (04.T2) |
| Security headers, including HSTS on an https base URL | 01.T5a |
