# Phase 1 code review A: sign-in, web shell, adapters, Discord, directory sync

**Reviewer:** independent review (A), 2026-12-05
**Scope:** `src/config/**`, `src/web/**`, `src/ports/**`, `src/modules/auth/**`, `src/modules/discord/**`,
`src/modules/directory-sync/**`, `src/adapters/**`, `src/log.ts`, `test/fakes/**`, `test/helpers/**`.
**Base:** branch `claude/festive-planck-ckfoon` at `30b4d8a`, diff `45d5eba..30b4d8a`.
**State at review:** `npm run typecheck` clean, `npm run lint` clean, the 25 test files in scope pass (177 tests).

Counts: critical 0, high 2, medium 3, low 9.

---

## A-1 (high) The CSP `form-action 'self'` blocks the Discord link redirect

- **Where:** `src/web/middleware/security-headers.ts:5`; the form is in `src/modules/registry/pages.tsx:28`; the redirect is in `src/modules/discord/link-routes.ts:52-56`.
- **What is wrong:** every page is sent with `form-action 'self'`. "Link Discord" is a `<form method="post" action="/link/discord/start">`, and that route answers `303` to `https://discord.com/oauth2/authorize?...`. Browsers check `form-action` against the whole redirect chain of a form submission (Chromium does this, and it is the usual cause of "Refused to send form data to ... because it violates form-action" errors on OAuth starts). The redirect to discord.com is therefore blocked and the person stays on "My record".
- **Failure scenario:** a Team member signs in, opens `/me` and presses "Link Discord". The browser blocks the navigation to discord.com and logs a CSP violation. No one can link Discord, so SC-4 (and the daily brief that depends on it) cannot work on a real install. The tests use `fetch` with no browser, so they cannot catch this.
- **Fix:** add the Discord authorisation origin to the directive (`form-action 'self' https://discord.com`, built from the same `oauthBase` the adapter uses). Or render the start step as a page with a plain link to the authorisation URL instead of a redirect. Add the check to the README live checklist.
- **Confidence:** the code path is confirmed. The browser behaviour comes from known Chromium behaviour; I did not run a browser here.

## A-2 (high) The first-Admin exemption in sync breaks email reuse (every later sync fails) and keeps a deleted first Admin signed in

- **Where:** `src/modules/directory-sync/reconcile.ts:83-86` (`keepActiveEmails`); `src/modules/directory-sync/service.ts:118`; `src/modules/directory-sync/index.ts:10`; `routes.ts`. This is deviation 1 in `01-07-SUMMARY.md` and is not in the spec. AC-3.9 and AC-6.4 only re-grant Admin to an active first Admin. They never say a sync must not deactivate that person.
- **What is wrong:** a record whose email is `OPEN_ORG_FIRST_ADMIN_EMAIL` and which already has a directory ID is never deactivated when it is missing from the listing. That causes two failures.
  1. **Every sync fails from then on.** Suppose the first-Admin address comes back under a new Google ID: the Workspace account was deleted and re-created, or it is a role address such as `admin@` given to someone else. The new directory user is put in Phase B's waiting list because the old record still holds the email as active. No pass makes progress, so reconcile throws `CONFLICT_MESSAGE` and the whole transaction rolls back. This repeats on every sync. Until someone edits the database by hand, no new starter is created and **no leaver is deactivated anywhere in the organisation**. I reproduced this with a scratch test: with the exemption, the result is `The directory contains conflicting email addresses` and the registry is unchanged. Without it, the old record becomes `email_reused` and the new one is created, which is AC-3.3.
  2. **D-18 is broken for the first Admin.** When the first-Admin account is deleted from Workspace, the record stays active and keeps the Admin role. `setActive(false)` is never called, so the person's open session stays valid for up to 7 days (or 8 idle hours) after they leave.
- **Fix:** remove `keepActiveEmails` and `SyncDeps.firstAdminEmail`, and treat the first Admin like everyone else. Records with no directory ID are already never deactivated for being absent, which is all AC-3.11 and the restore test need. Recovery stays with `ensureFirstAdmin` at start and at sign-in, as the spec says. Delete or rewrite the test "the first-Admin email is never deactivated by a sync that does not list it" (`service.test.ts:276`) and `reconcile.test.ts:216-218`.

## A-3 (medium) An email reassigned before the next sync signs in as the previous holder and permanently corrupts that record's subject

