---
phase: 2
milestone: v1.0
status: Planned
pr:
summary: Each person gets one Discord message every working morning with today's meetings, links and to-dos.
owner_action: 
updated_sha:
---

# Phase 2: Daily brief

## What changes for people

- **Admin**: sets the send time and working days, and sees whether each brief went out.
- **Board member**: receives a daily brief with today's meetings, document links and to-dos from Google.
- **Team member**: the same daily brief.

The Control Centre gains a daily brief panel. Admins see how many briefs went out today and which failed; each person sees their own latest brief and brief settings.

## Status and where it is

Planned. Not yet specced or built. Its features are tracked in the [GitHub milestone](https://github.com/tomchute/open-org/milestone/2).

## Decisions

### The daily brief comes early and grows

- **Board member**, **Team member**: the brief starts with meetings and to-dos from Google, and gains a section with each later phase (owner, 2026-12-05).
- **Admin**: No visible change.

### Routine messages go out without approval

- **Board member**, **Team member**: the daily brief and other messages built only from recorded facts arrive automatically. Anything Claude drafts in a person's name, or that changes existing Google content, waits for that person to approve (owner, 2026-12-05).
- **Admin**: sees every automatic message in the delivery log and can pause them.

### Open Org keeps no to-do list of its own

- **Board member**, **Team member**: to-dos in the brief come from Google, and later from decisions and meeting actions. They are not added or ticked off in Open Org (owner, 2026-12-05).
- **Admin**: No visible change.

## Safeguards

None yet; added by the phase's reviews.
