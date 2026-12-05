---
phase: 01-foundation
plan: 05
subsystem: auth
tags: [google-sign-in, sessions, first-admin, security]
requires: [01-01, 01-02]
provides:
  - Auth module (id auth, order 5): sign-in routes, authenticator, first-Admin recovery at start
  - Real Google sign-in adapter over google-auth-library 11.3.4
  - Sign-in test helper for plans 08 and 09
affects: [plans 08 and 09 of phase 01]
key-files:
  created: [src/modules/auth/{index,sessions,decision,first-admin}.ts, src/modules/auth/routes.tsx, src/adapters/google/signin.ts, test/helpers/sign-in.ts and tests]
requirements-completed: [FOUND-02, FOUND-06, FOUND-03]
completed: 2026-12-05
---

# Phase 1 Plan 05: Sign-in, sessions, first Admin Summary

**Google sign-in limited to the Workspace domain: the ID token is verified through the port, then `decideSignIn` enforces verified email, exact email domain and `hd` server-side; sessions are server-side with HMAC-keyed IDs and the role is re-read on every request.**

## Task commits

1. Sessions: `feat(phase-1): server-side sessions with keyed-hash storage`
2. Decision and first Admin: `feat(phase-1): sign-in decision policy and first-Admin recovery`
3. Real adapter: `feat(phase-1): real Google sign-in adapter over google-auth-library`
4. Module, routes, helper: `feat(phase-1): auth module, sign-in routes and sign-in test helper`

## Exports later plans need

```ts
// src/modules/auth/index.ts  (default export: AppModule { id: "auth", order: 5 }; also re-exports below)
export { decideSignIn, ensureFirstAdmin, createSession, destroySession, loadSession };
// sessions.ts
createSession(db, config: {sessionSecret}, personId: number, now: string): { cookieValue: string; csrfToken: string }
loadSession(db, config, cookieValue: string | undefined, now: string): { actor: Actor } | undefined
destroySession(db, config, cookieValue: string | undefined): void
purgeExpiredSessions(db, now: string): number
const SESSION_COOKIE = "__Host-oo_session"; const LOGIN_COOKIE = "__Host-oo_login"; cookieOptions
// decision.ts
decideSignIn(deps: { db; config: {workspaceDomain; firstAdminEmail}; now: string; log?: Logger }, claims: IdClaims):
  { kind: "ok"; personId: number } | { kind: "refused"; reason: "domain"|"unverified"|"inactive"|"not_in_registry"|"subject_mismatch" }
// first-admin.ts
ensureFirstAdmin(db, config: {firstAdminEmail}, now: string, log: Logger): "ok" | "granted" | "no_active_admin"
// src/adapters/google/signin.ts
createGoogleSignInPort(opts: { clientId; clientSecret; client?: OAuth2ClientLike; certs?: () => Promise<Certificates> }): GoogleSignInPort
// test/helpers/sign-in.ts
signIn(t: TestApp, o: { email; sub?; name?; hd?: string | null; email_verified?; cookie? }): Promise<SignedInClient>   // TestClient + sessionCookie, csrfToken, callbackResponse
signInAsRole(t: TestApp, role: Role): Promise<SignedInClient>      // person <role>.person@example.org
attemptSignIn(t, o) / startSignIn(t) / setCookies(res)             // for refusal tests
```

Plan 09 wiring: `createGoogleSignInPort({ clientId: config.google.clientId, clientSecret: config.google.clientSecret })` goes into `ports.googleSignIn`; it must not pass `authenticator` to `createApp`. The auth module is discovered from `src/modules/auth/index.ts`.

Behaviour for later plans: the sessions table stores `HMAC-SHA256(sessionSecret, id)` hex; absolute expiry 7 days, idle 8 hours, `last_seen_at` written at most once a minute; cookie `Max-Age` 604800. A callback success always redirects 302 to `/`; no `next` parameter exists. `signIn` reads the CSRF token from the first of `/`, `/me`, `/help`, `/people` that answers 200 with a form, so a test app needs one of those routes (the registry `/me` is enough).

## Deviations

1. `decideSignIn` deps take an optional `log` (plan block has none) so a subject mismatch is logged (D-17).
2. The subject-owned-by-another-person case is checked before any insert (a UNIQUE column would otherwise throw); it refuses `subject_mismatch`.
3. Extra exports: `purgeExpiredSessions`, `SIGN_IN_SCOPES`, `GOOGLE_ISSUERS`, `OAuth2ClientLike`; the module `start` also purges expired sessions.
4. `createGoogleSignInPort` `certs` type is `() => Promise<Certificates>` (the library does not export `PublicKeys` from its index).
5. `/login` redirects an already signed-in visitor to `/`.
6. An inactive first-Admin email is refused at sign-in like any inactive person (plan step 3); recovery is by the start-up grant or the README steps, as AC-6.4 says.
7. `email_verified` is true only for the JSON boolean `true`; a string `"true"` is treated as unverified (D-03, strict).
8. Callback refusals use page codes `domain`, `not_in_registry`, `refused` and `expired` (state/nonce failures say `expired`); other reasons (`inactive`, `unverified`, `subject_mismatch`, exchange failures) share the generic text so no registry fact leaks.

## Signature verification offline

Testable offline and tested: `verifySignedJwtWithCertsAsync` (public in the installed library) is called with a locally generated RSA key as the certificate; good, wrong-audience, wrong-issuer, expired, tampered, foreign-key, unknown-kid and `alg: none` tokens are covered. The library checks expiry against the real clock (5 minute skew), so the adapter tests use real time. Not covered offline: fetching Google's live certificates (`getFederatedSignonCertsAsync`), the real token endpoint, and whether live Google tokens carry `hd` for the owner's Workspace (the owner's live checklist; the check is one line in `decision.ts`).

## Commands that pass (no network)

`npm run typecheck`, `npm run lint`, `npx vitest run src/modules/auth src/adapters/google/signin.test.ts` (5 files, 47 tests).