- **Where:** `src/modules/auth/decision.ts:53-74`.
- **What is wrong:** sign-in matches by email (D-17), then attaches the token `sub` to the matched record if that record has none yet. Take a person X who has never signed in (`google_sub` is NULL). If X's address is renamed in Workspace and the old address is given to a new person Y before the hourly sync, Y signs in to X's record with X's role, which can be Admin, and Y's `sub` is stored on X. After the next sync X's record carries X's new email but Y's subject. From then on X is refused with `subject_mismatch`, and Y's own new record is refused too, because the subject is "owned" by X. No route clears `google_sub`, so both are locked out until someone edits the database by hand.
- **Failure scenario:** 09:05 an admin renames `sam@` to `sam.jones@` and gives `sam@` to a new hire. 09:10 the new hire signs in as Sam (Board member) and sees Board-only panels. 10:00 the sync runs. After that, Sam and the new hire are both locked out.
- **Fix:** the window comes from the D-17 matching rule, so file it as a decision issue. Within the code, two options: when the record's subject is NULL, confirm the email with a one-user directory lookup (`users.get` by email gives the current directory ID, which must equal the record's `google_id`) before attaching the subject; or have `reconcile` clear a `google_sub` that was attached since the last sync on any record whose email it changes. At minimum, add an Admin action to clear a stored subject and describe it in the README recovery section.

## A-4 (medium, unconfirmed) The bot never connects to the Discord gateway, which Discord requires before it can send messages

- **Where:** `src/adapters/discord/index.ts:74-79` and `175-184`; this is a plan 06 decision, and STACK.md says "REST calls only, no gateway".
- **What is wrong:** Discord's Create Message documentation states that a bot must connect to and identify with the gateway at least once before it can use that endpoint. Open Org only ever uses REST. A brand-new bot token may therefore have DM creation succeed and the message post fail. D-15 also names "discord.js with the Guilds intent only", which implies a gateway client.
- **Failure scenario:** a fresh install with a never-connected bot. The test DM returns a 4xx (code 40001 or similar), which shows as "unknown" or "missing permission" with no clue to the cause.
- **Fix:** at start, log in once with a discord.js `Client` using `intents: [GatewayIntentBits.Guilds]` and keep it, or log in and then destroy it. Or at least put "bot has connected to the gateway once" on the README live checklist and map the error to a plain reason.
- **Unconfirmed:** this needs live Discord. The requirement comes from Discord's documentation as I know it; I did not check the current documentation.

## A-5 (medium) A large sync interval turns into a 1 ms loop

- **Where:** `src/config/index.ts:137` (max `Number.MAX_SAFE_INTEGER`); `src/modules/directory-sync/index.ts:24`; `src/main.ts:35-38`.
- **What is wrong:** Node's `setInterval` replaces any delay above 2,147,483,647 ms (about 24.8 days) with **1 ms** and prints a `TimeoutOverflowWarning`. `OPEN_ORG_SYNC_INTERVAL_MINUTES=50000`, or any value above 35,791, makes the sync run back to back. The in-flight guard stops overlap but not repetition, so Google's API is called continuously and rate limits follow. The fake clock does not model this, so no test can catch it.
- **Fix:** cap the config at 35,791 minutes (or a sensible 1,440) and refuse larger values with a named reason, as for the other integers.

## A-6 (low) A non-empty but partial listing deactivates people

- **Where:** `src/modules/directory-sync/service.ts:146-147`; `src/adapters/google/directory.ts:128`.
- **What is wrong:** the only guards are "zero users" and "no active users". Suppose the delegated admin holds a custom admin role scoped to one organisational unit, or the service account loses part of its privilege. The listing can then succeed with a subset, and everyone outside it is marked `deleted` and their sessions are dropped. Also, `customer=my_customer` lists users of every domain on the account, so users on secondary domains become Team-member records who can never sign in, and they count in "N of M linked".
- **Fix:** there is no spec requirement, so file it as a decision or spike issue. Options are a "would deactivate more than X%" brake, and `domain=<workspaceDomain>` on the list call. Put the OU-scoped-admin case on the live checklist.

## A-7 (low) A signed-out request writes a database row, and the purge scans the whole table

- **Where:** `src/modules/auth/routes.tsx:98-102`; `oauth_attempts` has no index on `expires_at` (`0001_core.sql:57-65`).
- **What is wrong:** `GET /auth/google/start` is public, and each call inserts a row and runs `DELETE ... WHERE expires_at <= ?` with no index. A script can grow the table to hundreds of thousands of rows within the 10-minute window, and each request's purge gets slower. `POST /link/discord/start` also inserts a row per press, though only for signed-in users.
- **Fix:** add an index on `oauth_attempts(expires_at)` and a simple per-IP or global cap (for example, refuse when there are more than N live Google attempts).

## A-8 (low) The redaction list misses some forms of the secrets

