# Post-Execute Staff Review — Phase 1

**Phase:** `.planning/phases/01-foundation`
**Date:** 2026-12-05
**Reviewed head:** `1e3fe6aca68cb0a4b28f089c5799e49d13207091` (branch `claude/festive-planck-ckfoon`, clean tree)
**Gates run:** code-review-and-quality, code-simplification, api-and-interface-design, docs-currency, security-and-hardening, performance-optimization, documentation-and-adrs, deprecation-and-migration (mode: default)
**Stack:** node, typescript, sqlite, google-workspace, discord, claude-api (from `STACK.md` `Stack tags:`; `gate-check profile` not available)
**Overall verdict:** FIX-BEFORE-MERGE

Produced by hand in one independent pass, without `gate-check`, `phase-issue`, `owner-view` or `gsd-sdk` (none is
available here) and without gate subagents: each gate's lens was applied in-process by the reviewer. No issue was
filed and `docs/owner/` was not changed; the issues to file are listed below.

Conditional gates added: security-and-hardening (sign-in, sessions, CSRF, secrets, three external integrations);
performance-optimization (new queries, an hourly sync, a sign-in purge); documentation-and-adrs (new module, port and
panel seams); deprecation-and-migration (a migration runner and a second migration). No WordPress gate applies (no PHP).

