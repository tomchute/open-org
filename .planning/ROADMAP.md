# Roadmap: Open Org

## Overview

v1.0 delivers the decision and meeting loop for one Google Workspace
organisation, with a daily Discord brief as the spine. The brief ships in
Phase 2 using only what Google already knows, and every later phase adds a
section to it. The Control Centre, the home page of the web UI, starts in
Phase 1 with links, help, system status and settings, and gains a panel with
every phase. Decisions carry their own Accountable, Responsible, Consulted
and Informed people from Phase 3; the standing ARCI map comes last and is
pre-filled from that history. Each phase is usable on its own in the owner's
business before the next starts.

Each phase has a GitHub milestone and each requirement a GitHub issue; numbers
are in `REQUIREMENTS.md`.

## Phases

- [ ] **Phase 1: Foundation** - Self-hosted install, Google sign-in, user registry, Discord bot, Claude connection, Control Centre home
- [ ] **Phase 2: Daily brief** - One Discord message per person each morning: today's meetings, links, to-dos
- [ ] **Phase 3: Decision log** - Record a decision with its A/R/C/I, notify the people named, searchable register
- [ ] **Phase 4: Meetings** - Agenda Doc from a Calendar event, input gathered beforehand, decisions and actions captured
- [ ] **Phase 5: Board decisions** - Board pack, position statements, recorded outcome and minutes (lightweight)
- [ ] **Phase 6: Meeting preparation agent** - Claude researches agenda items, chases input, drafts for approval
- [ ] **Phase 7: ARCI map** - Standing map of areas and responsibilities, pre-filled from decisions, confirmed by each person

## Phase Details

### Phase 1: Foundation

**Goal**: An admin can install Open Org on their own server, sign in with their Workspace account, see their team, and the bot can message each person in Discord.
**Depends on**: Nothing (first phase)
**Requirements**: FOUND-01, FOUND-02, FOUND-03, FOUND-04, FOUND-05, FOUND-06, FOUND-07, CC-01, CC-02
**Success Criteria** (what must be TRUE):

  1. A fresh server reaches a working sign-in page by following the README, using one container and one data volume.
  2. Signing in with a Google account outside the configured Workspace domain is refused; inside it succeeds.
  3. The people page lists the Workspace users and their role (Admin, Board member, Team member), and a re-sync picks up a new starter and a leaver.
  4. Each person can link their Discord account, and the admin can send a test direct message to a linked person from the settings page.
  5. With the organisation's own key supplied at install, the settings page's test call to Claude succeeds; a missing or invalid key is reported plainly there, and no page ever shows the key.
  6. Backing up and restoring the data volume brings the install back with people, links and settings intact.
  7. The user registry holds one record per Workspace user with their Google ID, with linked Discord, WordPress and Trello accounts, each storing a username and that tool's user ID. A person links their own Discord account and an admin can only remove it; an admin adds, changes and removes WordPress and Trello links. Looking a person up by any of those IDs returns the same record. A person can see their own record but not anyone else's linked accounts.
  8. After sign-in everyone lands on the Control Centre: it lists the links the admin has added to Drive folders, calendars and Discord channels, and Open Org's help pages. Admins also see connection status for Google, Discord and Claude and reach settings; other roles see neither.

**Plans**: 9 plans in 4 waves

Plans:

- [x] 01-01-PLAN.md — Skeleton: toolchain, configuration, database, ports and fakes, web shell and seams (wave 1)
- [x] 01-02-PLAN.md — User registry, linked accounts, people pages (wave 2)
- [x] 01-03-PLAN.md — Settings, Claude check, Anthropic adapter (wave 2)
- [x] 01-04-PLAN.md — Control Centre home, links, help (wave 2)
- [x] 01-05-PLAN.md — Sign-in, sessions, first Admin, Google sign-in adapter (wave 3)
- [x] 01-06-PLAN.md — Discord link, messaging, settings, adapter (wave 3)
- [x] 01-07-PLAN.md — Directory sync, reconcile, directory adapter (wave 3)
- [x] 01-08-PLAN.md — Status panel, whole-system sweeps, traceability checker (wave 4)
- [x] 01-09-PLAN.md — Main, backup and restore CLI, Docker, README, STACK.md, CI (wave 4)

### Phase 2: Daily brief

**Goal**: Each linked person receives one Discord message each working morning that tells them what is on today and what they need to do, with a link to every source.
**Depends on**: Phase 1
**Requirements**: BRIEF-01, BRIEF-02, BRIEF-03, BRIEF-04, BRIEF-05, BRIEF-06, CC-03
**Success Criteria** (what must be TRUE):

  1. At the configured local time on a working day, each linked person gets exactly one brief by direct message; nobody gets one on a day they have switched off.
  2. The brief lists that person's meetings for the day from Google Calendar, each with its link and any attached agenda or document.
  3. The brief lists to-dos drawn from Google: comments and action items assigned to them in Docs, and invitations awaiting a reply.
  4. Every item in a brief traces to a collected fact and carries a link; a test with a known calendar and Drive shows no item that is not in the source data.
  5. If Google, Discord or Claude is unavailable, the admin is told which and the person gets a plain fallback or nothing, never a partial or invented brief.
  6. A later phase can add a section to the brief without changing the brief's delivery code.
  7. The Control Centre shows admins how many briefs were sent today and which failed, and shows each person their own latest brief.

**Plans**: TBD

### Phase 3: Decision log

