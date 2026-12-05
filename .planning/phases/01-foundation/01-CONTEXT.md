# Phase 1: Foundation — Context

**Gathered:** 2026-12-05
**Status:** Ready for planning

<domain>
## Phase Boundary

A self-hosted install an admin can sign in to with their Workspace account: the user
registry synced from the Workspace directory with linked Discord, WordPress and Trello
accounts, a Discord bot that can message each linked person, a validated Claude key, and
the Control Centre home (links, help, and for admins system status and settings). No daily
brief, no decisions, no meetings.
</domain>

<decisions>
## Implementation Decisions

- **D-01:** (owner, 2026-12-05) Google data access is granted once by the Workspace admin for everyone: a service account with domain-wide delegation, not per-person consent. Issue #41, KD-15.
- **D-02:** (owner, 2026-12-05) Delegated scopes are read-only and the minimum the phase needs. Phase 1 requests directory read only; Calendar and Drive scopes are added by Phase 2.
- **D-03:** (owner, 2026-12-05) Sign-in is still each person's own Google account, limited to the Workspace domain; the domain is verified server-side from the ID token, never from a request parameter.
- **D-04:** (owner, 2026-12-05) One central user registry keyed on the Google Workspace user (email and immutable Google ID) holds linked accounts for Discord, WordPress and Trello, each with a username and that tool's user ID. KD-14.
- **D-05:** (owner, 2026-12-05) The linked-accounts list is general, so another tool can be added without a schema change, and looking a person up by any external ID returns one record.
- **D-06:** (owner, 2026-12-05) Each person verifies their own Discord link; an admin enters WordPress and Trello links, which Phase 1 only stores. No WordPress or Trello API calls in this phase.
- **D-07:** (owner, 2026-12-05) Admins see the whole registry; every other person sees only their own record. A leaver's record and links are kept and marked inactive.
- **D-08:** (owner, 2026-12-05) The Control Centre is the web UI's home page from this phase and is built from panels so each later phase adds one. KD-13.
- **D-09:** (owner, 2026-12-05) System status and settings are visible to admins only; links and help pages to everyone signed in. A link never widens access to the Google content behind it.
- **D-10:** (owner, 2026-12-05) Claude is the only AI provider, with the organisation's own key, which is never shown again after entry. KD-5.
- **D-11:** (owner, 2026-12-05) One Docker container, one data volume, SQLite for structure. KD-3.
- **D-12:** (owner, 2026-12-05) Messages built only from recorded facts and sent to the person they concern go out without approval and are logged; this phase's only such message is the admin's test direct message. Issue #40, KD-16.
- **D-13:** (orchestrator, 2026-12-05) Static secrets (service-account key, Discord bot token and client secret, Google OAuth client secret, Anthropic key, session secret) come from environment variables or `_FILE` paths, never from the database or the UI. The settings page shows whether each is present and working and has a test button; it never displays a secret. This narrows FOUND-05 and FOUND-06: the admin supplies the Claude key at install, not in a form.
- **D-14:** (orchestrator, 2026-12-05) The Workspace domain, the public base URL and the first admin's email come from the environment, because sign-in must work before any settings page can be reached. The first-admin email is also the recovery route if every admin leaves.
- **D-15:** (orchestrator, 2026-12-05) Stack as recommended in 01-RESEARCH.md: Hono with server-rendered JSX and no client JavaScript, better-sqlite3 with numbered SQL migrations, google-auth-library, discord.js with the Guilds intent only, the official Anthropic SDK, Vitest. Versions are pinned at install time by the first build plan and recorded in STACK.md.
- **D-16:** (orchestrator, 2026-12-05) Every external service sits behind a port with a fake, so each success criterion is proved offline. Google and Discord behaviour could not be checked against live documentation from the build environment; each such assumption is listed in the owner's live checklist.
- **D-17:** (orchestrator, 2026-12-05) A person is matched between sign-in and the directory by verified primary email, and both the directory user ID and the ID-token subject are stored; nothing may assume the two are equal.
- **D-18:** (orchestrator, 2026-12-05) A domain member not yet in the registry is refused sign-in until the next directory sync, except the first-admin email. Leavers lose access at the next sync (hourly by default) or on "Sync now"; their record and links are kept inactive and are reactivated if the same Google user returns.
- **D-19:** (orchestrator, 2026-12-05) At most one linked account per tool per person. Discord linking is by Discord sign-in from the person's signed-in web session, and the person must be a member of the configured server. An admin can remove a Discord link but not create one.
- **D-20:** (orchestrator, 2026-12-05) The model ID used for the Claude test call is a configuration value with no default baked into code; it is pinned in STACK.md.
- **D-21:** (orchestrator, 2026-12-05) Restore does not detect a running instance; the CLI and README tell the person to stop Open Org first.

### Claude's Discretion

File layout, route names, panel interface shape, migration numbering, wording of help pages.
</decisions>

<specifics>
## Specific Ideas

- The service-account credential can read any employee's data within its scopes. Treat it as
  the most sensitive secret: never logged, never returned by any route, documented in the
  install guide with how to revoke it.
- No live Google, Discord or Anthropic credentials exist where this is built. Every success
  criterion is proved by tests against fakes; live checks are a short owner checklist.
</specifics>

<deferred>
## Deferred Ideas

- WordPress integration (#62), Trello integration (#63).
- Calendar and Drive scopes (Phase 2).
</deferred>
