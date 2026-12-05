---
phase: 01-foundation
plan: 02
subsystem: registry
tags: [registry, people, linked-accounts, roles, hono, sqlite]
requires: [01-01]
provides:
  - People service, change history, linked accounts, known-tool list (`src/modules/registry/`)
  - Registry module (id `registry`, order 20) with API routes and the people and my-record pages
affects: [plans 05, 06, 07]
requirements-completed: [FOUND-07, FOUND-06, FOUND-03]
completed: 2026-12-05
---

# Phase 1 Plan 02: User registry Summary

**One person record per Workspace user, general linked accounts with lookup by any external ID, an audited role and link history, and Admin-only people pages plus a self-only "My record" page.**

## Task commits

1. Task 1 people and history; 2. Task 2 linked accounts and known tools; 3. Task 3 module and API routes; 4. Task 4 pages (one `feat(phase-1)` commit each, see `git log`).

## Exported signatures (all under `src/modules/registry/`; `now` is an ISO string)

```ts
// people.ts
export class RegistryError extends Error { code: RegistryErrorCode; status: 400|403|404|409 }
export interface Person { id: number; googleId: string|null; googleSub: string|null; email: string; displayName: string; role: Role; active: boolean; inactiveReason: string|null; createdAt: string; updatedAt: string }
getPerson(db, id: number): Person | undefined
findByEmail(db, email: string, opts?: { activeOnly?: boolean }): Person | undefined
findByDirectoryId(db, googleId: string): Person | undefined
listPeople(db): Person[]
insertPerson(db, { email, displayName, googleId?, googleSub?, role? }, now: string): Person
updateDirectoryFields(db, id, { email, displayName }, now): boolean
attachDirectoryId(db, id, googleId, now): void          // no-op when already set
attachSubject(db, id, sub, now): void                   // RegistryError("subject_mismatch") on a different value
setActive(db, id, active: boolean, reason: string|null, now, actorId?: number): void
setRole(db, actorId: number, id: number, role: Role, now): void
grantAdmin(db, id, now, why: string): void
countActiveAdmins(db): number
// history.ts
record(db, { actorId?, subjectId?, kind: HistoryKind, detail? }, now): void
recent(db, subjectId: number, limit = 20): HistoryEntry[]   // newest first, with actorName
// linked-accounts.ts
interface Link { tool; username; externalId; verified: boolean; source: "self"|"admin"; createdAt }
listLinks(db, personId): Link[]
findByExternalId(db, tool: string, externalId: string): { person: Person; link: Link } | undefined
linkDiscord(db, { personId, discordId, username }, now): void
adminUpsertLink(db, actorId, personId, tool, { username, externalId }, now): void
removeLink(db, actorId, personId, tool, now): void
// known-tools.ts
listTools(): ToolDef[]; getTool(id): ToolDef | undefined; registerTool(def: ToolDef): void; unregisterTool(id): void  // unregisterTool is for tests
// index.ts: default export AppModule { id: "registry", order: 20 }
```

HTTP: `GET /api/me`, `GET /me`, `GET /api/people`, `GET /api/people/:id` (adds `history`), `GET /people`, `GET /people/:id`, `GET /api/registry/lookup?tool=&id=`, `POST /people/:id/role`, `POST /people/:id/links/:tool`, `POST /people/:id/links/:tool/delete`, `POST /me/links/discord/delete`. Pages post to `/sync/run` (plan 07) and `/link/discord/start` (plan 06). Form bodies use fields `role`, `username`, `externalId`.

## Notes for later plans

- Plan 06 must call `linkDiscord` only for a signed-in, active person; it throws `RegistryError` (`duplicate_external_id`, `already_linked`, `invalid` for an inactive person). It records `link.added` itself.
- Plan 07 calls `setActive(db, id, false, reason, now)` with no actor to deactivate anyone, and `updateDirectoryFields` first (writes nothing when unchanged).
- `findByExternalId` returns inactive people; messaging callers must check `person.active` (AC-3.8).
- Error responses: JSON (`/api` or `Accept: application/json`) carries the `RegistryError` status and `{ error: code, message }`; a form post redirects 303 with `?msg=<code>`. `REGISTRY_MESSAGES` is exported from `api-routes.ts`.
- The `/me` and `/people` pages are linked by the layout; `/me/links/discord/delete` is the only self-service state change.

## Deviations

1. Extra exports: `getTool`, `unregisterTool` (needed by the AC-7.10 test cleanup), `personJson` and `REGISTRY_MESSAGES` (shared by routes and pages), `HistoryEntry`/`HistoryKind` types.
2. `index.ts` sets `order: 20` as in the seam's usage example; the plan did not specify one.
3. Page `<h1>` for a person is the display name; Layout renders the title as the heading, so no page-level heading is added.
4. Signed-out POSTs to Admin routes get 401 (the shell's gate), not 403.
5. A registry error on a plain form post redirects with a message code rather than returning the error status; clients wanting 409 send `Accept: application/json`.
6. Task commits for 1 and 2 reference files of later tasks in tests (people tests import `linked-accounts`), so Task 1's commit alone does not pass; the final head does.

## Commands that pass (no network)

`npm run typecheck`, `npm run lint`, `npx vitest run src/modules/registry` (5 files, 38 tests).