**Goal**: Anyone can record a decision once, the people consulted and informed hear about it in Discord, and it can be found again.
**Depends on**: Phase 2
**Requirements**: DEC-01, DEC-02, DEC-03, DEC-04, DEC-05, DEC-06, CC-04
**Success Criteria** (what must be TRUE):

  1. A person records a decision with a title, outcome, reasons, one Accountable person, and any Responsible, Consulted and Informed people, from the web UI or from Discord.
  2. A proposed decision asks its Consulted people for input in Discord; a decided one tells its Informed people the outcome with a link.
  3. The register can be searched by text, person, status and date, and a superseded decision links to the one that replaced it.
  4. A restricted decision is visible only to the people named on it and to admins, in the register, in search and in Discord.
  5. The daily brief shows "decisions waiting on you" and "decisions you should know about" for that person.
  6. The Control Centre shows how many decisions are proposed, awaiting input and overdue, and who holds them; a restricted decision is counted only for people who can see it.

**Plans**: TBD

### Phase 4: Meetings

**Goal**: A meeting on the calendar gets an agenda people have contributed to, and what was decided and agreed leaves the meeting as logged decisions and owned actions.
**Depends on**: Phase 3
**Requirements**: MEET-01, MEET-02, MEET-03, MEET-04, MEET-05, MEET-06, CC-05
**Success Criteria** (what must be TRUE):

  1. Marking a Calendar event or series as managed creates an agenda Doc from a template in the meeting's Drive folder and attaches it to the event.
  2. Attendees are asked in Discord for agenda items before a deadline, and their items appear in the agenda Doc.
  3. Decisions taken in the meeting are entered into the decision log with their A/R/C/I and notified as in Phase 3.
  4. Actions carry an owner and a due date and stay in that owner's daily brief until marked done.
  5. After the meeting a summary with decisions and actions is saved to the Drive folder and sent to attendees.
  6. The daily brief shows "agenda input due" for meetings awaiting that person's items.
  7. The Control Centre links to each upcoming managed meeting's Drive folder and agenda Doc, and shows open and overdue actions by owner.

**Plans**: TBD

### Phase 5: Board decisions

**Goal**: A board meeting has a pack beforehand, a written position from each member, and a recorded outcome and minutes afterwards, visible only to the board.
**Depends on**: Phase 4
**Requirements**: BOARD-01, BOARD-02, BOARD-03, BOARD-04, BOARD-05, CC-06
**Success Criteria** (what must be TRUE):

  1. A meeting marked as a board meeting, its documents and its decisions are visible only to board members and admins.
  2. The board pack (agenda and papers) is collated into one Drive folder and sent to board members a configured number of days before the meeting.
  3. Each board member can submit a position statement per agenda item before the meeting, and all positions are in the pack on the day.
  4. Each board decision records outcome and reasons in the log, and minutes are saved to the board's Drive folder.
  5. Board members' daily briefs show pack and position-statement deadlines; other people's briefs show a board outcome only if they are marked Informed.
  6. The Control Centre shows board members and admins the next board meeting, links to its pack and which position statements are outstanding; other roles do not see the panel.

**Plans**: TBD

### Phase 6: Meeting preparation agent

**Goal**: Claude does the meeting administration: it researches agenda items, chases missing input and drafts positions and notices, and a person approves anything before it is sent.
**Depends on**: Phase 5
**Requirements**: PREP-01, PREP-02, PREP-03, PREP-04, CC-07
**Success Criteria** (what must be TRUE):

  1. For an agenda item the agent writes a briefing note from the organisation's own Drive documents and past decisions, with a link to each source it used.
  2. The agent reminds people whose agenda items, input or position statements are missing as a deadline approaches.
  3. The agent drafts a position statement or decision notice on request, and nothing it drafts is sent or saved to a shared place until a person approves it.
  4. Every agent action (what it read, drafted, sent, and who approved) is in an audit log the admin can read.
  5. The Control Centre shows each person the drafts waiting for their approval, and shows admins recent agent activity with a link to the audit log.

**Plans**: TBD

### Phase 7: ARCI map

**Goal**: The organisation has a standing answer to "who owns this?", built from how it has actually been deciding, and confirmed by the people named.
**Depends on**: Phase 3 (uses decision history; benefits from Phases 4 to 6)
**Requirements**: ARCI-01, ARCI-02, ARCI-03, ARCI-04, ARCI-05, ARCI-06, CC-08
**Success Criteria** (what must be TRUE):

  1. The admin starts from a two-level starter list (area, then responsibility) and can add, rename and remove entries.
  2. Each responsibility has exactly one Accountable person and any number of Responsible, Consulted and Informed people.
  3. The map is pre-filled with suggestions drawn from who has been Accountable, Responsible, Consulted and Informed on past decisions, each marked as a suggestion until accepted.
  4. Each person is asked in Discord to confirm or dispute their roles, and disputes reach the admin.
  5. Anyone can ask "who owns X?" in the web UI or Discord and see a per-person list of what they hold.
  6. A new decision filed under a responsibility is offered that responsibility's Consulted and Informed people by default.
  7. The Control Centre shows responsibilities with no Accountable person, roles not yet confirmed and roles in dispute.

**Plans**: TBD

## Later (not in v1.0)

Tracked as GitHub issues labelled `backlog`: formal board mechanics (quorum,
votes, resolutions), OKR reports, compliance and policy library, business
methodology library, AI consultant programmes, updates blog, Slack, email
delivery, project management links, pilot-organisation install polish.
