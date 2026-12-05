# Hand-off: v1.0 orchestration

Orchestrator's running record (estate `docs/ORCHESTRATION.md` §3). Read the last STATE block
before acting after a compaction. Kept in the repo because the cloud container is ephemeral;
commits that touch only this file never make a review stale.

Standing facts for this run:

- Cloud session: work and pushes go to branch `claude/festive-planck-ckfoon` only. `main` does
  not exist yet, so no PR can be opened until the owner creates it or says where to merge.
- The estate's `bin/` tools (`gate-check`, `phase-issue`, `owner-view`) use `gh` commands this
  container refuses. Issues are filed through `gh api`; gate verdicts are written by the
  reviewing agent as `{PRE,POST}-EXECUTE.verdict.json` in the phase directory, unverified by
  `gate-check` until run on the owner's machine.
- GSD templates and workflows are read from `/home/user/tomchute/get-shit-done/get-shit-done/`;
  estate rules from `/home/user/tc-claude-estate/`.
- No live Google, Discord or Anthropic credentials here. Builds are proved by tests against
  fakes; live checks are parked for the owner.
- Models: Sonnet for specs, plans, builds, fixers; Opus for plan check, code review,
  sense-check and post-execute.

## STATE 2026-12-05 (1) — run started

- Owner (verbatim): "Ok get going, use the orchestration rules in Claude estate".
  My reading: start Phase 1 (Foundation) through the full chain; plan ahead where independent.
- Running: Phase 1 research (Sonnet) and Phase 1 spec (Sonnet), in parallel, files only.
- Next: owner decisions #41 (Google access) and #40 (approval of scheduled messages), then
  plan → plan check (Opus) → pre-execute → builds in worktrees under `/home/user/worktrees/`.
- Waiting on owner: #41, #40.
- Worktrees: none.

## Morning list

(empty)

## STATE 2026-12-05 (2) — owner decisions

- #41 answered (verbatim option): "Admin grants once for everyone". Recorded as KD-15. My reading: service account with domain-wide delegation, read-only scopes, minimum per phase.
- #40 answered (verbatim option): "Routine goes automatically (Recommended)". Recorded as KD-16.
- Running: Phase 1 research and spec (Sonnet). Both were briefed before #41 was answered; reconcile through 01-CONTEXT.md and the planner brief.
- Next: 01-CONTEXT.md, plan, plan check (Opus).
- Waiting on owner: nothing.
