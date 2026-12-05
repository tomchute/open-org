# Project: Open Org

## What This Is

Open Org is an open source, self-hosted tool that runs the governance of a small
organisation: who decides what, how meetings are prepared and recorded, and who
needs to know. It sits on the tools the organisation already uses (Google
Workspace and Discord) and uses Claude to do the administration. The first user
is the owner's own business.

## Core Value

Every person gets one daily Discord message telling them what is happening
today, what they must do and which decisions affect them, with a link to each
source. Decisions are recorded once and reach the people who were consulted or
need to be informed without anyone chasing.

## Why

Organisations of every type share the same problems: unclear decision making,
communication gaps next to an information fire hose, friction between
departments, disconnected tools, bottlenecks, and reliance on individuals to
hold it all together. The long-term product ("the business operating system")
covers team administration, meetings, a forum, daily summaries, project
management, compliance, business methodology and AI consultants. v1.0 delivers
the decision and meeting loop and the daily brief; the rest is backlog.

## Requirements

Full list with phase mapping: `REQUIREMENTS.md`. Summary of v1.0:

- **FOUND** Self-hosted install, Google sign-in limited to the Workspace domain,
  a central user registry (each Workspace user with their linked Discord,
  WordPress and Trello usernames and IDs), Discord bot, Claude connection.
- **CC** The Control Centre: the home page of the web UI, with links to the
  organisation's native content, the health of outstanding work, help pages,
  and system status and settings. Starts in Phase 1; gains a panel each phase.
- **BRIEF** A daily per-person Discord message with today's meetings, links and
  to-dos, written by Claude from collected facts. Grows a section each phase.
- **DEC** A decision log: each decision names its Accountable, Responsible,
  Consulted and Informed people, who are notified in Discord.
- **MEET** Meetings: agenda Doc from a Calendar event, input gathered
  beforehand, decisions and actions captured into the log.
- **BOARD** Lightweight board decisions: board pack, position statements,
  recorded outcome and minutes.
- **PREP** A meeting preparation agent that researches, chases input and drafts.
- **ARCI** The standing ARCI map, pre-filled from decision history and
  confirmed by each person.

## Constraints

- Google Workspace organisations only. Discord is the only chat platform.
- Self-hosted, one deployment per organisation, one Docker container.
- Structure (people, decisions, ARCI) in SQLite. Content (agendas, minutes,
  board packs) as Google Docs in Drive; meetings in Google Calendar.
- TypeScript on Node. AGPL-3.0.
- Claude is the only AI provider; the organisation supplies its own API key.
- Anything an agent sends on someone's behalf, or changes in Docs, Drive or
  Calendar, is approved by a person first. Scheduled messages built only from
  collected facts and sent to the person they concern (the daily brief,
  decision notices, deadline reminders) go out automatically and are logged; an
  admin can pause them (KD-16).
- Google access is one grant by the Workspace admin for everyone (a service
  account with domain-wide delegation), read-only scopes only, listed in
  `STACK.md`. That credential can read any employee's calendar and documents,
  so it is the most sensitive secret in the install (KD-15).

## Delivery Posture

Solo owner, first user is his own business. Simple and solid over complete:
prefer the organisation's existing tools (Calendar, Docs, Drive, Discord) to
custom code, and prefer deletion to configuration. The web UI is thin: the Control Centre (links, work health, help, status,
settings), the decision register and the ARCI map. The Control Centre points
at native Google content and counts what Open Org already tracks; it does not
copy documents or become a place to manage tasks. Day-to-day use happens in
Discord and Google. Every phase
must be usable on its own in the owner's business before the next starts. No
task manager, no built-in forum, no multi-tenant hosting, no second AI provider
or chat platform until v1.0 is in daily use. A feature that needs its own
screen must justify why a Doc, a Calendar event or a Discord message will not do.

## Out of Scope (v1.0)

- Built-in forum, Slack, email delivery of briefs.
- A task manager. To-dos are derived from decisions, meeting actions and
  Google; they are not a list people maintain in Open Org.
- Project management (later: link out to GitHub Projects or similar).
- Formal board mechanics: quorum, recorded votes, numbered resolutions.
- Compliance and policy library, business methodology library, OKR reports,
  AI consultant programmes, the blog and updates tool.
- Multi-tenant SaaS, non-Google organisations, other AI providers.

## Key Decisions

| ID | Decision | Date |
|----|----------|------|
| KD-1 | First user is the owner's own business; pilots and public polish come after it works there. | 2026-12-04 |
| KD-2 | v1.0 scope is decisions, meetings, daily brief and ARCI. Everything else in the original summary is backlog. | 2026-12-04 |
| KD-3 | SQLite for structure; Google Docs, Drive and Calendar for content. Not Sheets-as-database, not files in git. | 2026-12-04 |
| KD-4 | Thin web UI plus Discord plus Google Docs. No full web app, no bot-only product. | 2026-12-04 |
| KD-5 | AI is core. Claude only, organisation's own key, human approval of agent actions. | 2026-12-04 |
| KD-6 | TypeScript, AGPL-3.0. | 2026-12-04 |
| KD-7 | ARCI items are a two-level starter list (area, then responsibility) the organisation edits. | 2026-12-04 |
| KD-8 | Product name is Open Org. | 2026-12-04 |
| KD-9 | Decisions, board decisions and meetings come before the ARCI map. Each decision carries its own A/R/C/I; the standing map is built later from that history (amends the earlier ARCI-first order). | 2026-12-05 |
| KD-10 | Board decisions are lightweight in v1.0: pack, positions, outcome, minutes. | 2026-12-05 |
| KD-11 | The daily Discord brief is Phase 2 and the spine of the product; each later phase adds a section to it. | 2026-12-05 |
| KD-13 | The Control Centre is the web UI's home from Phase 1 and gains a panel each phase. Work health counts decisions, meeting actions and deadlines Open Org already tracks; it is not a task list. Settings and system status are admin only. | 2026-12-05 |
| KD-14 | One central user registry, keyed on the Google Workspace user, stores each person's linked accounts (username and ID) for Discord, WordPress and Trello, managed in Control Centre settings. Phase 1 stores the WordPress and Trello links only; those integrations are backlog. | 2026-12-05 |
| KD-15 | Google access is granted once by the Workspace admin for everyone, not by each person (issue #41). Read-only scopes, the minimum each phase needs. | 2026-12-05 |
| KD-16 | Messages built only from recorded facts and sent to the person they concern go out without approval; anything drafted in a person's name, or that changes existing Google content, waits for that person (issue #40). | 2026-12-05 |
| KD-12 | ARCI first-time setup is owner first, then each person confirms or disputes their roles. | 2026-12-04 |
