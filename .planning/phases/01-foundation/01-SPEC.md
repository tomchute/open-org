# Phase 1: Foundation — Specification

**Created:** 2026-12-05
**Ambiguity score:** 0.20 (gate: ≤ 0.20; Constraint Clarity is below its minimum until issue #41 is decided, see the report)
**Requirements:** 9 locked (FOUND-01 to FOUND-07, CC-01, CC-02), written against the recommended answers in "Open questions for the owner", which are marked as assumptions (A1 to A8)

## Goal

An admin goes from an empty server to a working Open Org install: one container and one data volume, Google sign-in limited to the Workspace domain, a user registry filled from the Workspace directory with one role per person, a Discord bot that can message each person who has linked their account, a Claude connection that works with the organisation's own key, and a Control Centre home page that shows admins system status and settings and shows everyone signed in the organisation's links and Open Org's help pages. Every one of those behaviours is proved by automated tests against fakes of Google, Discord and Anthropic.

## Background

Planning stage; there is no application code. What exists is `.planning/PROJECT.md` (scope, constraints, KD-1 to KD-14), `ROADMAP.md` (this phase's goal and eight success criteria), `REQUIREMENTS.md` (the nine requirements, each with a GitHub issue), `STACK.md` (service table with Google, Discord and Anthropic access marked "TBD in Phase 1") and the owner view `docs/owner/phases/01-foundation.md`.

Three facts shape this spec.

- Open Org is self-hosted, one deployment per organisation (KD-1, KD-6), and the repository is public, so nothing about an organisation (domain, Discord server ID, any key) is ever committed.
- The build environment holds no live Google, Discord or Anthropic credentials. Everything must be provable against fakes. What only the owner can check on a real install is listed separately below.
- Issue #41 (how Open Org gets access to Google) is undecided and its decision "is needed before Phase 1 is specced". This spec does not wait for it. It writes the requirements so that both answers satisfy them, and records a recommendation.

Terms used here. **Person** means a record in the user registry. **Active** means the person is currently a user in the Workspace directory and not suspended. **Directory** means the Google Workspace user list. **Boundary** means the single point in the code through which Open Org talks to one external service (Google, Discord, Anthropic), so that tests can replace it with a fake.

## Roles

| Role | Who | Can do in Phase 1 |
|---|---|---|
| Admin | Runs the install | Everything a Board member and Team member can; see and manage every registry record; change roles; add, change and remove links; open settings and system status; run a directory sync; send a test Discord message; set the Claude key |
| Board member | Elected or appointed board | See Control Centre links and help; link their own Discord account; see their own record. No board-specific features exist yet (Phase 5 uses this role) |
| Team member | Everyone else | Same as Board member in Phase 1 |

**First Admin (assumption A1).** The install is configured with one email address in an environment variable at install time. The first time a person with that email signs in and the registry holds no active Admin, they become Admin. Nobody else is ever promoted by that variable except when the registry has no active Admin (this is the recovery path, see Requirement 6).

**Assigning roles afterwards.** Every new person from the directory starts as Team member. An Admin changes anyone's role from the people page. The last active Admin cannot be demoted or deactivated by an Admin action.

## Requirements

Numbering is this spec's own (1 to 9). The source requirement and its GitHub issue are named in each heading.

1. **Self-hosted install in one container (FOUND-01, #1)**: Open Org runs as one Docker container with one data volume that holds the database and all state; a README takes a fresh server to the sign-in page; backup and restore of the volume is documented and works.
   - Current: Nothing exists: no image, no README install section, no restore procedure.
   - Target: `docker run` with one volume mount and the install environment variables starts the service. Everything that must survive a restart or a restore lives on that volume and nowhere else.
   - Acceptance:
     - AC-1.1 In CI, on a runner with only Docker, the install commands copied verbatim from the README (a script extracts the fenced commands from the README's install section and runs them with placeholder values for secrets) start the container with exactly one volume. `GET /healthz` returns 200 within 30 seconds, and `GET /` for a signed-out visitor redirects (302) to the sign-in page, which returns 200 and contains a "Sign in with Google" control.
     - AC-1.2 Starting the container with a required install variable missing (Workspace domain, first-Admin email, Google client credentials, Discord bot token) exits non-zero within 10 seconds and prints, on stderr, the name of each missing variable and no secret value.
     - AC-1.3 Restore test. Against fakes: sign in as the first Admin, sync a fake directory of 5 people, link one fake Discord account, add one link, change the time zone, save a fake Claude key. Stop the container, archive the volume with the documented backup command, start a second container on a new empty volume restored from that archive, with the same install variables. The same Admin signs in; `GET /api/people` returns the same 5 people with the same roles; the Discord link is present; the link and the time zone are present; "Test Claude connection" succeeds against the fake without the key being re-entered.
     - AC-1.4 Restoring the archive with a different secret-encryption variable than the one used at backup (if A8 holds) fails closed: the settings page reports that the saved Claude key cannot be read and asks for it again; no crash and no key text appears in any response.
     - AC-1.5 Stopping the container during a directory sync and restarting it leaves the database openable and the people list equal to its state before the sync started or after it finished, never half-applied.

2. **Google sign-in limited to the Workspace domain (FOUND-02, #2)**: A person signs in with their Google account. Accounts outside the configured Workspace domain are refused. Open Org has no passwords of its own.
   - Current: No sign-in exists.
   - Target: Signing in succeeds only for an account whose verified email is in the configured domain and who has an active registry record (or is the first Admin, A1). Everything else is refused with a plain message that does not reveal whether the record exists.
   - Acceptance (all against a fake Google sign-in service that returns configurable identity claims):
     - AC-2.1 A verified `user@example.org` who is an active person is signed in, lands on `/` (the Control Centre), and `GET /api/me` returns that person's record.
     - AC-2.2 `user@gmail.com`, `user@example.org.evil.test` and `user@sub.example.org` (when the configured domain is `example.org`) are refused: no session cookie is set, the response status is 403, and the body names the configured domain and nothing else about registry contents.
     - AC-2.3 A response whose email domain matches but whose `email_verified` is false is refused. A response that carries a hosted-domain claim for `example.org` but whose email is outside the domain is refused (the email decides, not the claim). Domain comparison ignores letter case.
     - AC-2.4 A sign-in whose state value is missing, replayed after use, or not issued by this server is refused and sets no session.
     - AC-2.5 A person whose registry record is inactive (a leaver) cannot sign in even with a valid in-domain Google response, and an existing session of a person who becomes inactive is rejected on its next request (401 and redirect to sign-in) after the next sync, or at once after an on-demand sync (assumption A5).
     - AC-2.6 A domain member who is not yet in the registry (a new starter before the next sync) is refused with a message telling them to ask an Admin to run a sync, unless their email is the first-Admin email (assumption A4).
     - AC-2.7 No route other than the sign-in page, its callback, `/healthz` and static assets returns 200 to a signed-out request; all others redirect to sign-in (API paths return 401).
     - AC-2.8 Sign-out ends the session: the old session cookie is rejected afterwards.
     - AC-2.9 Nothing in this phase asks Google for any permission beyond identity (name, email, Google ID) from a Team member or Board member, and beyond identity plus read-only directory from an Admin. Tested by asserting the scopes the fake Google service received in each sign-in.

3. **Team directory synced from Google Workspace (FOUND-03, #3)**: The registry's people come from the Workspace directory. It re-syncs on a schedule and on demand, picks up starters and leavers, and leavers lose access and stop receiving messages.
   - Current: No directory read exists.
   - Target: A sync makes the registry match the directory: one record per active directory user keyed on Google ID; a user who is new gets a record (Team member); a user who is suspended, deleted or gone is marked inactive, not deleted; an email change on an existing Google ID updates the email on the same record.
   - Acceptance (against a fake directory that returns pages):
     - AC-3.1 A directory of 250 users returned over several pages yields 250 records after one sync, and a second identical sync changes nothing (no new records, `updated_at` unchanged on every record).
     - AC-3.2 After a sync, adding a user to the fake directory and syncing again creates exactly one new record with role Team member. Removing a user, or setting them suspended, and syncing marks that person inactive and keeps their record and linked accounts.
     - AC-3.3 A user whose email changes in the directory but whose Google ID is unchanged keeps the same record and the same role and links; the email is updated. A directory entry that reuses an existing email with a different Google ID creates a separate record and the old one is marked inactive; the registry never holds two active records with the same email.
     - AC-3.4 A user who was inactive and reappears (same Google ID, active) becomes active again with their previous role and links.
     - AC-3.5 If the directory call fails part-way or returns an authorisation error, the registry is exactly as before, the sync is recorded as failed with a plain reason, and the last successful sync time does not move.
     - AC-3.6 If the directory returns zero users, the sync is treated as failed (AC-3.5 behaviour) and nobody is deactivated.
     - AC-3.7 A scheduled sync runs at the configured interval (default hourly; test with a shortened interval and a controlled clock) and "Sync now" on the people page (Admin only) runs one immediately; two overlapping syncs run once, not twice.
     - AC-3.8 Messages: the messaging boundary refuses to send to an inactive person (fake Discord records zero calls for them) and `GET /api/people` marks them `active: false`.
     - AC-3.9 If a sync leaves no active Admin, the next start of the container (or the next sign-in) re-grants Admin to the first-Admin email if that person is active (see Requirement 6).

4. **Discord bot and account linking (FOUND-04, #4)**: The organisation adds the Open Org bot to its Discord server. Each person links their Discord account to their Google identity, verified by the person. An Admin can send a test direct message to a linked person.
   - Current: No bot, no linking.
   - Target: A signed-in person starts "Link Discord" from the Control Centre and completes it by proving control of the Discord account; Open Org stores the Discord user ID and username that Discord itself reports. An Admin selects a linked, active person and sends a fixed test message, and sees the result.
   - Acceptance (against a fake Discord with a controllable link authorisation and a message endpoint):
     - AC-4.1 Completing the link flow as person A with the fake Discord reporting ID `1001` and username `alex` stores a Discord linked account on A with ID `1001` and username `alex`, marked verified. The ID and username come from the fake Discord's response, not from any value the browser submitted: submitting a forged ID in the callback request does not change what is stored.
     - AC-4.2 The link flow cannot be completed by a different signed-in person than the one who started it (callback with another session's state is refused).
     - AC-4.3 If Discord ID `1001` is already linked to person B, person A's attempt to link `1001` is refused with a message, and B's link is unchanged.
     - AC-4.4 A person who is not a member of the configured Discord server cannot complete the link and is told to join the server first (assumption A6).
     - AC-4.5 A person can remove their own Discord link; an Admin can remove anyone's. After removal, lookup by that Discord ID returns nothing and no message can be sent to that person.
     - AC-4.6 An Admin-only action "Send test message" to a linked, active person results in exactly one message to Discord ID `1001`, whose text identifies Open Org and says it is a test, and the settings page shows "Delivered". A Team member or Board member calling the same endpoint gets 403 and the fake Discord records no call.
     - AC-4.7 When the fake Discord refuses delivery (recipient has direct messages closed, bot lacks permission, token invalid, Discord unreachable), the page shows a distinct plain-language reason for each, and nothing is retried more than once without an Admin pressing the button again.
     - AC-4.8 A test message cannot be sent to a person with no Discord link, or to an inactive person; the response is 409 with a reason and the fake Discord records no call.
     - AC-4.9 The Discord bot token is read only from the install environment, never stored in the database, and never appears in any HTTP response body, page or log line (a test sets a sentinel token and searches captured responses and logs for it).

5. **Claude connection with the organisation's own key (FOUND-05, #5)**: The Admin supplies an Anthropic API key; it is stored as a secret and never shown again; a test call confirms it works; a missing or invalid key is reported plainly. Claude is the only provider.
   - Current: No Anthropic call exists; STACK.md lists the key as TBD.
   - Target: Settings has a "Claude connection" section with a key field (write-only), a "Test connection" button and a status line.
   - Acceptance (against a fake Anthropic service with controllable responses):
     - AC-5.1 With no key saved, status is "Not connected: no key saved", and Test connection makes no call to Anthropic.
     - AC-5.2 Saving a key (sentinel `sk-ant-TEST-0000`) and pressing Test connection makes one minimal call to the fake with that key and shows "Connected". The saved sentinel does not appear in the settings page HTML, in any API response, or in captured logs, at any time, including after a reload and in error cases.
     - AC-5.3 The settings page shows only that a key is saved and when; there is no control or API that returns it.
     - AC-5.4 With a key the fake rejects as invalid, status reads "Claude rejected this key" and says the key is probably wrong or revoked. With the fake returning rate limit, overloaded or no network, the statuses read respectively "Claude is busy, try again", "Claude is unavailable" and "Cannot reach Claude from this server"; none of these is shown as "invalid key", and none crashes the page.
     - AC-5.5 Replacing the key replaces it (the old key is no longer used in the next test call); removing it returns to AC-5.1.
     - AC-5.6 Only an Admin can save, replace, remove or test the key (403 for other roles, and the fake records no call).
     - AC-5.7 The code path that calls Anthropic is reachable only through the Anthropic boundary, and the boundary has one provider; there is no setting that selects another provider. Verified by the test suite running every Claude call through the fake and a unit test that fails if a second provider is registered.

6. **Roles and admin settings page (FOUND-06, #6)**: Three roles; a settings page for Admins covering Workspace domain, Discord server, Claude key, time zone and working days.
   - Current: No roles, no settings.
   - Target: Roles are stored on the registry record (Requirement 7). `/settings` and its API are Admin only and persist the five settings; invalid values are refused with a reason.
   - Acceptance:
     - AC-6.1 A new install with `OPEN_ORG_FIRST_ADMIN_EMAIL=owner@example.org` (name illustrative; final variable names are set at planning): the first sign-in by `owner@example.org` makes that person Admin and triggers the first directory sync; a first sign-in by `other@example.org` on an empty registry is refused (AC-2.6).
     - AC-6.2 An Admin changes a person's role to Board member, then back to Team member; each change is visible on `GET /api/people` and takes effect on that person's next request (a Board member-only test panel, Requirement 9, appears and then disappears for them without them signing out and in).
     - AC-6.3 An Admin cannot demote or deactivate the only active Admin through the UI or API (409 with a reason). Promoting a second Admin then demoting the first succeeds.
     - AC-6.4 Recovery: if the registry has no active Admin (all left in the directory), then the next start of the container grants Admin to the first-Admin email if that person is active in the registry, and the event is written to the log; if that person is also inactive, the container starts and the sign-in page says "No active admin; see the README recovery section".
     - AC-6.5 Settings validation: Workspace domain must be a valid domain name (no scheme, path or `@`); time zone must be a valid IANA zone (`Europe/London` accepted, `Mars/Base` refused); working days must be a non-empty subset of Monday to Sunday (default Monday to Friday); Discord server is a server ID the bot is a member of (refused with a reason if the fake Discord says the bot is not in it). A refused value is not saved and the previous value stays.
     - AC-6.6 Saved settings survive restart and the restore test (AC-1.3).
     - AC-6.7 Changing the Workspace domain never deletes or deactivates anyone by itself, and takes effect on the next sign-in; the current session of the Admin who changed it stays valid.
     - AC-6.8 `GET /settings`, `PUT /api/settings` and the connection-test endpoints return 403 to Board members and Team members, and 401 when signed out.

7. **Central user registry with linked accounts (FOUND-07, #61)**: One record per Workspace user keyed on email and immutable Google ID, holding linked accounts for Discord, WordPress and Trello (username and that tool's own user ID), managed by Admins in Control Centre settings; each person sees their own record only.
   - Current: Nothing exists; STACK.md describes the intent.
   - Target: Records and linked accounts as in KD-14, with lookup by any external ID returning one person.
   - Acceptance:
     - AC-7.1 A record exposes: Google ID (immutable), email, display name, role, active flag, linked accounts. The Google ID of an existing record cannot be changed by any API call or sync (a test attempting an update returns an error and the stored value is unchanged).
     - AC-7.2 A linked account stores tool, username, the tool's user ID, verified flag and date added. An Admin can add, change and remove a WordPress link and a Trello link on any person; each is stored as typed and marked unverified, and Open Org makes no call to WordPress or Trello (the test environment has no network route to either and the test passes).
     - AC-7.3 Per assumption A7, an Admin can remove a Discord link but cannot type one in; an Admin request to create or edit a Discord link directly returns 409 and tells them the person must link it themselves.
     - AC-7.4 `GET /api/registry/lookup?tool=discord&id=1001` (Admin only, and the same function available in-process to later phases) returns exactly one person, the one who holds it, for each of Discord, WordPress and Trello; an unknown ID returns 404; an ID held by an inactive person returns that person with `active: false`.
     - AC-7.5 The same external ID of one tool cannot be on two people (409), while the same numeric ID under different tools (a Discord ID `55` and a Trello ID `55`) is allowed on different people and each lookup returns the right one.
     - AC-7.6 A person has at most one linked account per tool in Phase 1 (adding a second WordPress link to the same person is refused until the first is removed; assumption A7).
     - AC-7.7 Visibility. A person calling `GET /api/me` receives their own record with their own linked accounts. `GET /api/people`, `GET /api/people/{id}` for someone else, and lookup return 403 to Board members and Team members, and the response body contains no other person's email, ID or link.
     - AC-7.8 A person cannot change their own role, their own WordPress or Trello links, or any field other than removing or re-doing their own Discord link.
     - AC-7.9 A leaver's linked accounts are kept and shown as inactive; they are not returned to any messaging lookup as sendable (AC-3.8); if they return (AC-3.4) the links are active again without re-verification.
     - AC-7.10 Adding another tool needs no schema change. A test registers a fake tool named `example-tool` in the list of known tools, links an account for it, looks it up by its ID, and asserts that the database schema version and table definitions are identical before and after.
     - AC-7.11 Every create, change and removal of a linked account or role records who did it and when (visible to Admins on the person's record); the record shows the last 20 such entries.

8. **Control Centre home with system status and settings (CC-01, #53)**: The Control Centre is the home page of the web UI. It is built from panels. Admins see system status and reach settings; other roles see neither.
   - Current: No web UI.
   - Target: `/` renders the Control Centre for any signed-in person, composed of the panels that person's role may see; Phase 1 ships a Status panel (Admin only), a Links panel and a Help panel (everyone).
   - Acceptance:
     - AC-8.1 After sign-in, any role lands on `/`. The page returns 200 and lists the panels their role may see: Admin sees Status, Links, Help and a Settings entry; Board member and Team member see Links and Help only.
     - AC-8.2 A panel is defined by one registration: an ID, a title, the roles that may see it, and a function that supplies its content. A test registers a dummy panel visible to Board members and Admins only, with no change to the home page code; it appears for Board member and Admin, is absent for Team member, and a direct request for its content as a Team member returns 403 (hiding it in the page is not enough).
     - AC-8.3 The Status panel shows three connection lines. Each is one of "Connected", "Not set up" or "Problem: <reason>" with the time of last check:
       - Google: Connected when the last directory sync succeeded; Problem with the sync's reason when it failed; Not set up before the first sync.
       - Discord: Connected when the bot token is accepted and the configured server is reachable; Problem when the fake refuses either; Not set up when no server is configured.
       - Claude: the status from Requirement 5.
       Each line is driven by the fakes in tests, one test per state per line.
     - AC-8.4 The Status panel shows "Last directory sync" as the time of the last successful sync and, if the latest attempt failed, the time and reason of that attempt.
     - AC-8.5 The Status panel shows "N of M people have linked Discord", where M is the number of active people and N the number of active people with a verified Discord link. With the fake directory of 10 active, 2 inactive, 4 linked active and 1 linked inactive, it shows "4 of 10".
     - AC-8.6 "Check now" on the Status panel re-checks Discord and Claude (not Google, which is the sync) and updates the lines; it is Admin only (403 otherwise). Opening the page never itself calls Anthropic (cost) or sends a Discord message; asserted by the fakes recording no such call on a page load.
     - AC-8.7 `GET /api/status` and everything under `/settings` return 403 to Board members and Team members and the page for those roles contains no status text, no settings link and no "Settings" in the navigation.
     - AC-8.8 If the Status data cannot be computed (database error in one panel), the home page still renders the other panels with an error placeholder for the failing one; the response is 200.

9. **Control Centre links and help pages (CC-02, #54)**: Links to the organisation's native content (Drive folders, calendars, Discord channels) added by Admins, and Open Org's own help pages; visible to everyone signed in; a link never widens access to the content behind it.
   - Current: Nothing.
   - Target: Admins manage a list of links; the Links panel shows them to all signed-in people grouped by kind; help pages are static content shipped with the application.
   - Acceptance:
     - AC-9.1 An Admin adds a link with a label (1 to 80 characters), a URL (https only, up to 2,048 characters) and a kind from the fixed list: Drive folder, Calendar, Discord channel, Document, Other. The link then appears in the Links panel for a Team member, grouped by kind and sorted by label.
     - AC-9.2 An Admin can edit and remove a link; the change is visible to a Team member on their next page load. Board members and Team members calling the create, edit or remove endpoints get 403 and nothing changes.
     - AC-9.3 URLs that are not `https` (`javascript:`, `data:`, `http:`, `ftp:`) and malformed URLs are refused with a reason and nothing is saved. Labels are shown as text: a label containing `<script>` is rendered escaped.
     - AC-9.4 Links open in a new tab with no access to the opener (the rendered anchor carries `rel="noopener noreferrer"`).
     - AC-9.5 The links feature makes no call to Google Drive, Calendar or Discord and changes no permission anywhere: after adding, editing and viewing links as an Admin and a Team member, the fake Google and fake Discord record no call other than the sign-in and directory calls already counted (the test asserts the exact call log).
     - AC-9.6 Each link records its source ("added by an Admin" in this phase); the data model has a source field so Open Org can create links itself in later phases, but nothing in this phase does.
     - AC-9.7 The Help panel lists at least these pages, each reachable at its own URL, returning 200 with non-empty body to any signed-in person and a redirect to sign-in when signed out: "Getting started", "Link your Discord account", "Roles: what each person can see", "What Open Org stores about you", "Install, backup and restore". Help pages contain no organisation data and no secret (the same files render identically on any install).
     - AC-9.8 With zero links, the Links panel shows an empty state: for an Admin a prompt to add the first link, for others "Your Admin has not added any links yet".
     - AC-9.9 Adding more than 200 links is refused with a reason (a bound, so the home page stays quick).

## Boundaries

**In scope:**
- One Docker image and one data volume; README install section; documented backup and restore; health endpoint.
- Google sign-in for the configured domain; sessions; sign-out.
- A Google Workspace directory read, scheduled and on demand.
- User registry with roles, linked accounts for Discord, WordPress and Trello, lookup by any external ID, change history.
- Discord bot connection, the person-verified Discord link flow, the Admin test message.
- Claude key storage and the test call.
- Settings: Workspace domain, Discord server, Claude key, time zone, working days.
- Control Centre home, the panel mechanism, the Status panel, the Links panel, the Help panel.
- Fakes for Google, Discord and Anthropic, and the tests that use them.
- Updates to `STACK.md` (access to Google, Discord, Anthropic and the variable names of their secrets) and to `docs/owner/phases/01-foundation.md` in the same change set.

**Out of scope:**
- The daily brief and any scheduled message to people: Phase 2. The only message sent in Phase 1 is the Admin's test message.
- Reading Google Calendar, Drive or Docs: only sign-in identity and the directory are read. Phase 2 and later add those.
- Any WordPress or Trello API call: Phase 1 only stores usernames and IDs (#62, #63 are backlog).
- Any decision, meeting, board, agent, approval or ARCI feature; the work-health panel (it needs decisions and actions to count). The Control Centre's other panels belong to Phases 2 to 7.
- Verifying that a WordPress or Trello username and ID are correct or belong to that person: they are entered by an Admin and only stored.
- Creating, sharing or changing the permissions of any Google content, or Open Org creating Drive folders or links by itself.
- Email sign-in, passwords, multi-factor handling (Google's), and any identity provider other than Google.
- Multiple organisations in one install; a second chat platform; a second AI provider.
- A setup wizard, automatic upgrades between versions and install polish for other organisations (#51); a task manager; project management links (#50).
- Notification preferences, per-person settings (such as brief time), and profile editing beyond linking and unlinking Discord.
- Offsite or scheduled backups: Phase 1 documents and tests a manual backup and restore of the volume.

## Constraints

- Language and licence per `PROJECT.md`: TypeScript on Node, AGPL-3.0, SQLite for structure.
- One container, one volume. No other service (no separate database server, queue or cache) is required to run.
- No secret value or organisation identifier is committed: the repository holds only example values (`example.org`, `1001`, `sk-ant-TEST-0000`).
- Secrets: the Discord bot token, the Google client credentials and the first-Admin email arrive through the install environment; the Claude key is entered by an Admin in settings. No secret appears in any response, page or log, and the Claude key is not stored in plain text on the volume (assumption A8).
- Every call to Google, Discord and Anthropic goes through one boundary per service that tests replace with a fake. No test in the default suite reaches the real internet.
- Every state-changing endpoint checks the caller's role on the server; hiding a control in the page is never the only protection.
- Google access scopes follow the owner's answer to #41 (Open question 1). Under either answer, Phase 1 asks for identity only from Team members and Board members (AC-2.9).
- British English in all user-facing text. Dates shown to people use the configured time zone.
- The Control Centre must render for 500 people and 200 links in under 2 seconds on the test runner with fakes (a guard against accidental per-person calls on the home page, not a performance promise).

## Acceptance Criteria

Each roadmap success criterion is pass or fail on the named tests.

- [ ] SC-1 A fresh server reaches a working sign-in page by following the README with one container and one volume (AC-1.1, AC-1.2).
- [ ] SC-2 A Google account outside the Workspace domain is refused and one inside it succeeds (AC-2.1 to AC-2.9).
- [ ] SC-3 The people page lists Workspace users with their role, and a re-sync picks up a new starter and a leaver (AC-3.1 to AC-3.9, AC-6.2).
- [ ] SC-4 A person links their Discord account and an Admin sends a test direct message to them from settings (AC-4.1 to AC-4.9).
- [ ] SC-5 A test call to Claude succeeds with the organisation's own key and a missing or invalid key is reported plainly on the settings page (AC-5.1 to AC-5.7).
- [ ] SC-6 Backing up and restoring the data volume brings back people, links and settings (AC-1.3 to AC-1.5, AC-6.6).
- [ ] SC-7 The registry holds one record per Workspace user with their Google ID; an Admin manages linked accounts; lookup by any external ID returns the same person; a person sees only their own record (AC-7.1 to AC-7.11).
- [ ] SC-8 Everyone lands on the Control Centre and sees links and help; only Admins see status and settings (AC-8.1 to AC-8.8, AC-9.1 to AC-9.9).
- [ ] SC-9 The whole automated suite (`npm test` or the chosen equivalent, named in the plan) passes on a clean checkout with no network and no credentials, and the number of acceptance criteria with no test is zero (a traceability file maps every AC-id above to a test name, and a check fails on any AC-id with no test).

**Test boundary.** Every AC above is proved with fakes. The fakes are part of this phase's deliverable and are shared by later phases.

## Live checks only the owner can do after install

Not part of the automated suite; they depend on real Google, Discord and Anthropic accounts. Each is a pass or fail the owner ticks once, and the result goes in `docs/owner/phases/01-foundation.md`.

- [ ] Sign in with a real in-domain Google account; sign in with a personal Gmail account and see it refused.
- [ ] Run a real directory sync; the people page matches the real Workspace user list; suspend a test user and see them become inactive after a sync.
- [ ] Sign in as a second, non-admin person and confirm there is no Settings entry and no Status panel.
- [ ] Add the bot to the real Discord server; link two real accounts; send a test message and see it arrive; close direct messages on one account and see the plain failure message.
- [ ] Paste the real Claude key; Test connection says Connected; paste a deliberately wrong key and see the plain message; confirm the key is not visible anywhere afterwards.
- [ ] Back up the real volume, restore it on a second machine or volume, and sign in.
- [ ] Add one real Drive folder, one calendar and one Discord channel link and open each; confirm that a person without access to the Drive folder still cannot open it (the link did not widen access).
- [ ] Read the Help pages once for wording.

## Open questions for the owner

The workflow would interview the owner here. Run non-interactively, each question below carries a recommendation and a worked example, and the spec above is written against the recommendation (marked A1 to A8). Answer by comment on the issue, or by changing the assumption and re-running `/gsd-spec-phase 1`.

1. **How does Open Org get access to Google? (issue #41, decision, P2).** Option A: each person consents when they sign in. Option B: a Workspace admin grants access once for the whole domain, so Open Org can read everyone's Calendar and Drive from day one without anyone clicking.
   - **Recommendation (assumption A0):** Option A for personal data, with the Admin's own consent for the directory read. In Phase 1 only identity is requested of people; Phase 2 asks each person for read-only Calendar and Drive access when they first need the brief. Reason: narrowest standing power, matches "people see their own data", and works without a Workspace super-admin changing domain settings. Cost: a person who has not consented gets no calendar facts until they do, and the Phase 2 brief must say so rather than send an empty brief.
   - **Worked example:** Priya (Team member) signs in on day 1. Under A, Open Org sees her name and email only. In Phase 2 her brief on Monday says "Connect your calendar to see today's meetings" with a link, until she clicks and consents. Under B, her Monday brief would already list her meetings, but Open Org's stored credential could read every person's calendar, including people who never signed in.
   - What changes in this spec if the owner picks B: AC-2.9 (scopes) and the Admin's setup steps in the README (a domain-wide delegation step); the install environment gains a service-account credential; no other requirement changes.

2. **Who can see the people list and its roles? (assumption A2).** Roadmap success criterion 3 says "the people page lists the Workspace users and their role" without saying to whom; FOUND-07 says a person sees only their own record. **Recommendation:** only Admins see the list; Board and Team see their own record. **Example:** Sam (Board member) opens "People" and sees only Sam's own record with Sam's own Discord link; Alex (Admin) sees all 40 people.

3. **Can an Admin type in someone's Discord link? (assumption A7).** Roadmap criterion 7 says an Admin can add, change and remove a Discord, WordPress or Trello link; FOUND-07 and FOUND-04 say Discord links are verified by the person. **Recommendation:** follow FOUND-07: an Admin can remove a Discord link (for example when someone leaves the server) but not add one; the person links it themselves; WordPress and Trello are Admin entered and unverified. **Example:** Alex cannot paste Sam's Discord ID `1001`; Sam must press "Link Discord". If Alex could, a typing mistake would send Sam's messages to a stranger. This also sets one linked account per tool per person in Phase 1 (a person with two Trello accounts is a later change).

4. **What happens to a domain member who is not yet in the registry? (assumption A4).** **Recommendation:** refused until an Admin runs a sync (or the hourly sync runs), because every person must be a directory user and Open Org should not create records by sign-in alone. The first-Admin email is the one exception. **Example:** Jo joins on Monday morning; the last sync was at 08:00; Jo signs in at 09:30 and is told to ask an Admin to run a sync. An Admin presses "Sync now" and Jo gets in at 09:32. The alternative is to create the record on the spot at sign-in; it is friendlier but it lets a suspended user in until the next sync if the sync is late.

5. **How fast must a leaver lose access, and which directory users count? (assumptions A5 and A3).** **Recommendation:** a leaver's session stops working at the next sync (hourly by default) or at once when an Admin presses "Sync now"; all non-suspended users of the primary domain count, including shared mailboxes if Google lists them as users (an Admin can set a person's role but cannot yet exclude one; a filter by organisational unit is a later request). **Example:** Mo's account is suspended at 10:05; the hourly sync is at 10:30; Mo's open browser tab gets a sign-in screen on its next click after 10:30 and Mo gets no further Discord messages. An Admin who cannot wait presses "Sync now" at 10:06.

6. **How is the Discord link proved? (assumption A6).** **Recommendation:** the person signs in to Discord from Open Org's "Link Discord" page and approves a read-only "identify" request; Open Org stores the ID and username Discord reports, and requires that the person is a member of the configured server. **Example:** Sam presses Link Discord, approves, and the card shows "Linked as sam#0 (1001)"; if Sam has not joined the server it says "Join the server first, then try again". The alternative (Sam types a code to the bot) needs the bot to read messages and is more work for the person.

7. **Where does the Claude key live and how is it protected at rest? (assumption A8).** **Recommendation:** entered once in settings, stored encrypted on the volume with a secret provided in the install environment; losing that secret means the Admin enters the key again (AC-1.4). **Example:** the owner restores a backup onto a new machine and forgets to copy the encryption secret; settings says "The saved Claude key cannot be read here. Enter it again." and nothing else breaks. The alternative is to supply the Claude key in the install environment too and drop the settings field; simpler, but then changing the key means restarting the container.

8. **First Admin by environment variable (assumption A1).** Not contested, recorded for confirmation. **Recommendation:** one email address in the install environment; it also acts as recovery if every Admin has left (AC-6.4). **Example:** `owner@example.org` is set at install; Dana is later made Admin by the owner; Dana leaves; the owner still signs in and demotes nobody. If the owner also leaves the organisation, the install is changed by editing the variable and restarting, which is the documented recovery.

Finding not for the owner but for planning: `REQUIREMENTS.md` FOUND-07 and `ROADMAP.md` criterion 7 differ on Discord links (question 3). Whichever way the owner answers, one of the two texts needs a one-line edit in the planning change that follows this spec.

## Ambiguity Report

| Dimension          | Score | Min  | Status | Notes                                                                 |
|--------------------|-------|------|--------|-----------------------------------------------------------------------|
| Goal Clarity       | 0.85  | 0.75 | ✓      | Eight roadmap criteria and nine requirements map one to one          |
| Boundary Clarity   | 0.90  | 0.70 | ✓      | Explicit out-of-scope list; Calendar, Drive, WordPress, Trello excluded |
| Constraint Clarity | 0.60  | 0.65 | ⚠ Below minimum — planner must treat as assumption | Google access model (#41) is open; secret handling (A8) and sync interval are assumptions |
| Acceptance Criteria| 0.80  | 0.70 | ✓      | 75 behavioural criteria, all against fakes; live checks listed apart  |
| **Ambiguity**      | 0.20  | ≤0.20| ⚠      | Passes on the weighted score only; Constraint Clarity is below its minimum until #41 and Open questions 2 to 7 are answered |

## Interview Log

Run non-interactively (`--auto` equivalent). No owner answers were available; each question below was settled by recommendation and recorded as an assumption.

| Round | Perspective     | Question summary                                      | Decision locked (assumption)                          |
|-------|-----------------|-------------------------------------------------------|--------------------------------------------------------|
| 1     | Researcher      | What exists today?                                    | Planning documents only; no code, no integrations      |
| 1     | Researcher      | Who is the first Admin on a fresh install?            | A1: one email in the install environment               |
| 2     | Simplifier      | What is the irreducible core?                         | Sign-in, registry, role, Discord link, Claude test, Control Centre with Status, Links, Help |
| 2     | Simplifier      | Can the people list be Admin only?                    | A2: yes (Open question 2)                              |
| 3     | Boundary Keeper | What is not this phase?                               | No brief, no Calendar or Drive reads, no WordPress or Trello calls, no decisions |
| 3     | Boundary Keeper | Are Google permissions in scope for links?            | No: a link never changes access (AC-9.5)               |
| 4     | Failure Analyst | What if a sync returns nothing or fails part-way?     | Sync fails whole; nobody deactivated (AC-3.5, AC-3.6)  |
| 4     | Failure Analyst | What if every Admin leaves?                           | Recovery by first-Admin email at start (AC-6.4)        |
| 4     | Failure Analyst | What if a Discord ID is reused or forged?             | One ID per tool per person; ID comes from Discord only (AC-4.1, AC-4.3, AC-7.5) |
| 5     | Seed Closer     | Roadmap criterion 7 against FOUND-07 on Discord       | A7: Admins remove, never type, Discord links           |
| 5     | Seed Closer     | How does Open Org get access to Google?               | Not decided: #41; recommendation A0; spec works either way |

## Open issues swept (2026-12-05)
| Issue | Decision | Plan | Reason |
|---|---|---|---|
| #41 How does Open Org get access to Google (decision, P2, phase-1) | Wrap in | Phase 1 | It is this phase's gate: sets the scopes (AC-2.9) and the README setup. Stays open until the owner answers Open question 1; this spec is written to work under either answer. Not closed here |
| #40 Do scheduled messages need approval before they are sent (decision, P1, phase-2) | Defer | Phase 2 | Phase 1 sends only an Admin-initiated test message with fixed text, which needs no approval rule. The exemption for the brief is decided before Phase 2 is specced |
| #62 WordPress website integration (backlog) | Defer | Backlog | Phase 1 stores WordPress username and ID only and makes no WordPress call (AC-7.2); integration is not in v1.0 |
| #63 Trello integration (backlog) | Defer | Backlog | Phase 1 stores Trello username and ID only and makes no Trello call (AC-7.2); not in v1.0 |
| #50 Project management links (backlog) | Defer | Backlog | The Links panel's kinds (Drive folder, Calendar, Discord channel, Document, Other) already allow an admin to link out manually; no GitHub Projects feature is added |
| #51 Install polish for pilot organisations (backlog) | Defer | Backlog | Phase 1 delivers a README install and a documented restore for the owner's own business only; a wizard and upgrade path wait until v1.0 is in daily use |
| #48 Slack as a second chat platform (backlog) | Defer | Backlog | Linked-account list is general (AC-7.10) so a tool can be added later, but no Slack account type or bot is built |
| #49 Email delivery of the daily brief (backlog) | Defer | Backlog | No email sending in Phase 1; the registry holds the Workspace email address already |
| #55, #56, #57, #58, #59, #60 CC-03 to CC-08 Control Centre panels (phases 2 to 7) | Defer | Phases 2 to 7 | Phase 1 supplies only the panel mechanism (AC-8.2); each panel is built in its own phase |
| #7 BRIEF-01 Daily brief by Discord direct message (phase-2) | Defer | Phase 2 | Depends on the linked-account lookup and messaging boundary built here (AC-4.6, AC-7.4); the brief itself is Phase 2 |
| #25 BOARD-01 Board meetings restricted to the board (phase-5) | Defer | Phase 5 | Phase 1 supplies the Board member role and the role-restricted panel check (AC-8.2); no board feature is built |

---

*Phase: 01-foundation*
*Spec created: 2026-12-05*
*Next step: /gsd:discuss-phase 1 — implementation decisions (web framework, scheduler, Discord library, secret storage, fakes design), after the owner answers Open questions 1 to 7*
