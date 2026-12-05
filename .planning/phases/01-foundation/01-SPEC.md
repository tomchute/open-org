# Phase 1: Foundation — Specification

**Created:** 2026-12-05
**Ambiguity score:** within the gate (≤ 0.20). Constraint Clarity is now above its minimum: the owner decisions D-01 to D-20 in `01-CONTEXT.md` settle the Google access model and the secret and install-configuration handling.
**Requirements:** 9 locked (FOUND-01 to FOUND-07, CC-01, CC-02). **Amended 2026-12-05** to match decisions D-01 to D-20 in `01-CONTEXT.md`; where this spec and a D-NN disagree, the D-NN wins. The former assumptions A1 to A8 are resolved or retired (see "Resolved questions").

## Goal

An admin goes from an empty server to a working Open Org install: one container and one data volume, Google sign-in limited to the Workspace domain, a user registry filled from the Workspace directory with one role per person, a Discord bot that can message each person who has linked their account, a Claude connection that works with the organisation's own key, and a Control Centre home page that shows admins system status and settings and shows everyone signed in the organisation's links and Open Org's help pages. Every one of those behaviours is proved by automated tests against fakes of Google, Discord and Anthropic.

## Background

Planning stage; there is no application code. What exists is `.planning/PROJECT.md` (scope, constraints, KD-1 to KD-14), `ROADMAP.md` (this phase's goal and eight success criteria), `REQUIREMENTS.md` (the nine requirements, each with a GitHub issue), `STACK.md` (service table with Google, Discord and Anthropic access marked "TBD in Phase 1") and the owner view `docs/owner/phases/01-foundation.md`.

Three facts shape this spec.

- Open Org is self-hosted, one deployment per organisation (KD-1, KD-6), and the repository is public, so nothing about an organisation (domain, Discord server ID, any key) is ever committed.
- The build environment holds no live Google, Discord or Anthropic credentials. Everything must be provable against fakes. What only the owner can check on a real install is listed separately below.
- Issue #41 (how Open Org gets access to Google) is decided (owner, 2026-12-05; KD-15; D-01, D-02): a service account with domain-wide delegation, granted once by the Workspace admin for everyone, with read-only scopes. Phase 1 delegates directory read only. Sign-in stays each person's own Google account (D-03). Issue #40 is decided too (KD-16; D-12).

Terms used here. **Person** means a record in the user registry. **Active** means the person is currently a user in the Workspace directory and not suspended. **Directory** means the Google Workspace user list. **Directory ID** is the immutable user ID the Directory returns; **Subject** is the `sub` claim of the Google ID token; nothing in Open Org assumes the two are equal (D-17). **Boundary** (or **port**) means the single point in the code through which Open Org talks to one external service (Google, Discord, Anthropic), so that tests can replace it with a fake (D-16).

## Roles

| Role | Who | Can do in Phase 1 |
|---|---|---|
| Admin | Runs the install | Everything a Board member and Team member can; see and manage every registry record; change roles; add, change and remove links; open settings and system status; run a directory sync; send a test Discord message; run the Claude connection test |
| Board member | Elected or appointed board | See Control Centre links and help; link their own Discord account; see their own record. No board-specific features exist yet (Phase 5 uses this role) |
| Team member | Everyone else | Same as Board member in Phase 1 |

**First Admin (D-14).** The install is configured with one email address in an environment variable at install time. The first time a person with that email signs in and the registry holds no active Admin, they become Admin. Nobody else is ever promoted by that variable except when the registry has no active Admin (this is the recovery path, see Requirement 6).

**Assigning roles afterwards.** Every new person from the directory starts as Team member. An Admin changes anyone's role from the people page. The last active Admin cannot be demoted or deactivated by an Admin action.

## Requirements

Numbering is this spec's own (1 to 9). The source requirement and its GitHub issue are named in each heading.

1. **Self-hosted install in one container (FOUND-01, #1)**: Open Org runs as one Docker container with one data volume that holds the database and all state; a README takes a fresh server to the sign-in page; backup and restore of the volume is documented and works.
   - Current: Nothing exists: no image, no README install section, no restore procedure.
   - Target: `docker run` with one volume mount and the install environment variables starts the service. Everything that must survive a restart or a restore lives on that volume and nowhere else.
   - Acceptance:
     - AC-1.1 Proved in two layers. (a) Vitest, in process, against fakes: the install environment template that the README links to (`.env.example`, placeholder values) boots the service; `GET /healthz` returns 200, `GET /` for a signed-out visitor redirects (302) to the sign-in page, and the sign-in page returns 200 and contains a "Sign in with Google" control. (b) A container job outside the default offline suite (`scripts/container-smoke.sh`, run in CI on a runner with only Docker): the install commands extracted from the README's install section, with placeholder values for secrets, start the container with exactly one volume (`docker inspect` reports one mount); `GET /healthz` returns 200 within 30 seconds; the process runs as a non-root user. [container layer: needs Docker]
     - AC-1.2 Starting with a required install variable missing (base URL, Workspace domain, first-Admin email, Google client ID and secret, service-account key, delegated admin email, Discord bot token, Discord client ID and secret, session secret; each secret either directly or as a `_FILE` path, D-13, D-14) exits non-zero within 10 seconds and prints, on stderr, the name of each missing variable and no secret value. A Workspace domain that is not a valid domain name, or a base URL that is not `https` (except `localhost`), is refused the same way. The Anthropic key and the Claude model ID are optional at start (AC-5.1). (Review fix A-5, B-2, A-8: a session secret shorter than 32 characters, and a sync interval outside 5 to 1440 minutes, are refused the same way.)
     - AC-1.3 Restore test. Against fakes: sign in as the first Admin, sync a fake directory of 5 people (the first Admin's email is one of the 5), link one fake Discord account, add one link, change the time zone. Stop the app, back up with the documented backup command, restore into a new empty data directory from that archive, start a second instance with the same install variables. The same Admin signs in; `GET /api/people` returns the same 5 people with the same roles; the Discord link is present; the link and the time zone are present; "Test Claude connection" succeeds against the fake using the key from the environment. The restore command and the README tell the person to stop Open Org first; restore does not detect a running instance (D-21). (Review fix B-4: restore refuses a file that is not an Open Org backup, and a backup made by a newer version, before changing anything.)
     - AC-1.4 removed (D-13): the Claude key is not stored in the database, so there is nothing to decrypt after a restore. Replaced by AC-1.6.
     - AC-1.5 Stopping the container during a directory sync and restarting it leaves the database openable and the people list equal to its state before the sync started or after it finished, never half-applied.
     - AC-1.6 (D-13) Secrets are never on the volume. With sentinel values set for every secret in the install environment, after a sign-in, a sync, a Discord link, a test message and a Claude test, the database file and a backup archive produced by the backup command contain none of the sentinel values (asserted by reading the bytes and checking for each sentinel).

2. **Google sign-in limited to the Workspace domain (FOUND-02, #2)**: A person signs in with their Google account. Accounts outside the configured Workspace domain are refused. Open Org has no passwords of its own.
   - Current: No sign-in exists.
   - Target: Signing in succeeds only for an account whose verified email is in the configured domain (D-03) and who has an active registry record, matched by verified primary email (D-17), or is the first Admin (D-14). Everything else is refused with a plain message that does not reveal whether the record exists.
   - Acceptance (all against a fake Google sign-in service that returns configurable identity claims):
     - AC-2.1 A verified `user@example.org` who is an active person (matched by verified primary email, D-17) is signed in, lands on `/` (the Control Centre), and `GET /api/me` returns that person's record.
     - AC-2.2 `user@gmail.com`, `user@example.org.evil.test` and `user@sub.example.org` (when the configured domain is `example.org`) are refused: no session cookie is set, the response status is 403, and the body names the configured domain and nothing else about registry contents.
     - AC-2.3 A response whose email domain matches but whose `email_verified` is false is refused. A response that carries a hosted-domain claim for `example.org` but whose email is outside the domain is refused (the email decides, not the claim). The ID token's hosted-domain (`hd`) claim must also equal the configured domain (D-03): a verified in-domain email with no `hd` claim is refused. Domain comparison ignores letter case.
     - AC-2.4 A sign-in whose state value is missing, replayed after use, not issued by this server, or not matching the browser that started it, or whose ID-token nonce does not match the one issued, is refused and sets no session.
     - AC-2.5 A person whose registry record is inactive (a leaver) cannot sign in even with a valid in-domain Google response (an email held by an inactive old record and an active new record signs in as the active one, AC-3.3), and an existing session of a person who becomes inactive is rejected on its next request (401 and redirect to sign-in) after the next sync (hourly by default), or at once after "Sync now" (D-18).
     - AC-2.6 A domain member who is not yet in the registry (a new starter before the next sync) is refused with a message telling them to ask an Admin to run a sync, unless their email is the first-Admin email (D-18).
     - AC-2.7 No route other than the sign-in page, its callback, `/healthz` and static assets returns 200 to a signed-out request; all others redirect to sign-in (API paths return 401).
     - AC-2.8 Sign-out ends the session: the old session cookie is rejected afterwards.
     - AC-2.9 (D-02, D-03) Sign-in asks Google for exactly `openid email profile` from every role, and no per-person data scope is ever requested; the only delegated scope Open Org asks for in this phase is directory read-only (AC-3.10). Tested by asserting the scopes the fake Google services received.
     - AC-2.10 (D-17) A person whose ID-token subject differs from their directory ID signs in normally when the verified primary email matches; the subject is stored beside the directory ID on first sign-in. A later sign-in for the same record with a different subject is refused and logged. The test uses a fake whose subject and directory ID are deliberately different.

3. **Team directory synced from Google Workspace (FOUND-03, #3)**: The registry's people come from the Workspace directory. It re-syncs on a schedule and on demand, picks up starters and leavers, and leavers lose access and stop receiving messages.
   - Current: No directory read exists.
   - Target: A sync makes the registry match the directory: one record per active directory user keyed on directory ID; a user who is new gets a record (Team member); a user who is suspended, deleted or gone is marked inactive, not deleted; an email change on an existing directory ID updates the email on the same record. The read is made by a service account with domain-wide delegation, directory read-only (D-01, D-02).
   - Acceptance (against a fake directory that returns pages):
     - AC-3.1 A directory of 250 users returned over several pages yields 250 records after one sync, and a second identical sync changes nothing (no new records, `updated_at` unchanged on every record).
     - AC-3.2 After a sync, adding a user to the fake directory and syncing again creates exactly one new record with role Team member. Removing a user, or setting them suspended, and syncing marks that person inactive and keeps their record and linked accounts.
     - AC-3.3 A user whose email changes in the directory but whose Google ID is unchanged keeps the same record and the same role and links; the email is updated. A directory entry that reuses an existing email with a different Google ID creates a separate record and the old one is marked inactive; the registry never holds two active records with the same email.
     - AC-3.4 A user who was inactive and reappears (same directory ID, active) becomes active again with their previous role and links (D-18).
     - AC-3.5 If the directory call fails part-way or returns an authorisation error, the registry is exactly as before, the sync is recorded as failed with a plain reason, and the last successful sync time does not move.
     - AC-3.6 If the directory returns zero users, the sync is treated as failed (AC-3.5 behaviour) and nobody is deactivated.
     - AC-3.7 A scheduled sync runs at the configured interval (default hourly; test with a shortened interval and a controlled clock) and "Sync now" on the people page (Admin only) runs one immediately; two overlapping syncs run once, not twice.
     - AC-3.8 Messages: the messaging boundary refuses to send to an inactive person (fake Discord records zero calls for them) and `GET /api/people` marks them `active: false`.
     - AC-3.9 If a sync leaves no active Admin, the next start of the container (or the next sign-in) re-grants Admin to the first-Admin email if that person is active (see Requirement 6).
     - AC-3.10 (D-01, D-02) The fake directory service receives exactly one delegated scope, directory read-only, and the delegated subject is the configured delegated admin email; no Calendar or Drive scope is requested in this phase.
     - AC-3.11 (D-17) A first-Admin record created at first sign-in, before any sync has attached a directory ID, is matched by email on the next sync: the directory ID is attached to the same record, no second record is created, and the role is kept.

4. **Discord bot and account linking (FOUND-04, #4)**: The organisation adds the Open Org bot to its Discord server. Each person links their Discord account to their Google identity, verified by the person. An Admin can send a test direct message to a linked person.
   - Current: No bot, no linking.
   - Target: A signed-in person starts "Link Discord" from the Control Centre and completes it by proving control of the Discord account; Open Org stores the Discord user ID and username that Discord itself reports. An Admin selects a linked, active person and sends a fixed test message, and sees the result.
   - Acceptance (against a fake Discord with a controllable link authorisation and a message endpoint):
     - AC-4.1 Completing the link flow as person A with the fake Discord reporting ID `1001` and username `alex` stores a Discord linked account on A with ID `1001` and username `alex`, marked verified. The ID and username come from the fake Discord's response, not from any value the browser submitted: submitting a forged ID in the callback request does not change what is stored.
     - AC-4.2 The link flow cannot be completed by a different signed-in person than the one who started it (callback with another session's state is refused).
     - AC-4.3 If Discord ID `1001` is already linked to person B, person A's attempt to link `1001` is refused with a message, and B's link is unchanged.
     - AC-4.4 A person who is not a member of the configured Discord server cannot complete the link and is told to join the server first (D-19).
     - AC-4.5 A person can remove their own Discord link; an Admin can remove anyone's. After removal, lookup by that Discord ID returns nothing and no message can be sent to that person.
     - AC-4.6 An Admin-only action "Send test message" to a linked, active person results in exactly one message to Discord ID `1001`, whose text identifies Open Org and says it is a test, and the Discord settings page shows "Delivered". It needs no approval step and is recorded in the activity log with recipient, kind, time and result (D-12). A Team member or Board member calling the same endpoint gets 403 and the fake Discord records no call.
     - AC-4.7 When the fake Discord refuses delivery (recipient has direct messages closed, bot lacks permission, token invalid, Discord unreachable), the page shows a distinct plain-language reason for each, and nothing is retried more than once without an Admin pressing the button again.
     - AC-4.8 A test message cannot be sent to a person with no Discord link, or to an inactive person; the response is 409 with a reason and the fake Discord records no call.
     - AC-4.9 The Discord bot token and OAuth client secret are read only from the install environment (D-13), never stored in the database, and never appear in any HTTP response body, page or log line (a test sets sentinel values and searches captured responses and logs for them).

5. **Claude connection with the organisation's own key (FOUND-05, #5)**: The organisation's Anthropic API key is supplied in the install environment (D-13) and is never stored in the database or shown. A test call confirms it works; a missing or invalid key is reported plainly. Claude is the only provider (D-10).
   - Current: No Anthropic call exists; STACK.md lists the key as TBD.
   - Target: A Claude connection page (Admin only) shows whether a key and a model ID are present, a "Test connection" button and a status line. There is no key field. The model ID is the install variable `OPEN_ORG_CLAUDE_MODEL` with no default in code and is pinned in `STACK.md` (D-20).
   - Acceptance (against a fake Anthropic service with controllable responses):
     - AC-5.1 With no key in the environment, status is "Not connected: no key set for this install", and Test connection makes no call to Anthropic. With a key but no model ID, status is "Not connected: no model set" and no call is made.
     - AC-5.2 With a key (sentinel `sk-ant-TEST-0000`, supplied as a variable and as a `_FILE` path in two runs) and a model ID, pressing Test connection makes one minimal call to the fake with that key and that model and shows "Connected". The sentinel does not appear in the settings page HTML, in any API response, or in captured logs, at any time, including after a reload and in every error case.
     - AC-5.3 The Claude page shows only whether a key is present; there is no control or API that returns or accepts a key.
     - AC-5.4 With a key the fake rejects as invalid, status reads "Claude rejected this key" and says the key is probably wrong or revoked. With the fake returning rate limit, overloaded or no network, the statuses read respectively "Claude is busy, try again", "Claude is unavailable" and "Cannot reach Claude from this server"; none of these is shown as "invalid key", and none crashes the page.
     - AC-5.5 removed (D-13): the key is replaced or removed by changing the install environment and restarting; the "removed key" state is AC-5.1.
     - AC-5.6 Only an Admin can run the test or open the Claude page (403 for other roles, and the fake records no call).
     - AC-5.7 The code path that calls Anthropic is reachable only through the Anthropic port, and the port has one provider; there is no setting that selects another provider. Verified by the test suite running every Claude call through the fake and a unit test that fails if a second provider is registered.
     - AC-5.8 (D-20) The model ID in the call is exactly the configured value; with no model configured the configuration loader returns no model (no default exists) and AC-5.1 applies.

6. **Roles and admin settings page (FOUND-06, #6)**: Three roles; a settings area for Admins. Editable: Discord server, time zone, working days. Shown read-only: Workspace domain, public base URL and first-Admin email (from the environment, D-14), and for every static secret whether it is present and working, with a test button and never its value (D-13).
   - Current: No roles, no settings.
   - Target: Roles are stored on the registry record (Requirement 7). `/settings` and its API are Admin only, persist the three editable settings, and refuse invalid values with a reason.
   - Acceptance:
     - AC-6.1 A new install with `OPEN_ORG_FIRST_ADMIN_EMAIL=owner@example.org`: the first sign-in by `owner@example.org` makes that person Admin, and the next directory sync attaches their directory ID to the same record (AC-3.11); a first sign-in by `other@example.org` on an empty registry is refused (AC-2.6).
     - AC-6.2 An Admin changes a person's role to Board member, then back to Team member; each change is visible on `GET /api/people` and takes effect on that person's next request (a Board member-only test panel, Requirement 8, appears and then disappears for them without them signing out and in).
     - AC-6.3 An Admin cannot demote or deactivate the only active Admin through the UI or API (409 with a reason). Promoting a second Admin then demoting the first succeeds.
     - AC-6.4 Recovery: if the registry has no active Admin (all left in the directory), then the next start of the container grants Admin to the first-Admin email if that person is active in the registry, and the event is written to the log; if that person is also inactive, the container starts and the sign-in page says "No active admin; see the README recovery section".
     - AC-6.5 Settings validation: time zone must be a valid IANA zone (`Europe/London` accepted, `Mars/Base` refused); working days must be a non-empty subset of Monday to Sunday (default Monday to Friday); Discord server is a server ID the bot is a member of (refused with a reason if the fake Discord says the bot is not in it). A refused value is not saved and the previous value stays. The Workspace domain is not a setting: it is validated at start (AC-1.2).
     - AC-6.6 Saved settings survive restart and the restore test (AC-1.3).
     - AC-6.7 removed (D-14): the Workspace domain comes from the environment and changes only by editing it and restarting; nothing is deactivated by that change.
     - AC-6.8 `GET /settings`, `PUT /api/settings` and the connection-test endpoints return 403 to Board members and Team members, and 401 when signed out.
     - AC-6.9 (D-13, D-14) The settings area shows the Workspace domain, base URL and first-Admin email read-only, and for each of the service-account key, Discord bot token, Discord client secret, Google client secret, Anthropic key and session secret one of "Present" or "Missing", never a value. Each of Google (directory), Discord and Claude has a test button whose result is shown; with sentinel values set, no sentinel appears in any page.
     - AC-6.10 (D-13) With sentinel values set for every secret, requesting every route the application registers, as each role and signed out, returns no sentinel in any body or header, and no registered route returns the service-account key.

7. **Central user registry with linked accounts (FOUND-07, #61)**: One record per Workspace user keyed on email and immutable Google ID, holding linked accounts for Discord, WordPress and Trello (username and that tool's own user ID), managed by Admins in Control Centre settings; each person sees their own record only.
   - Current: Nothing exists; STACK.md describes the intent.
   - Target: Records and linked accounts as in KD-14, with lookup by any external ID returning one person.
   - Acceptance:
     - AC-7.1 A record exposes: directory ID (immutable once set; null only for a first-Admin record before the first sync, D-17), ID-token subject, email, display name, role, active flag, linked accounts. The directory ID of an existing record cannot be changed by any API call or sync (a test attempting an update returns an error and the stored value is unchanged).
     - AC-7.2 A linked account stores tool, username, the tool's user ID, verified flag and date added. An Admin can add, change and remove a WordPress link and a Trello link on any person; each is stored as typed and marked unverified, and Open Org makes no call to WordPress or Trello (the test environment has no network route to either and the test passes).
     - AC-7.3 (D-19) An Admin can remove a Discord link but cannot type one in; an Admin request to create or edit a Discord link directly returns 409 and tells them the person must link it themselves.
     - AC-7.4 `GET /api/registry/lookup?tool=discord&id=1001` (Admin only, and the same function available in-process to later phases) returns exactly one person, the one who holds it, for each of Discord, WordPress and Trello; an unknown ID returns 404; an ID held by an inactive person returns that person with `active: false`.
     - AC-7.5 The same external ID of one tool cannot be on two people (409), while the same numeric ID under different tools (a Discord ID `55` and a Trello ID `55`) is allowed on different people and each lookup returns the right one.
     - AC-7.6 (D-19) A person has at most one linked account per tool (adding a second WordPress link to the same person is refused until the first is removed).
     - AC-7.7 Visibility. A person calling `GET /api/me` receives their own record with their own linked accounts. `GET /api/people`, `GET /api/people/{id}` for someone else, and lookup return 403 to Board members and Team members, and the response body contains no other person's email, ID or link.
     - AC-7.8 A person cannot change their own role, their own WordPress or Trello links, or any field other than removing or re-doing their own Discord link.
     - AC-7.9 A leaver's linked accounts are kept and shown as inactive; they are not returned to any messaging lookup as sendable (AC-3.8); if the same Google user returns (AC-3.4) the links are active again without re-verification (D-18).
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
- A Google Workspace directory read by a service account with domain-wide delegation (directory read-only scope), scheduled and on demand.
- User registry with roles, linked accounts for Discord, WordPress and Trello, lookup by any external ID, change history.
- Discord bot connection, the person-verified Discord link flow, the Admin test message.
- Claude connection test (key and model ID from the install environment).
- Settings: Discord server, time zone and working days editable; Workspace domain, base URL, first-Admin email and the present or missing state of each secret shown read-only.
- Control Centre home, the panel mechanism, the Status panel, the Links panel, the Help panel.
- Fakes for Google, Discord and Anthropic, and the tests that use them.
- Updates to `STACK.md` (access to Google, Discord, Anthropic and the variable names of their secrets) and to `docs/owner/phases/01-foundation.md` (the owner page, by the orchestrator at close-out) in the same change set.

**Out of scope:**
- The daily brief and any scheduled message to people: Phase 2. The only message sent in Phase 1 is the Admin's test message.
- Reading Google Calendar, Drive or Docs: only sign-in identity and the directory are read. Calendar and Drive scopes are added to the delegation by Phase 2 (D-02).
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
- Secrets (D-13): the service-account key, Discord bot token and client secret, Google OAuth client secret, Anthropic key and session secret come from environment variables or `_FILE` paths, never from the database or a form. The Workspace domain, public base URL and first-Admin email also come from the environment (D-14). No secret appears in any response, page or log; the service-account key can read any employee's data within its scopes and is never readable through any route.
- Every call to Google, Discord and Anthropic goes through one boundary per service that tests replace with a fake. No test in the default suite reaches the real internet.
- Every state-changing endpoint checks the caller's role on the server; hiding a control in the page is never the only protection.
- Google access (D-01, D-02, D-03): one service account with domain-wide delegation, authorised once by the Workspace admin; Phase 1 delegates directory read-only. Sign-in is each person's own Google account and asks for identity only (AC-2.9).
- British English in all user-facing text. Dates shown to people use the configured time zone.
- The Control Centre must render for 500 people and 200 links in under 2 seconds on the test runner with fakes (a guard against accidental per-person calls on the home page, not a performance promise).

## Acceptance Criteria

Each roadmap success criterion is pass or fail on the named tests.

- [ ] SC-1 A fresh server reaches a working sign-in page by following the README with one container and one volume (AC-1.1, AC-1.2).
- [ ] SC-2 A Google account outside the Workspace domain is refused and one inside it succeeds (AC-2.1 to AC-2.10).
- [ ] SC-3 The people page lists Workspace users with their role, and a re-sync picks up a new starter and a leaver (AC-3.1 to AC-3.11, AC-6.2).
- [ ] SC-4 A person links their Discord account and an Admin sends a test direct message to them from settings (AC-4.1 to AC-4.9).
- [ ] SC-5 A test call to Claude succeeds with the organisation's own key and a missing or invalid key is reported plainly on the Claude page (AC-5.1 to AC-5.8).
- [ ] SC-6 Backing up and restoring the data volume brings back people, links and settings (AC-1.3, AC-1.5, AC-1.6, AC-6.6).
- [ ] SC-7 The registry holds one record per Workspace user with their Google ID; an Admin manages linked accounts; lookup by any external ID returns the same person; a person sees only their own record (AC-7.1 to AC-7.11).
- [ ] SC-8 Everyone lands on the Control Centre and sees links and help; only Admins see status and settings (AC-8.1 to AC-8.8, AC-9.1 to AC-9.9).
- [ ] SC-9 The whole automated suite (`npm test`) passes on a clean checkout with no network and no credentials, and the number of acceptance criteria with no test is zero. Every test title begins with its AC-id; `scripts/check-traceability.mjs` fails on any AC-id in this file (other than those marked "removed") with no passing test.

**Test boundary.** Every AC above is proved with fakes. The fakes are part of this phase's deliverable and are shared by later phases.

## Live checks only the owner can do after install

Not part of the automated suite; they depend on real Google, Discord and Anthropic accounts. Each is a pass or fail the owner ticks once, and the result goes in `docs/owner/phases/01-foundation.md`.

- [ ] Sign in with a real in-domain Google account; sign in with a personal Gmail account and see it refused.
- [ ] Authorise the service account for domain-wide delegation in the Admin console with exactly the directory read-only scope; run a real directory sync; the people page matches the real Workspace user list; suspend a test user and see them become inactive after a sync; remove the scope from the delegation and see the plain failure message (D-01, D-02).
- [ ] Sign in as a second, non-admin person and confirm there is no Settings entry and no Status panel.
- [ ] Add the bot to the real Discord server; link two real accounts; send a test message and see it arrive; close direct messages on one account and see the plain failure message.
- [ ] Set the real Claude key and model ID in the install environment; Test connection says Connected; set a deliberately wrong key and see the plain message; confirm the key is not visible anywhere (D-13, D-20).
- [ ] Back up the real volume, restore it on a second machine or volume, and sign in.
- [ ] Add one real Drive folder, one calendar and one Discord channel link and open each; confirm that a person without access to the Drive folder still cannot open it (the link did not widen access).
- [ ] Read the Help pages once for wording.
- [ ] Google behaviours research could not verify (D-16): the ID token's `hd` and `email` claims for an account on a secondary domain or alias; whether the ID-token subject equals the Directory ID (Open Org stores both and assumes neither, D-17); an in-domain account's ID token carries `hd` equal to the Workspace domain (Open Org refuses a token without it); the Directory list accepts a page size of 500 and returns `suspended` and `archived` flags; a deleted user disappears from the list; the OAuth consent screen type "Internal" works and the HTTPS redirect URI is accepted; the organisation does not block service-account key creation.
- [ ] Discord behaviours research could not verify (D-16): the bot connects with the Guilds intent only (no privileged intent); the OAuth2 `identify` scope returns the user ID and username; the bot can check membership of a single user in the server without the privileged members intent; a recipient with direct messages closed gives the "direct messages closed" message (error 50007), a bot without permission and an invalid token each give their own message; the first direct message to a person who shares the server arrives.
- [ ] Anthropic behaviours research could not verify (D-16): the configured model ID answers a one-token call; a wrong key gives the "rejected" message; the key supplied through a `_FILE` path is read.
- [ ] Hosting: behind the reverse proxy the sign-in redirect uses the public base URL and cookies carry the Secure attribute; the container starts as a non-root user with a freshly created named volume, and on a host bind mount after the documented ownership fix.

## Resolved questions

Every question the first draft put to the owner is answered. Each is marked with the decision that settles it in `01-CONTEXT.md`. Nothing is left open for the owner before building.

| # | Question | Resolved by | Answer |
|---|---|---|---|
| 1 | How does Open Org get access to Google? (#41) | D-01, D-02, D-03 (KD-15) | A service account with domain-wide delegation, granted once by the Workspace admin for everyone. Read-only; Phase 1 delegates directory read only; Calendar and Drive are added by Phase 2. Sign-in stays each person's own Google account, limited to the domain and checked on the server. The old recommendation (per-person consent) is dropped |
| 2 | Who can see the people list and its roles? | D-07 | Admins see the whole registry; everyone else sees only their own record. A leaver's record and links are kept and marked inactive |
| 3 | Can an Admin type in someone's Discord link? | D-06, D-19 | No. A person verifies their own Discord link by Discord sign-in from their signed-in session and must be in the configured server. An Admin can remove a Discord link but not create or edit one. WordPress and Trello links are Admin-entered, stored only, and make no call to those tools |
| 4 | A domain member not yet in the registry? | D-18 | Refused until the next directory sync, except the first-Admin email |
| 5 | How fast does a leaver lose access, and which directory users count? | D-18 | At the next sync (hourly by default) or on "Sync now"; record and links kept inactive and reactivated if the same Google user returns. All non-suspended directory users count; there is no exclusion filter in this phase (recorded as a backlog request, not decided by any D-NN) |
| 6 | How is the Discord link proved? | D-19 | Discord sign-in (`identify`) from the person's signed-in web session; Open Org stores the ID and username Discord reports; the person must be a member of the configured server |
| 7 | Where does the Claude key live? | D-13, D-10, D-20 | In the install environment (variable or `_FILE` path), never in the database or a form. The settings page shows present or missing and has a test button. This reverses the first recommendation (encrypted key entered in settings). The model ID is a configuration value with no default in code, pinned in `STACK.md` |
| 8 | First Admin by environment variable | D-14 | Confirmed. The Workspace domain, public base URL and first-Admin email come from the environment; the first-Admin email is also the recovery route |
| 9 | How is a person matched between sign-in and the directory? (new) | D-17 | By verified primary email; both directory ID and ID-token subject are stored; nothing assumes they are equal |
| 10 | Link cardinality (new) | D-19 | At most one linked account per tool per person |
| 11 | Approval of the test message (#40) | D-12 (KD-16) | Messages built only from recorded facts and sent to the person they concern go out without approval and are logged; this phase's only such message is the Admin's test message |
| 12 | Stack and fakes | D-15, D-16 | Hono with server-rendered JSX, better-sqlite3 with numbered SQL migrations, google-auth-library, discord.js (Guilds intent only), the Anthropic SDK, Vitest; every external service behind a port with a fake |

Planning follow-ups (not for the owner): `REQUIREMENTS.md` FOUND-05 ("the admin supplies a key") and FOUND-06 (settings page covers the domain and the Claude key) need a one-line edit to match D-13 and D-14, and ROADMAP criterion 5 ("reported plainly on the settings page") now means the Claude page under settings. The two texts on Discord links (FOUND-07 against roadmap criterion 7) agree under D-19.

## Ambiguity Report

| Dimension          | Score | Min  | Status | Notes                                                                 |
|--------------------|-------|------|--------|-----------------------------------------------------------------------|
| Goal Clarity       | 0.85  | 0.75 | ✓      | Eight roadmap criteria and nine requirements map one to one          |
| Boundary Clarity   | 0.90  | 0.70 | ✓      | Explicit out-of-scope list; Calendar, Drive, WordPress, Trello excluded |
| Constraint Clarity | 0.85  | 0.65 | ✓      | Google access model, secret handling, install configuration and sync rules settled by D-01 to D-20; the only remaining assumption is A3 (all non-suspended directory users count) |
| Acceptance Criteria| 0.85  | 0.70 | ✓      | 79 active behavioural criteria, all against fakes; live checks (including every Google and Discord behaviour research could not verify) listed apart |
| **Ambiguity**      | ≤ 0.20 | ≤0.20 | ✓      | No dimension is below its minimum after the owner decisions; Open questions 1 to 7 are resolved |

## Interview Log

Run non-interactively (`--auto` equivalent). No owner answers were available at the time; each question was settled by recommendation and recorded as an assumption. On 2026-12-05 the owner and orchestrator decisions D-01 to D-20 replaced those assumptions; round 6 records the amendment.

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
| 5     | Seed Closer     | How does Open Org get access to Google?               | D-01 to D-03: service account with domain-wide delegation (owner, KD-15) |
| 6     | Amendment       | Secrets, install configuration, matching, link cardinality | D-13 to D-20 (orchestrator): secrets and domain from the environment; match by email; one link per tool |

## Open issues swept (2026-12-05)
| Issue | Decision | Plan | Reason |
|---|---|---|---|
| #41 How does Open Org get access to Google (decision, P2, phase-1) | Closed by owner decision | Phase 1 | Decided 2026-12-05 (KD-15, D-01 to D-03): service account with domain-wide delegation, read-only, directory only in Phase 1. Sets the scopes (AC-2.9, AC-3.10) and the README setup |
| #40 Do scheduled messages need approval before they are sent (decision, P1, phase-2) | Closed by owner decision | Phase 2 | Decided 2026-12-05 (KD-16, D-12): messages built only from recorded facts and sent to the person they concern go out without approval and are logged. Phase 1's only message is the Admin's test message |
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
*Amended: 2026-12-05 to match D-01 to D-20*
*Next step: plan the phase (`01-NN-PLAN.md`); the owner has no open question left before building*
