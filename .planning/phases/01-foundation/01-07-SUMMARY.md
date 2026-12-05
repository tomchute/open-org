---
phase: 01-foundation
plan: 07
subsystem: directory-sync
tags: [google-directory, reconcile, scheduler, service-account]
requires: ["01-01", "01-02"]
provides:
  - Real delegated Google directory adapter
  - Transactional reconcile of the registry against a complete directory snapshot
  - runSync with overlap guard, paging, failure mapping and job_runs bookkeeping
  - Admin POST /sync/run and the start-up and hourly schedule
requirements-completed: [FOUND-03, FOUND-07]
completed: 2026-12-05
---

# Phase 1 Plan 07: Directory Sync Summary

**A sync reads the whole directory first, then makes the registry match it in one transaction; any failed, partial or empty read changes nothing and records a plain reason.**

## Task commits

1. Task 1 adapter: `0d70e6b`
2. Task 2 reconcile: see git log
3. Task 3 runner, routes, module: see git log
4. This summary.

## Exports later plans need

```ts
// src/adapters/google/directory.ts
export const DIRECTORY_SCOPES: readonly ["https://www.googleapis.com/auth/admin.directory.user.readonly"];
export interface JwtLike { getAccessToken(): Promise<{ token?: string | null } | string | null | undefined> }
export interface JwtOptions { email: string; key: string; scopes: string[]; subject: string }
export function createGoogleDirectoryPort(opts: {
  serviceAccountKey: string | { client_email: string; private_key: string };  // config.google.serviceAccountKey can be passed as is
  delegatedAdminEmail: string; jwt?: JwtLike; createJwt?: (o: JwtOptions) => JwtLike; fetch?: typeof fetch; pageSize?: number;
}): GoogleDirectoryPort;

// src/modules/directory-sync/reconcile.ts
export interface SyncCounts { created; updated; deactivated; reactivated; unchanged: number }
export interface ReconcileHooks { afterStep?(n: number): void; keepActiveEmails?: string[] }
export class ReconcileError extends Error; export const CONFLICT_MESSAGE: string;
export function reconcile(db: Db, snapshot: DirectoryUser[], now: string, hooks?: ReconcileHooks): SyncCounts;

// src/modules/directory-sync/service.ts
export type SyncResult = { ok: true; counts: SyncCounts } | { ok: false; reason: string };
export interface SyncDeps { db: Db; ports: Pick<Ports, "googleDirectory">; clock: Clock; log: Logger; firstAdminEmail?: string }
export function runSync(deps: SyncDeps): Promise<SyncResult>;   // never rejects; concurrent calls return the same promise
export const JOB = "directory-sync"; export const MAX_PAGES = 100; export const REASONS: { auth; unreachable; unknown; unfinished; empty; noneActive; apply };

// src/modules/directory-sync/index.ts
export function createDirectorySyncModule(): AppModule;   // id "directory-sync", order 30
export default directorySync;                             // one shared instance, discovered at start-up
```

Route: `POST /sync/run`, Admin only. JSON clients (Accept or `/api`) get `{ ok: true, counts }` (200) or `{ ok: false, reason }` (502); forms get 303 to `/people?msg=sync_ok` or `/people?msg=sync_failed`.

## Decisions

- A run records `last_attempt_at` first, then `last_status`/`last_message` (and `last_success_at` only on success), in `job_runs` row `directory-sync`.
- Phase order inside reconcile: resolve people (directory ID, then email for a record with no directory ID), deactivate (flagged, then absent), then update/insert, waiting while another active record holds an email; a pass with no progress throws "The directory contains conflicting email addresses" and rolls back.
- Absent people lose access with reason `deleted`, or `email_reused` when an active directory user now holds their email.
- A listing with users but none active is also refused ("The directory returned no active users; nothing was changed").
- AC-1.5 is proved by an exception thrown inside the transaction plus `integrity_check` on a reopened file database, not by killing a process.

## Deviations

1. `reconcile` hooks also carry `keepActiveEmails` and `SyncDeps` has optional `firstAdminEmail`, so a sync never deactivates the first-Admin email by absence (a suspended flag in the listing still does, as AC-3.9 requires).
2. Adapter option `createJwt` added beside `jwt`, so a test can see the scopes and subject the client was built with.
3. `createDirectorySyncModule()` factory added; the default export is one instance. A module with a timer needs per-app state.
4. The adapter accepts the key as text or as the already parsed object, since `Config.google.serviceAccountKey` is an object.
5. Repeated page token and "listing with no active user" guards added beyond the plan.
6. Route and service tests are `.ts` (no JSX).

## Notes for wave 4

- Plan 09 passes `config.google.serviceAccountKey` and `config.google.delegatedAdminEmail` to `createGoogleDirectoryPort` and puts the result in `ports.googleDirectory`. No change to `main.ts` is needed for the schedule: `app.start()` runs the start-up sync (not awaited) and the interval; `app.stop()` stops it.
- The People page (plan 02) maps no `sync_ok` or `sync_failed` code in `REGISTRY_MESSAGES`, so the redirect shows no notice yet. Adding two entries there fixes it (not my file).
- Plan 08 can read `job_runs` row `directory-sync`; `last_message` is plain text and holds no key.
- A sync can leave no active Admin (AC-3.9); plan 05's first sign-in re-grant covers it.
- No overall request timeout beyond the adapter's 30 seconds per page and the 100-page cap.

## Unverified Directory API assumptions (owner live checklist)

1. Scope `https://www.googleapis.com/auth/admin.directory.user.readonly` is enough for `users.list`, and is what the domain-wide delegation grant must list.
2. The delegated admin must be a user with directory read privilege, and the service account must impersonate it (`subject`).
3. Endpoint `GET https://admin.googleapis.com/admin/directory/v1/users` with `customer=my_customer`, `maxResults` (max 500), `orderBy=email`, `projection=basic`, `pageToken`.
4. The `fields` mask `users(id,primaryEmail,name/fullName,suspended,archived),nextPageToken` returns those names, and a missing `suspended` or `archived` means false.
5. HTTP 401 or 403, and token errors `invalid_grant` or `unauthorized_client`, are what a missing delegation or wrong admin looks like.
6. The directory `id` is a numeric string and need not equal the sign-in `sub` (matching never assumes so).
7. Whether service or shared accounts appear in the list and should be excluded (Open Question 4 in research).
8. Whether `google-auth-library` `JWT.getAccessToken()` surfaces the token error text or `response.data.error` as assumed.

## Commands that pass (no network)

`npm run typecheck` (clean), `npm run lint` (clean), `npx vitest run src/modules/directory-sync src/adapters/google/directory.test.ts` (4 files, 40 tests).
