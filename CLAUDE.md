# Open Org

Self-hosted governance tool for Google Workspace organisations: decision log,
meetings, board decisions, a daily Discord brief, an ARCI map, and a Control
Centre web home (links, work health, help, system status and settings). Planning
stage; no application code yet.

## Read first

- `.planning/PROJECT.md`: scope, constraints, key decisions and the **Delivery Posture** that `/sense-check` judges plans against.
- `.planning/ROADMAP.md` and `.planning/REQUIREMENTS.md`: the seven phases of v1.0 and their requirements.
- `STACK.md`: services and technology. Read before touching Google, Discord or the Anthropic API; update it in the same PR as any change to them.

## Rules for this repo

- Structured work goes through GSD (`/gsd-*`). Phases are gated by `/pre-execute` and `/post-execute`.
- Every requirement has a GitHub issue (number in `REQUIREMENTS.md`) under its phase's milestone. A PR that completes one says `Fixes #N`.
- Findings, open decisions and spikes are filed as issues, not left in report tables. Labels: `phase-N`, `P1` to `P4`, `feature`, `bug`, `decision`, `spike`, `tech-debt`, `backlog`, `stack:<tag>`.
- Keep the owner view in `docs/owner/` current in the same turn as the event it describes. Roles: Admin, Board member, Team member.
- Never commit to `main`; use a feature branch.
- This repo is public. Never commit an organisation's data, domain, Discord server ID or any key.
- Prefer a Google Doc, a Calendar event or a Discord message to a new screen. Open Org has no task manager and no forum. The Control Centre links to native content and counts what Open Org already tracks; each phase adds one panel to it.
