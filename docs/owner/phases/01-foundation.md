---
phase: 1
milestone: v1.0
status: Planned
pr:
summary: Install Open Org on your own server, sign in with Google, see your team and link everyone's Discord account.
owner_action: 
updated_sha:
---

# Phase 1: Foundation

## What changes for people

- **Admin**: installs Open Org, signs in with their Workspace account, connects Discord and Claude, and manages the user registry: each person's Google Workspace user with their linked Discord, WordPress and Trello accounts.
- **Board member**: links their Discord account and can see their own registry record.
- **Team member**: links their Discord account and can see their own registry record.

The Control Centre starts here: the home page of the web UI. Everyone sees links to the organisation's Drive folders, calendars and Discord channels, and Open Org's help pages. Admins also see system status (Google, Discord and Claude connections, who has linked Discord) and settings.

## Status and where it is

Planned. Not yet specced or built. Its features are tracked in the [GitHub milestone](https://github.com/tomchute/open-org/milestone/1).

## Decisions

### One home page that grows with each phase

- **Admin**: the Control Centre is the web UI's home from the first install, with system status and settings; each later phase adds a panel (owner, 2026-12-05).
- **Board member**, **Team member**: see the links, help and work-health panels, never settings or anything restricted (owner, 2026-12-05).

### The Workspace admin grants Google access once for everyone

- **Admin**: authorises Open Org once in the Google Admin console; it can then read the staff directory and, from Phase 2, each person's calendar and document comments (owner, 2026-12-05).
- **Board member**, **Team member**: do not have to allow anything themselves. Open Org's server can read their calendar and documents, limited to the read-only permissions the admin granted.

### One registry says who each person is in every tool

- **Admin**: keeps one record per person, keyed on their Google Workspace user, with their Discord, WordPress and Trello usernames and IDs. WordPress and Trello links are stored now and used when those integrations are built (owner, 2026-12-05).
- **Board member**, **Team member**: see their own record; nobody else's linked accounts.

### Work health counts what Open Org already tracks

- **Admin**, **Board member**, **Team member**: the Control Centre shows open and overdue decisions, meeting actions and deadlines. It is not a place to add or manage tasks (owner, 2026-12-05).

## Safeguards

None yet; added by the phase's reviews.
