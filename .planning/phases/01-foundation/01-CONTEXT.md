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

### Claude's Discretion

Web framework, SQLite library and migration tool, Discord library, test runner, how the
first admin is named at install, how secrets are stored at rest. See 01-RESEARCH.md.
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