- **Where:** `src/log.ts:33-41`; `src/config/index.ts:177-188`.
- **What is wrong:** redaction is an exact substring match on the parsed values. A secret embedded in a longer string, a nested object or an `Error` message is caught. An `Error.cause` is dropped rather than leaked. Transformed forms are not caught:
  - the service-account key's raw environment text (one-line JSON with `\n` escapes and Google's spacing), which differs from `JSON.stringify(parsed)` and from the parsed `private_key`;
  - the JSON-escaped `private_key` on its own;
  - base64 `client_id:client_secret` (an HTTP Basic header);
  - URL-encoded values;
  - a secret inside a `Buffer`, which `Object.entries` logs as numbered bytes.

  There is also no minimum length for `OPEN_ORG_SESSION_SECRET`. A value such as `x` is accepted and then removes every `x` from every log line.
- **Failure scenario:** none found in current code. Every adapter replaces library errors with fixed text before logging. The gap only matters for future code.
- **Fix:** add the raw secret text, the JSON-escaped private key and the base64 Basic pair to `secretValues`. Require at least 32 characters for the session secret.

## A-9 (low) Some Discord failures get the wrong plain reason

- **Where:** `src/adapters/discord/index.ts:147-172`; `src/modules/discord/settings-routes.tsx:164-168`.
- **What is wrong:** `botInGuild` with a revoked token (401) throws, and saving the server then shows "Cannot reach Discord from this server". `checkConnection` maps any failure except 401 (403, 429, 4xx) to "unreachable". The admin is pointed at the network when the real cause is the token or a rate limit.
- **Fix:** let `checkConnection` and the server-save route pass `invalid_token` through and show its message.

## A-10 (low) The Anthropic client still reads `ANTHROPIC_*` variables from the environment, and its test is loose

- **Where:** `src/adapters/anthropic/index.ts:28-34`; `src/adapters/anthropic/index.test.ts:15-21`.
- **What is wrong:** the adapter correctly passes the key as `apiKey`. See the answer below on what the installed SDK sends. Because `baseURL` is not passed in production, the SDK falls back to `ANTHROPIC_BASE_URL` from the process environment. It also reads `ANTHROPIC_CUSTOM_HEADERS` and `ANTHROPIC_LOG`. A stray `ANTHROPIC_BASE_URL` in the container sends the organisation's key to that host. The test accepts the key in either `x-api-key` or `Authorization`, so it would still pass if the adapter used `authToken`.
- **Fix:** always pass `baseURL: opts.baseURL ?? "https://api.anthropic.com"`. Make the test assert `authorization === "Bearer <key>"` and the absence of `x-api-key`, which pins the SDK behaviour so an upgrade that changes it is noticed.

## A-11 (low) Tests and fakes that prove less than they claim

- `src/adapters/google/signin.test.ts:183-194`: the "PKCE challenge is the S256 of the verifier" test computes the challenge itself and passes it in, so it only proves pass-through. The route's own S256 computation (`routes.tsx`, `/auth/google/start`) is not checked against the verifier sent in the exchange.
- `test/helpers/app.ts:65-87`: the fake authenticator accepts **inactive** people and rewrites `people.role` on every request. A route test that uses `t.as(role, id)` on an inactive person, or one that checks role changes, would pass where the real `loadSession` behaves differently.
- `test/fakes/google-signin.ts:44`: the nonce echoed is the one from the *last* `authorizeUrl` call in the process, not the one bound to the code. Interleaved sign-ins in one test would get the wrong nonce. Real Google binds the nonce to the authorisation.
- `test/fakes/google-directory.ts:6-18`: `configure`, `requestedScopes` and `delegatedSubject` are never called or read. They are dead code. AC-3.10 is proved through the adapter's `createJwt` seam instead.
- `src/adapters/google/signin.ts:62-67`: the production certificate path (`getFederatedSignonCertsAsync`) is never exercised, because every test injects `certs`.
- I found no `it.fails`, `skip`, `only` or commented-out tests in scope.

## A-12 (low) Smaller defects in the sign-in and web shell

