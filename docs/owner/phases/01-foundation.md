---
phase: 1
milestone: v1.0
status: Building
pr:
summary: Install Open Org on your own server, sign in with Google, see your team and link everyone's Discord account.
owner_action: Build the Docker image (#66), run the README's live checklist, and say where the branch should merge. 
updated_sha: 1d19bc0
---

# Phase 1: Foundation

## What changes for people

- **Admin**: installs Open Org, signs in with their Workspace account, connects Discord and Claude, and manages the user registry: each person's Google Workspace user with their linked Discord, WordPress and Trello accounts.
- **Board member**: links their Discord account and can see their own registry record.
- **Team member**: links their Discord account and can see their own registry record.

The Control Centre starts here: the home page of the web UI. Everyone sees links to the organisation's Drive folders, calendars and Discord channels, and Open Org's help pages. Admins also see system status (Google, Discord and Claude connections, who has linked Discord) and settings.

## Status and where it is

Built and reviewed on the branch `claude/festive-planck-ckfoon`; not merged, because the repository has no `main` branch yet, and not installed anywhere. Every check that can run without live accounts passes. Waiting on the owner: build the Docker image (#66), run the live checklist in the README against a real Workspace, Discord server and Claude key, and decide where the branch merges.

## Decisions

### One home page that grows with each phase

- **Admin**: the Control Centre is the web UI's home from the first install, with system status and settings; each later phase adds a panel (owner, 2026-12-05).
- **Board member**, **Team member**: see the links and help panels now, and work-health panels as later phases add them; never settings or anything restricted (owner, 2026-12-05).

### The Workspace admin grants Google access once for everyone

- **Admin**: authorises Open Org once in the Google Admin console; it can then read the staff directory and, from Phase 2, each person's calendar and document comments (owner, 2026-12-05).
- **Board member**, **Team member**: do not have to allow anything themselves. Open Org's server can read their calendar and documents, limited to the read-only permissions the admin granted.

### One registry says who each person is in every tool

- **Admin**: keeps one record per person, keyed on their Google Workspace user, with their Discord, WordPress and Trello usernames and IDs. WordPress and Trello links are stored now and used when those integrations are built (owner, 2026-12-05).
- **Board member**, **Team member**: see their own record; nobody else's linked accounts.

### Work health counts what Open Org already tracks

- **Admin**, **Board member**, **Team member**: from Phase 3 the Control Centre counts open and overdue decisions, and from Phase 4 meeting actions. Phase 1 has no work-health panel. It is not a place to add or manage tasks (owner, 2026-12-05).

### Secrets are set at install, never typed into a page

- **Admin**: supplies the Google, Discord and Claude secrets, the Workspace domain, the public address and the first admin's email when installing. Settings shows whether each is working and has a test button; it never shows a secret (2026-12-05).
- **Board member**, **Team member**: No visible change.

### Each person links their own Discord account

- **Board member**, **Team member**: link Discord from their own page by signing in to Discord, and must be a member of the organisation's server. One Discord, one WordPress and one Trello account each.
- **Admin**: can remove a Discord link but not create one; enters WordPress and Trello links.

### Leavers lose access at the next sync

- **Admin**: the directory syncs hourly and on "Sync now". Someone suspended or removed in Workspace becomes inactive; their record and links are kept and come back if they return. The first admin is treated like anyone else, and regains the admin role when Open Org next starts if every admin has gone.
- **Board member**, **Team member**: someone in the domain who is not yet in the team list cannot sign in until the next sync.

### Restore needs Open Org stopped first

- **Admin**: the restore command says to stop Open Org first and does not check; it refuses a file that is not an Open Org backup.
- **Board member**, **Team member**: No visible change.

## Safeguards

- Every page and action is checked for each role by a test that walks all routes; a new page with no stated rule fails the test.
- Every form that changes something is protected against forged requests, and no page, log or backup contains a secret; both are checked across the whole app.
- A sync that fails, stops part-way or comes back empty never deactivates anyone.
- A broken Control Centre panel shows an error in its own box and leaves the rest of the page working.
- Two independent reviews found three serious faults before anyone used it (Discord linking blocked by the browser, a sync fault that would have stopped later syncs, a database upgrade fault that could have deleted linked accounts). All three are fixed with tests.
- A final review found that a stranger could have blocked everyone from signing in by flooding the sign-in page; fixed with a test (#71).
- One automated test failed once in thirteen runs and has not been tracked down (#73).
- Not yet proved: the Docker image (#66), the automated checks on GitHub (#67), and anything that needs a real Google, Discord or Claude account.

## Details

Open questions for the owner: whether a reassigned email address should be able to sign in before the next sync (#68), and whether a sync should stop before deactivating many people at once (#69).