## Checks run here

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm run build` | clean |
| `npm test` | 51 files, 696 tests, all pass |
| `node scripts/check-traceability.mjs` | exit 0: 78 criteria fully covered; AC-1.1 PARTIAL (container layer needs Docker) |
| `dist/main.js` with `.env.example` values (parsed literally), no network | `/healthz` 200, `/login` 200, `/` 302 to `/login`, `/api/people` 401, `/auth/google/start` 302 to Google; failed sync and Discord login logged with plain reasons; SIGTERM exit 0 |
| Revert probes in a throw-away worktree | removing the `foreign_keys = OFF` in `migrate.ts` fails both B-1 tests; restoring the 303 to Discord fails both A-1 tests (and 11 link tests); restoring a first-Admin exemption in `reconcile` fails the A-2 service test |

## Verdicts by gate

| Gate | Verdict | Headline |
|---|---|---|
| code-review-and-quality | PROCEED | Sound structure; every route has an explicit role rule; tests assert behaviour, not shapes. |
| code-simplification | PROCEED | Little accidental complexity; the fix for S-1 removes some (no database row per signed-out visit). |
| api-and-interface-design | PROCEED | Ports, module and panel seams are small and typed; `DiscordPort.start/stop` is a clean addition. |
| docs-currency | FILE-TICKET | README, STACK.md and STATE are honest; the owner view's "work health" card reads as if Phase 1 shipped it. |
| security-and-hardening | FIX-BEFORE-MERGE | The A-7 fix lets any anonymous visitor lock everyone out of sign-in with ~1,000 requests (S-1). |
| performance-optimization | PROCEED | Indexed purge, bounded page reads, sync interval bounded 5–1440; nothing near a cliff at one-organisation scale. |
| documentation-and-adrs | PROCEED | Decisions are in CONTEXT, STACK.md and REVIEW-FIX; open ones are #68 and #69. |
| deprecation-and-migration | PROCEED | Migration runner now safe for table rebuilds (B-1) and checksums applied files. |
| wp-security-reviewer | N/A | No PHP. |
| wp-code-review | N/A | No PHP. |
| wp-performance-review | N/A | No PHP. |

## Independent verification

### Roadmap success criteria

| SC | Code | Test that really asserts it | Judgement |
|---|---|---|---|
| 1 Fresh server to sign-in page, one container, one volume | `src/main.ts`, `Dockerfile`, README | `test/integration/readme-boot.test.ts` (in process, real adapter wiring via `buildPorts`); container layer never run | Partly: in-process layer proved, container not (#66) |
| 2 Out-of-domain refused, in-domain accepted | `src/modules/auth/decision.ts:36-45` (verified email, exact domain after last `@`, `hd` required and equal) | `decision.test.ts` and `routes.test.tsx` AC-2.2 / AC-2.3 (403, no session cookie, `evil.test` and subdomain cases) | Met against fakes |
| 3 People page lists users and roles; re-sync picks up starter and leaver | `directory-sync/reconcile.ts`, `service.ts` | `service.test.ts` AC-3.2, AC-3.5, AC-3.6; `reconcile.test.ts` | Met against fakes |
| 4 Person links Discord; Admin sends test DM | `discord/link-routes.ts`, `messaging.ts`, `settings-routes.tsx` | `link-routes.test.ts` AC-4.1–4.4 and A-1; `settings-routes.test.tsx` AC-4.6–4.8 | Met against fakes; browser and gateway behaviour on the live checklist |
| 5 Claude test succeeds with key; missing or invalid key plain; key never shown | `settings/claude.ts`, `adapters/anthropic` | `claude.test.ts` AC-5.1/5.2/5.4; `settings/routes.test.tsx` AC-5.3, AC-5.6; secrets sweep AC-6.10 | Met against fakes |
| 6 Backup and restore bring people, links and settings back | `db/backup.ts`, `cli.ts` | `test/integration/restore.test.ts` AC-1.3 (real CLI, new data dir, sign-in, people, roles, Discord link, settings compared); `backup.test.ts` B-4 / B-15 | Met |
| 7 Registry: one record per user, linked accounts, Discord by the person only, lookups, own record only | `registry/*` | `api-routes.test.ts` AC-7.3, AC-7.7, AC-7.8, AC-4.5; `linked-accounts.test.ts` AC-7.4–7.6 | Met |
| 8 Everyone lands on the Control Centre; admins see status and settings, others neither | `control-centre/home.tsx`, `web/panels.ts`, `status/*` | `home.test.tsx` AC-8.1, AC-8.7; `control-centre.test.ts` AC-8.7, AC-8.8 / B-3; `status.test.ts` AC-8.7 | Met |

### Acceptance criteria sampled (31, weighted to security)

Read in code and in the named test; each test asserts the behaviour and would fail if it were removed.

- **Sign-in:** AC-2.1, AC-2.2, AC-2.3, AC-2.4 (missing, replayed, unissued, cross-browser state, wrong or absent nonce, expired attempt; exactly one session row at the end), AC-2.5 (inactive refused, live session dropped on next request), AC-2.6, AC-2.8, AC-2.9 (exact scopes per role), AC-2.10.
- **Route protection:** AC-2.7 (sweep of every registered route signed out, plus unlisted wildcard routes fail the sweep, B-16), AC-6.8, AC-8.7, AC-7.7, AC-7.8. Every route in `src/modules` was checked by hand: each non-public route has `requireRole(...)` or an explicit actor check (`/`, `/panels/:id`, `/help*`, `/link/discord/*`); `/panels/:id` checks the panel's roles.
- **CSRF:** `middleware.test.ts` "CSRF: ..." (no token 403, cross-origin `Origin` 403, token accepted) and the public-route Origin test. Origin is checked on every unsafe method; the token is compared in constant time.
- **Discord by the person only:** AC-4.1 (forged `id`/`username` ignored; POST to the callback 404/405), AC-4.2 (another person's state 403), AC-4.3, AC-4.4, AC-4.5, AC-7.3 (Admin create/edit 409).
- **Secrets never shown:** AC-4.9, AC-5.3, AC-6.10 (every response, header, redirect, log and console line during a full journey with forced failures carrying sentinels), AC-1.6 (database, WAL and backup bytes).
- **Sync never deactivates on failure:** AC-3.5 (failure on page 2, auth error), AC-3.6 (zero users; only suspended users), plus `MAX_PAGES` and repeated page tokens in `service.ts:63-77`.
- **Roles:** AC-6.3 (last Admin), AC-3.9 / AC-6.4 (re-grant to an active first Admin only).
- **Backup and restore:** AC-1.3 (five tests plus the integration test), B-4 (unrelated SQLite file, newer backup refused, live untouched), B-15 (atomic swap; interrupted restore leaves the old file).
- **Configuration:** AC-1.2 (each missing variable named, no value printed, no database file created).

### The three high review findings

- **A-1 fixed.** `src/modules/discord/link-routes.ts:52-68` answers 200 with a same-origin page holding one plain link; the CSP stays `form-action 'self'` (`security-headers.ts:5`); state is created per press and bound to the person. Tests: `link-routes.test.ts:35-60`. Revert probe fails them.
- **A-2 fixed.** No first-Admin exemption remains in `directory-sync` (`grep` finds none); recovery is `ensureFirstAdmin` at start and at sign-in. Tests: `service.test.ts:276-286`, `reconcile.test.ts:214-235`. Revert probe fails the service test.
- **B-1 fixed.** `src/db/migrate.ts:64-84` switches foreign keys off outside each file's transaction, runs `foreign_key_check` inside it, rolls back on any dangling row and restores enforcement in `finally`. Tests: `db.test.ts:133-178`. Revert probe fails both.

### Fixer regressions checked

- Discord `start()`/`stop()` (`adapters/discord/index.ts:136-170`, `modules/discord/index.ts`): start is not awaited by start-up; failures map to fixed reasons; stop waits for a pending login then destroys the client. Bounded in practice by the 10 s forced exit in `main.ts`. No regression.
- Restore (`db/backup.ts:110-166`): staged copy in the same directory, integrity and Open Org checks, migrations on the copy, old files copied aside, one `rename`. No regression.
- Sync interval 5–1440 (`config/index.ts:149`) and session secret ≥ 32 (`config/index.ts:139-141`): enforced and tested at both edges (`config.test.ts:88-102, 167-177`).
- **A-7 (sign-in attempt cap): regression, see S-1.**

## Findings detail

### security-and-hardening — FIX-BEFORE-MERGE

**S-1 (medium, new; regression from the A-7 fix) Any anonymous visitor can stop everyone signing in.**
- **Where:** `src/modules/auth/routes.tsx:45` (`MAX_LIVE_GOOGLE_ATTEMPTS = 1000`) and `:99-111`; `src/web/oauth-attempts.ts:85-88`. Encoded as intended by `routes.test.tsx:323-343`.
- **What is wrong:** `GET /auth/google/start` is public, needs no cookie, and writes one `oauth_attempts` row that lives 10 minutes. The cap counts all live Google attempts across the whole install, not per browser. Once 1,000 are live every further start, including a real person's, gets 503 "Too many sign-in attempts".
- **Reproduced here:** against `dist/main.js`, 1,001 anonymous GETs took 1.1 s; the next start returned 503. A loop of about two requests a second keeps sign-in closed indefinitely. Existing sessions keep working, but nobody whose session has expired (8 idle hours, 7 days absolute) can get back in, the first Admin included, and nothing on the Status panel says why.
- **Before the fix** the same flood only grew a table; the fix turned a storage nuisance into an organisation-wide lock-out on a public endpoint.
- **Fix:** see Suggested fixes.

### docs-currency — FILE-TICKET

**D-1 (low) The owner view's "Work health" decision card describes a panel Phase 1 does not have.**
- `docs/owner/phases/01-foundation.md` "Work health counts what Open Org already tracks": "the Control Centre shows open and overdue decisions, meeting actions and deadlines", and under "One home page": "Board member, Team member: see the links, help and work-health panels". Phase 1 has Links, Help and (Admin) Status only; work health arrives with Phases 3 and 4.
- Replacement: "**Admin**, **Board member**, **Team member**: from Phase 3 the Control Centre counts open and overdue decisions, and from Phase 4 meeting actions. It is not a place to add or manage tasks (owner, 2026-12-05)." and "see the links and help panels now, and work-health panels as later phases add them".
- README, STACK.md, `.planning/STATE.md`, ROADMAP and REQUIREMENTS are accurate: each says built and tested against fakes, not merged, not installed, nothing live; the live checklist names A-1, A-4 and the model ID as unverified.
- This phase page also needs `updated_sha` set at Step 4c (not done here: `owner-view` unavailable and `docs/owner/` was out of this run's write scope).

### code-review-and-quality — PROCEED (nits, no issue needed)

- **N-1** `src/modules/registry/people.ts:138-144`: clearing the sign-in subject and sessions on an email change (A-3) writes no `activity_log` entry, so an Admin cannot see why a person was signed out. Fold into #70 if wanted.
- **N-2** `.env.example:31`: the session-secret placeholder is 33 characters, so it passes the new 32-character check and an unedited example starts. Low impact (the secret only keys the stored hash of 256-bit random session IDs) and already covered by `check-config` (B-18, #70).

### Checked and found sound (no finding)

- **OAuth:** Google uses state (32 random bytes, single use, bound to an `__Host-` HttpOnly Secure Lax cookie, compared in constant time), nonce (compared in constant time), PKCE S256, issuer/audience/signature verification in the adapter, `email_verified` and `hd` required. Discord state is single use and bound to the signed-in person; identity comes only from Discord's answer.
- **Sessions:** 256-bit IDs, only an HMAC stored, new ID on every sign-in, role and active state read from `people` on every request, idle and absolute expiry, sessions deleted on deactivation.
- **Open redirects:** none. Every redirect is a fixed path or Google's/Discord's authorise URL built server-side; `respond()` refuses anything but a single-`/` path.
- **SQL:** every statement is parameterised; the only template literals interpolate the constant `COLUMNS` list or a constant clause (`people.ts:82-99`).
- **XSS:** JSX escaping throughout; the one `raw()` (`home.tsx:28`) inserts a panel's own already-escaped output; `flash()` maps codes to fixed text.
- **Secrets:** read from environment or `_FILE` only, never stored; logger, start-up and CLI output redacted; adapters map errors to fixed text. Backups hold session HMACs and CSRF tokens but no secret and nothing that can forge a session without `OPEN_ORG_SESSION_SECRET`.
- **Public-repo rule:** no real domain, Discord server ID or key in tracked files. Addresses use `example.org`/`.test`; the only long numbers outside tests are the placeholder `DISCORD_CLIENT_ID=100000000000000000` and test sentinels; no key patterns (`sk-ant-…`, PEM bodies, bot tokens) found. The GitHub URLs name the project's own repository.

## Suggested fixes (FIX-BEFORE-MERGE)

S-1, in `src/modules/auth/routes.tsx` (about 30 lines):

1. Stop storing Google attempts in the database. At `/auth/google/start` put `state`, `nonce`, `codeVerifier` and an expiry (now + 10 min) in the `__Host-oo_login` cookie, authenticated with an HMAC keyed by `OPEN_ORG_SESSION_SECRET` (or AES-GCM if the verifier should not be readable in the browser). HttpOnly, Secure, SameSite=Lax, Max-Age 600, as now.
2. At the callback, verify the MAC and expiry, compare the query `state` with the cookie's in constant time, then clear the cookie before exchanging the code. Replay is then limited to one browser within 10 minutes and the code itself is single use at Google.
3. Delete `MAX_LIVE_GOOGLE_ATTEMPTS`, the 503 page, and the Google use of `oauth_attempts` (keep the table for Discord, which is signed-in only).
4. Tests: replace `routes.test.tsx:323-343` with "2,000 anonymous starts leave no rows and a fresh start then signs in"; keep every AC-2.4 case passing (missing, replayed, forged, cross-browser, wrong nonce, expired), and add "a cookie with a bad MAC is refused".

A smaller alternative, if the owner prefers it: keep the table, drop the refusal, and on overflow delete the oldest live Google attempts instead of refusing. This raises the cost of the lock-out (a flood then only evicts other people's attempts started in the same seconds) but does not remove it.

## Issues filed

None filed by this run (no `phase-issue`; the caller files them). To file:

| Issue | Title | Labels | Priority |
|---|---|---|---|
| (to file) | Anonymous visitors can block all Google sign-ins by exhausting the 1,000 live sign-in attempt cap | bug, phase-1, found-in:phase-1, stack:node | P1 |
| (to file) | Owner view: Phase 1 page describes a work-health panel that Phase 1 does not have | tech-debt, phase-1, found-in:phase-1 | P3 |

Already tracked, not re-filed: #66 (Docker image never built), #67 (CI never run), #68 and #69 (decisions), #70 (small review leftovers; N-1 and N-2 can be added to it).

## Recommendation

FIX-BEFORE-MERGE: fix S-1 (replace the global sign-in attempt cap with a signed login cookie, or at least stop refusing), then merge. No architectural rework needed. The three high review findings are fixed with tests that fail without the fixes, every check passes, and the docs are honest about what has not been run live. File the two issues above and set this phase's owner page `updated_sha` when the owner view is next updated.