- `src/web/middleware/auth-gate.ts` and `src/modules/auth/routes.tsx:152`: "Sign out" pressed on a page whose session has already expired returns raw JSON `{"error":"unauthenticated"}` (401) to a browser form post. Redirecting non-API form posts to `/login` would be kinder.
- `src/modules/auth/routes.tsx:102-103`: there is one login cookie per browser. Starting sign-in in two tabs overwrites it, and the first tab's callback is refused as "expired". This is acceptable, but it is not documented.
- `src/modules/auth/routes.tsx:141`: the `ensureFirstAdmin` call after `decideSignIn` is redundant, because `decideSignIn` already grants Admin in step 6.
- `src/main.ts:111` (crosses into reviewer B's area): `Open Org could not start: ${err.message}` goes to stderr without passing through the redactor.

---

## Answer: which credential option the Anthropic adapter uses

The adapter passes the key as `apiKey` (`new Anthropic({ apiKey, maxRetries: 0, timeout })`), and that is the right option for an API key. `authToken` is for OAuth bearer tokens. In the installed `@anthropic-ai/sdk` **1.17.0** (`client.js`, `apiKeyAuth`), an `apiKey` is sent as `Authorization: Bearer <key>`. No `x-api-key` header is sent; the SDK only checks for one when a caller supplies it. Because a credential is passed in code, the SDK does not read `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` from the environment. It still reads `ANTHROPIC_BASE_URL` (see A-10). Whether the live API accepts an `sk-ant-api…` key as a bearer token cannot be checked offline. The official SDK sending it that way is strong evidence that it does.

## Checked and found sound

- ID-token verification: the real `OAuth2Client.verifySignedJwtWithCertsAsync` (google-auth-library 11.3.4) checks the signature against the key ID, `iat`/`exp` with clock skew, the maximum lifetime, the issuer list and the audience. Library error text, which contains the token, is replaced with fixed messages. `email_verified` is accepted only when it is the boolean `true`.
- `hd` is required and compared to the configured domain without regard to letter case. The email's domain decides independently: exact text after the last `@`, so `sub.` and `.evil` suffixes are refused.
- State: 32 random bytes, single use, consumed in a transaction, expires after 10 minutes, scoped by purpose, bound to the browser by a `__Host-` cookie compared in constant time. The nonce is compared in constant time. PKCE uses S256.
- Sessions: a 256-bit ID with only its HMAC stored, a fresh ID on every sign-in, any incoming cookie destroyed (no session fixation), 8-hour idle and 7-day absolute limits, role and active state read from `people` on every request, sessions deleted on deactivation, the row deleted on logout. Cookies are `__Host-`, Secure, HttpOnly, SameSite=Lax, `Path=/`, with no Domain. After sign-in the user always lands on `/` (no open redirect).
- First sign-in race: `decideSignIn` runs in one synchronous better-sqlite3 transaction. D-17 is respected (the subject is stored beside the directory ID, never assumed equal, and a different later subject is refused).
- CSRF: the per-session random token is compared in constant time through SHA-256 digests. Origin is checked (or `Sec-Fetch-Site`). Every POST, PUT, PATCH and DELETE is covered, logout included. JSON routes need the header token. The only public routes are GETs.
- Authorisation: deny by default. Every Discord settings route and `/sync/run` requires `admin`. The Discord callback compares the attempt's `personId` with the session's actor, so an attacker cannot complete a link into someone else's record. The Discord ID and username come only from Discord's answer.
- Output: all text goes through Hono JSX escaping. The only `raw()` is the doctype. `?msg=` maps only through fixed tables. `respond` refuses redirects to other sites.
- Static handler: decodes, refuses NUL and backslash, resolves under the root with a `startsWith(base + sep)` check, serves regular files only, and falls back to `octet-stream` with `nosniff`.
- Directory sync: all pages are read before any write. A failure on any page, zero users, no active users, a repeated page token and more than 100 pages all fail with no change. Changes are applied in one transaction, so a crash part-way rolls back. Overlapping runs share one promise. The timer is `unref`'d and stopped on `stop`, and a crash is caught.
- Discord REST: `retries: 0`, `rejectOnRateLimit`, a 15 s timeout, IDs checked as decimal strings, every error replaced with fixed text. Messaging refuses inactive and unlinked people before any port call and logs the outcome, never the text.
- Adapter calls exist in the installed type definitions: `generateAuthUrl`, `getToken({codeVerifier, redirect_uri})`, `verifySignedJwtWithCertsAsync`, `JWT({email,key,scopes,subject})`, `REST({version,retries,timeout,rejectOnRateLimit,api})`, `Routes.*`, `messages.create`.

## Cannot be judged without live Google, Discord or Anthropic

- Whether `hd` is present and equal to the primary domain for every in-domain account, including secondary domains and aliases; and whether the ID-token `sub` equals the Directory ID.
- The Directory API parameters (`customer=my_customer`, `maxResults=500`, the `fields` mask, `archived`), and the behaviour with an OU-scoped delegated admin (A-6).
- A-1 in a real browser (Chromium, Firefox, Safari) and A-4 against a fresh bot. Also whether DM code 50007, guild-member lookup without the members intent, and the `identify` scope behave as the adapter maps them.
- Whether `Authorization: Bearer <api key>` from SDK 1.17 is accepted by the live Anthropic API, and whether the configured model ID answers.
- Whether `__Host-` Secure cookies on `http://localhost` work in Safari for local trials.
