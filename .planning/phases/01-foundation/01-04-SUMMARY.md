---
phase: 01-foundation
plan: 04
subsystem: web
tags: [control-centre, panels, links, help]
requires: [01-01]
provides:
  - Control Centre module (id control-centre, order 10): home page, panel host, Links panel and admin management, five help pages and the Help panel
affects: [plans 05 to 09 of phase 01, later phases that add a panel]
key-files:
  created: [src/modules/control-centre/{index,links}.ts, src/modules/control-centre/{home,links-routes,links-panel,help}.tsx and their tests]
requirements-completed: [CC-01, CC-02]
completed: 2026-12-05
---

# Phase 1 Plan 04: Control Centre home, Links, Help Summary

**The home page composes whatever panels are registered for the viewer's role, each in its own try/catch; the Links panel (Admin managed, https only) and the Help panel (five static pages) are registered by this module.**

## Task commits

1. Task 1 home and panel host: `b55cdf1`
2. Task 2 links service, routes, panel: `e4e19c3`
3. Task 3 help pages and panel: see `git log` (third `feat(phase-1)` commit of this plan)

## Exports later plans need

- `src/modules/control-centre/index.ts`: default `AppModule { id: "control-centre", order: 10 }`. Tests that need the home page build `buildTestApp({ modules: [controlCentre, ...] })`; it registers panels `links` (order 20) and `help` (order 90). Plan 08's Status panel registers itself with an order below 90 through `ctx.panels.register` and needs no change here.
- `home.tsx`: `registerHome(deps: { app; panels; db; config; clock; log })` mounts `GET /` and `GET /panels/:id` (404 unknown, 403 role not in `panel.roles`). Panel sections are `<section id="panel-<id>" class="panel">` with an `<h2>` title; a failing render shows "This panel could not be loaded." and logs `panel render failed` with `{ panel: id }` only.
- `links.ts`: `validateLink(input: { label: string; url: string; kind: string }): { ok: true; value: LinkValue } | { ok: false; reason: string }`; `createLink(db, actorId: number, v: LinkValue, now: Date): number` (throws `LinkLimitError` at 200); `updateLink(db, id, v, now): boolean`; `deleteLink(db, id): boolean`; `listLinksGrouped(db): { kind; links: { id; label; url }[] }[]`; `countLinks(db)`; constants `MAX_LINKS = 200`, `LINK_KINDS`, `KIND_LABELS`.
- `help.tsx`: `HELP_PAGES` (slug, title, body), `findHelpPage(slug)`, `helpPanel`, `registerHelpRoutes(app)`.
- Routes: `GET /`, `GET /panels/:id`, `GET|POST /links`, `POST /links/:id`, `POST /links/:id/delete` (Admin), `GET /help`, `GET /help/:slug`.

## Deviations

1. The stored URL is the normalised `URL.href` (for example a bare host gains a trailing `/`), not the raw input.
2. `createLink` throws `LinkLimitError` at the bound (the interface returns a number), `updateLink` and `deleteLink` return a boolean (unknown id gives a 404 and a "That link no longer exists" notice).
3. A refused add or edit answers 422 (page with the reason, or JSON `{ ok: false, error }`), not a redirect.
4. The `AC-8.1`, `AC-8.2` and performance tests count the `links` and `help` panels now that the module registers them; the performance test uses 8 dummy panels plus those two for 10.
5. Help pages are `.tsx` data in `help.tsx` and reference `/links` management only through the Links panel; the Discord page describes Phase 1's My record flow as the plan specifies (plan 06 delivers it).

## Commands that pass (no network)

`npm run typecheck`, `npm run lint`, `npx vitest run src/modules/control-centre` (4 files, 23 tests).

## Notes for wave 3

- Signed-out `GET /help` and `/` redirect to `/login` through the shell's gate; the module does not public-path anything.
- The layout navigation links `/help`, `/` and the Admin-only `/people` and `/settings`; this module implements `/` and `/help` only.
