---
phase: 01-foundation
plan: 09
subsystem: packaging
tags: [entry-point, backup, restore, docker, readme, ci]
requires: ["01-01", "01-02", "01-03", "01-04", "01-05", "01-06", "01-07"]
provides:
  - src/main.ts run(): fail-fast configuration, real adapters, server, clean shutdown
  - Online backup and checked restore, and the backup / restore / check-config CLI
  - Dockerfile, .dockerignore, .env.example, docker-compose.example.yml
  - README install, backup and restore, recovery, revocation and live checklist
  - STACK.md brought up to date, Claude model ID pinned
  - CI workflow and the container smoke script
requirements-completed: [FOUND-01, FOUND-06]
completed: 2026-12-05
---

# Phase 1 Plan 09: Packaging Summary

**Open Org now starts from one command, refuses to start with a plain list of misnamed or missing variables, backs up and restores its single SQLite file, and ships as one non-root container with one volume; the image itself was never built here because the container had no Docker daemon.**

## Task commits

1. Task 1 backup, restore and CLI: `4a804f3`
2. Task 2 entry point: `5e25af7`
3. Task 3 container, install guide, STACK.md, CI: `50db6df`
4. Task 4 install and restore proofs: `1e3bf9d`
5. This summary.

## What was built

- `src/main.ts`: `run(env, io, opts)`. Configuration problems print one line each (`Missing: NAME`, `Invalid: NAME: reason`) and return exit 1 before any file is created. Then: create and check the data directory (`Invalid: OPEN_ORG_DATA_DIR` on failure), open and migrate the database, build the redacting logger, build the real ports (`createGoogleSignInPort`, `createGoogleDirectoryPort`, `createDiscordPort`, `createAnthropicPort`, an inline `systemClock`), `createApp` (modules discovered from the compiled `modules` directory, never an `authenticator`), `start()`, listen. `stop()` closes the server, calls `app.stop()` and closes the database, and is safe to call twice. The direct-execution tail handles SIGTERM and SIGINT (exit 0, forced exit after 10 seconds). Modules loaded: auth (5), registry (20), settings (30), directory-sync (30), discord (40), control-centre.
- `src/db/backup.ts`: `backupDatabase` uses better-sqlite3's online backup to a `.partial` name, runs `integrity_check`, renames into place. `restoreDatabase` copies the backup to `openorg.db.restoring` and checks it first (a corrupt or missing file changes nothing), moves the old database and its `-wal` and `-shm` to `pre-restore-<UTC timestamp>/`, renames the copy into place, removes stale `-wal`/`-shm`, applies later migrations, checks again. No running-instance detection (D-21).
- `src/cli.ts`: `backup [--out file]` (writes `<data dir>/backups/openorg-<UTC timestamp>.db`, keeps newest 14, prints the path), `restore <file>` (prints "Make sure Open Org is stopped before restoring." to stderr first), `check-config`; exit 0, 1, 2. Only `OPEN_ORG_DATA_DIR` is needed, so a restore works on a machine with no secrets.
- `Dockerfile`: three stages on `node:22-bookworm-slim`; `deps` (build tools for a possible native compile of better-sqlite3, `npm ci --omit=dev`), `build` (`npm ci`, `npm run build`), final (no build tools, `USER node`, `VOLUME ["/data"]` as the only volume, `EXPOSE 3000`, `HEALTHCHECK` on `/healthz`, `CMD ["node","dist/main.js"]`).
- `scripts/container-smoke.sh` runs the commands from `scripts/extract-readme-install.mjs` (fenced `bash` blocks in the README's Install section; the clone and `cd` lines are skipped because it works in a copy of the tree), with unique names, then checks `/healthz`, exactly one mount at `/data`, `/` 302, `/login` 200, non-root, and a start with `DISCORD_BOT_TOKEN` removed exiting non-zero within 10 seconds naming it. Without a Docker daemon it prints "skipped: no Docker daemon" and exits 0.
- README, STACK.md, `.env.example`, `docker-compose.example.yml`, `.github/workflows/ci.yml` (`test` job: install, typecheck, lint, test, build, `node scripts/check-traceability.mjs`; `container` job: the smoke script; only `actions/checkout@v4` and `actions/setup-node@v4`).

## Tests

44 files, 309 tests in the full suite, all passing (typecheck, lint and `npm run build` clean). New: `src/db/backup.test.ts` (5), `src/cli.test.ts` (5), `src/main.test.ts` (20, including the eleven missing-variable cases), `test/integration/readme-boot.test.ts` (3), `test/integration/restore.test.ts` (3, five people including the first Admin, the test message sent, Discord link, link, time zone and Claude test restored, and byte scans of the database, its wal file, the backup and the restored database for every sentinel secret).

## Built artefact check

The built `dist/main.js`, run directly with Node against a temporary data directory and the placeholder `.env.example` values, started, answered `/healthz` 200, `/login` 200 and `/` 302 to `/login`, and exited 0 on SIGTERM. It needed no network to start: the start-up directory sync is not awaited and failed with "Google returned an unexpected answer." (placeholder key), which is logged and does not stop the start. With one required variable removed it exited 1 naming it.

## Deviations

- Dockerfile: production dependencies come from a separate `deps` stage and are copied into the final image, instead of `npm ci --omit=dev` in the final stage, so build tools never reach the final image.
- `.env.example` gives secrets as placeholder plain variables (the service-account key as one line of JSON) rather than `_FILE` paths: the smoke script requires exactly one mount, so a secret file mount cannot be part of the scripted install. `_FILE` is documented in the file and the README.
- `RunOptions` has an extra optional `log` (tests use it to keep output quiet and capture lines). `Io` and `configProblemLines` are exported from `src/cli.ts` and used by `main.ts`.
- Backup file names use `openorg-YYYY-MM-DDTHH-MM-SSZ.db` (colon-free); a same-second collision gets `_2`, which still sorts after for pruning.
- Image tag is the floating `node:22-bookworm-slim`; a patch-level tag could not be checked without network access to the registry.
- The README's long-form commands that need real files (adding the key file to `.env`, `docker cp`, restore, backup) are in `sh` fences so the smoke script does not run them.

## Files needed but not owned

None. `scripts/check-traceability.mjs` (plan 08) is called by CI but does not exist in this worktree.

## Never verified

- The Docker image was never built or run: `docker info` showed a client but no daemon. The Dockerfile, `scripts/container-smoke.sh` (only `bash -n` and a dry run of its extraction and renaming steps), `HEALTHCHECK`, the non-root user, the one-mount check, the read-only root filesystem with a tmpfs in the compose example, and whether better-sqlite3 13.2.0 has a prebuilt binary for the base image (build tools are installed in two stages either way) are unproven. CI and the owner's first install do this.
- `.github/workflows/ci.yml` was never run; it calls `scripts/check-traceability.mjs` from plan 08, so the full CI file could not be exercised locally.
- Anything needing live Google, Discord or Anthropic accounts: the domain-wide delegation grant and scope, the key creation policy, the Discord redirect URI and bot invitation, the model ID `claude-sonnet-5-5`, and every item of the README live checklist. The console menu wording in the README is marked "check against the current console" and was not checked.
- The Caddy example, bind-mount ownership (`chown 1000:1000`), a restore on a second machine, and the `docker exec` / `docker run` backup and restore commands were not run.
