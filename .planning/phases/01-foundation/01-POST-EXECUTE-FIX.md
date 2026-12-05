# Phase 1 post-execute fix: S-1

Finding S-1 (medium): anonymous `GET /auth/google/start` wrote a database row and a global cap of 1,000 live
attempts made every start return 503 once reached, so a flood of about two requests a second blocked all sign-in.

## What changed

- Google sign-in attempts are no longer stored. `state`, `nonce`, the PKCE verifier and an expiry (10 minutes) are
  carried in the `__Host-oo_login` cookie (HttpOnly, Secure, SameSite=Lax, Path=/, Max-Age 600), sealed as
  `base64url(json).base64url(HMAC-SHA256)`.
- The HMAC key is derived from `OPEN_ORG_SESSION_SECRET` with HKDF-SHA256 and the label
  `open-org/google-login-cookie/v1`, distinct from the key that hashes session IDs. MAC and `state` comparisons are
  constant time.
- At the callback the cookie is cleared first, whatever happens next. Then the MAC, the expiry and
  `state` (query equals cookie) are checked. A replay fails because the browser no longer has the cookie, and
  Google's code is single-use.
- `MAX_LIVE_GOOGLE_ATTEMPTS`, the 503 page and all Google use of `oauth_attempts` are gone.
- The verifier is only in the cookie and the token request; it is not logged.

## Discord link flow

`POST /link/discord/start` sits behind the sign-in middleware (it reads `c.get("actor")`), so it has no anonymous
flood weakness and has no cap; rows are bounded by registered people. Left as is, except that it now purges expired
attempts when it starts one (the Google start used to do that purge for both purposes).

## Migration

None. `oauth_attempts` is still used by the Discord link flow, so it is not dropped and migrations 0001 and 0002 are
untouched (the expiry index is still used by the purge).

## Files

- `src/modules/auth/login-cookie.ts` (new): seal, open, key derivation, constant-time compare.
- `src/modules/auth/routes.tsx`: start and callback use the cookie.
- `src/modules/discord/link-routes.ts`: purge expired attempts at start.
- `src/modules/auth/routes.test.tsx`: AC-2.4 test extended (tampered cookie, cookie signed with another secret,
  cookie cleared on success and failure, copied-cookie replay); the A-7 cap test is replaced by "2,000 anonymous
  starts add no rows and a real sign-in still completes"; a new test for cookie attributes and no verifier in logs.
- `test/fakes/google-signin.ts`, `test/fakes/fakes.test.ts`: the fake now treats a code as single-use, as Google does.
- `01-TRACEABILITY.md` is unchanged: it cites test files, not the renamed test names.

## Results

`npm run typecheck`, `npm run lint`, `npm run build`: pass. `npm test`: 51 files, 697 tests passed.
`node scripts/check-traceability.mjs`: 78 criteria fully covered, 1 (AC-1.1) covered except the container layer
(unchanged, needs Docker).

## Not done

- No issue was filed or closed and nothing was pushed.
- Not tried against real Google or a real browser.
- The verifier is readable by the signing-in browser (HttpOnly, so not by page scripts); it is authenticated but not
  encrypted. The review allowed this; AES-GCM would hide it from the browser's owner too.
