---
roles: [Admin, Board member, Team member]
summary: Self-hosted governance for Google Workspace organisations. Decisions, meetings and a daily Discord brief, administered by Claude.
updated: 2026-12-05
---

# Open Org

## What it is

Open Org is an open source tool a small organisation runs on its own server. It records who
decided what, prepares and follows up meetings, and sends each person one Discord message a day
with what they need to know and do. Its web home page, the Control Centre, gathers links to the
organisation's documents, the health of outstanding work, and system status and settings. It uses the organisation's Google Workspace and Discord, with
Claude doing the administration. The first organisation to use it is the owner's own business.

## Where things stand

Milestone v1.0 (Decisions, meetings and the daily brief) is planned in seven phases. Nothing is
built. Phase 1 (Foundation) is built and reviewed on a branch but not merged or installed, so nothing is
live. Waiting on the owner: build the Docker image, run the live checklist against real Google,
Discord and Claude accounts, and say where the branch merges. Phase 2 (Daily brief) is specced.

## What people can do today

Nothing is live yet.

### Admin

- Nothing yet.

### Board member

- Nothing yet.

### Team member

- Nothing yet.

## Coming next

- **Admin**: install Open Org, sign in with Google, connect Discord and Claude, manage the user registry, and see system status in the Control Centre (Phase 1).
- **Board member** and **Team member**: link a Discord account and find the organisation's links and help in the Control Centre (Phase 1), then receive a daily brief (Phase 2).

## Glossary

- **ARCI**: for a decision or a responsibility, who is Accountable (one person, owns the outcome), Responsible (does the work), Consulted (asked before) and Informed (told after).
- **ARCI map**: the standing list of the organisation's areas and responsibilities with the ARCI people for each.
- **Control Centre**: the home page of Open Org's web UI: links to the organisation's Drive folders, calendars and Discord channels, the health of outstanding work, help pages, and (for admins) system status and settings.
- **Work health**: counts of open and overdue decisions, meeting actions and deadlines, and who holds them.
- **User registry**: one record per person, keyed on their Google Workspace user, holding their usernames and IDs in Discord, the WordPress website and Trello, so Open Org addresses the right person in each tool.
- **Daily brief**: the one Discord direct message each person gets on a working morning: today's meetings, links, to-dos and decisions that concern them.
- **Decision log**: the register of decisions, each with its outcome, reasons and ARCI people.
- **Restricted decision**: a decision only the people named on it and admins can see.
- **Managed meeting**: a Google Calendar event Open Org prepares an agenda for and follows up.
- **Board pack**: the agenda, papers and position statements for a board meeting, in one Drive folder.
- **Position statement**: a board member's short written view on an agenda item, given before the meeting.
- **Workspace**: the organisation's Google Workspace account (sign-in, Calendar, Docs, Drive).
- **Claude**: the AI model from Anthropic that writes the brief and drafts documents, using the organisation's own API key.
