# Requirements: Open Org

**Defined:** 2026-12-05
**Core value:** see `PROJECT.md`

Each requirement has a GitHub issue under its phase's milestone. A PR that completes one says `Fixes #N`.

## v1.0 Requirements

### Foundation (Phase 1)

- [ ] **FOUND-01**: Self-hosted install in one container. Open Org runs as a single Docker container with one data volume holding the SQLite database. The README takes a fresh server to a working sign-in page. Backup and restore of the volume is documented and tested. ([#1](https://github.com/tomchute/open-org/issues/1))
- [ ] **FOUND-02**: Google sign-in limited to the Workspace domain. People sign in with their Google account. Accounts outside the configured Workspace domain are refused. No separate Open Org passwords. ([#2](https://github.com/tomchute/open-org/issues/2))
- [ ] **FOUND-03**: Team directory synced from Google Workspace. The people list comes from the Workspace directory and re-syncs on a schedule and on demand, picking up starters and leavers. Leavers lose access and stop receiving messages. ([#3](https://github.com/tomchute/open-org/issues/3))
- [ ] **FOUND-04**: Discord bot and account linking. The organisation adds the Open Org bot to its Discord server. Each person links their Discord account to their Google identity. The admin can send a test direct message to a linked person. ([#4](https://github.com/tomchute/open-org/issues/4))
- [ ] **FOUND-05**: Claude connection with the organisation's own key. The organisation's Anthropic API key is supplied at install as a secret (environment variable or secret file), never stored in the database and never shown in the UI. The settings page shows whether it is present and has a test button; a missing or invalid key is reported plainly. Claude is the only provider. ([#5](https://github.com/tomchute/open-org/issues/5))
- [ ] **FOUND-06**: Roles and admin settings page. Three roles: Admin, Board member, Team member. The Workspace domain, public URL and first admin's email are set at install. A settings page, for admins only, shows each connection's state and covers the Discord server, time zone and working days. It never displays a secret. ([#6](https://github.com/tomchute/open-org/issues/6))
- [ ] **FOUND-07**: Central user registry with linked accounts. One record per person, keyed on their Google Workspace user (email and Google ID). Each record holds linked accounts in other tools, storing both the username and that tool's own user ID: Discord, the organisation's WordPress website, and Trello. The registry is managed from Control Centre settings by admins; each person can see their own record. Discord links are verified by the person (FOUND-04); WordPress and Trello links are entered by an admin in Phase 1 and only stored, ready for later integrations to message and capture data for the right person. The linked-account list is general, so another tool can be added without a schema change. A leaver's links are kept but marked inactive. ([#61](https://github.com/tomchute/open-org/issues/61))
- [ ] **CC-01**: Control Centre home with system status and settings. The Control Centre is the home page of the web UI. It shows system status (Google, Discord and Claude connections, last directory sync, how many people have linked Discord) and leads to settings. Status and settings are for admins only. It is built from panels so each later phase can add one. ([#53](https://github.com/tomchute/open-org/issues/53))
- [ ] **CC-02**: Control Centre links and help pages. The Control Centre links out to the organisation's native content: Drive folders, calendars and Discord channels the admin adds, plus the ones Open Org creates in later phases. It also holds Open Org's own help pages. Everyone signed in can see links and help; a link never widens access to the Google content behind it. ([#54](https://github.com/tomchute/open-org/issues/54))

### Daily brief (Phase 2)

- [ ] **BRIEF-01**: Daily brief delivered by Discord direct message. Each linked person gets exactly one brief at a configured local time on working days. A person can pause or change the time for themselves. ([#7](https://github.com/tomchute/open-org/issues/7))
- [ ] **BRIEF-02**: Today's meetings with links. The brief lists the person's meetings for the day from Google Calendar, each with its event link and any attached agenda or document. ([#8](https://github.com/tomchute/open-org/issues/8))
- [ ] **BRIEF-03**: To-dos drawn from Google. The brief lists to-dos that Google already holds for the person: comments and action items assigned to them in Docs, and invitations awaiting a reply. Open Org does not keep its own to-do list. ([#9](https://github.com/tomchute/open-org/issues/9))
- [ ] **BRIEF-04**: Claude writes the brief from collected facts only. Open Org collects the facts; Claude orders and words them. Every item carries a link to its source and nothing appears that is not in the collected data. A fixture test with a known calendar and Drive proves it. ([#10](https://github.com/tomchute/open-org/issues/10))
- [ ] **BRIEF-05**: Delivery status and failure handling. The admin can see whether each person's brief was sent. If Google, Discord or Claude is unavailable the admin is told which, and the person gets a plain fallback or nothing, never a partial or invented brief. ([#11](https://github.com/tomchute/open-org/issues/11))
- [ ] **BRIEF-06**: Brief sections can be added by later phases. The brief is assembled from sections, so decisions, meetings and board phases can each add one without changing delivery. ([#12](https://github.com/tomchute/open-org/issues/12))
- [ ] **CC-03**: Control Centre: daily brief panel. A panel shows how many briefs were sent today, which failed and why. Admins see everyone's; each person sees their own latest brief and their brief settings. ([#55](https://github.com/tomchute/open-org/issues/55))

### Decision log (Phase 3)

- [ ] **DEC-01**: Record a decision with its A/R/C/I. A decision has a title, outcome, reasons, date, links, exactly one Accountable person, and any number of Responsible, Consulted and Informed people. It can be recorded in the web UI or from Discord. ([#13](https://github.com/tomchute/open-org/issues/13))
- [ ] **DEC-02**: Decision status and history. A decision is proposed, awaiting input, decided or superseded. A superseded decision links to its replacement. Changes are kept as history. ([#14](https://github.com/tomchute/open-org/issues/14))
- [ ] **DEC-03**: Notify Consulted and Informed people in Discord. A proposed decision asks its Consulted people for input, with a deadline. A decided one tells its Informed people the outcome with a link. Input given is attached to the decision. ([#15](https://github.com/tomchute/open-org/issues/15))
- [ ] **DEC-04**: Searchable decision register. The register can be searched by text, person, status and date in the web UI, and a decision can be looked up from Discord. ([#16](https://github.com/tomchute/open-org/issues/16))
- [ ] **DEC-05**: Restricted decisions. Decisions are open to the organisation by default. A restricted decision is visible only to the people named on it and to admins, in the register, in search and in Discord. ([#17](https://github.com/tomchute/open-org/issues/17))
- [ ] **DEC-06**: Decisions in the daily brief. The brief gains two sections: decisions waiting on you (input requested, or you are Accountable and it is undecided) and decisions you should know about. ([#18](https://github.com/tomchute/open-org/issues/18))
- [ ] **CC-04**: Control Centre: decisions panel. A panel shows the health of decisions: how many are proposed, awaiting input and overdue, and who holds them, with a link to each. Restricted decisions are counted and shown only to the people who can see them. ([#56](https://github.com/tomchute/open-org/issues/56))

### Meetings (Phase 4)

- [ ] **MEET-01**: Managed meetings with an agenda Doc. Marking a Calendar event or series as managed creates an agenda Google Doc from a template in the meeting's Drive folder and attaches it to the event. ([#19](https://github.com/tomchute/open-org/issues/19))
- [ ] **MEET-02**: Agenda gathering before the meeting. Attendees are asked in Discord for agenda items before a deadline. Their items, with who raised them, appear in the agenda Doc. ([#20](https://github.com/tomchute/open-org/issues/20))
- [ ] **MEET-03**: Capture decisions from a meeting into the log. Decisions taken in the meeting are entered into the decision log with their A/R/C/I and notified as any other decision. ([#21](https://github.com/tomchute/open-org/issues/21))
- [ ] **MEET-04**: Meeting summary saved and sent. After the meeting a summary with decisions and actions is saved to the meeting's Drive folder and sent to attendees in Discord. ([#22](https://github.com/tomchute/open-org/issues/22))
- [ ] **MEET-05**: Actions with an owner and due date. Each action from a meeting has one owner and a due date, and stays in that owner's daily brief until they mark it done. Open actions are listed at the top of the next meeting's agenda. ([#23](https://github.com/tomchute/open-org/issues/23))
- [ ] **MEET-06**: Meetings in the daily brief. The brief gains 'agenda input due' for meetings awaiting the person's items, and 'your actions' from past meetings. ([#24](https://github.com/tomchute/open-org/issues/24))
- [ ] **CC-05**: Control Centre: meetings and actions panel. A panel lists upcoming managed meetings with links to each one's Drive folder and agenda Doc, and shows the health of actions: open, overdue, and by owner. ([#57](https://github.com/tomchute/open-org/issues/57))

### Board decisions (Phase 5)

- [ ] **BOARD-01**: Board meetings restricted to the board. A meeting marked as a board meeting, its documents and its decisions are visible only to board members and admins. ([#25](https://github.com/tomchute/open-org/issues/25))
- [ ] **BOARD-02**: Board pack. The agenda and papers for a board meeting are collated into one Drive folder and sent to board members a configured number of days before the meeting. ([#26](https://github.com/tomchute/open-org/issues/26))
- [ ] **BOARD-03**: Position statements. Each board member can submit a short position per agenda item before the meeting. All positions are in the pack on the day. ([#27](https://github.com/tomchute/open-org/issues/27))
- [ ] **BOARD-04**: Board outcome and minutes. Each board decision records its outcome and reasons in the decision log. Minutes are saved to the board's Drive folder. No quorum, votes or numbered resolutions in v1.0. ([#28](https://github.com/tomchute/open-org/issues/28))
- [ ] **BOARD-05**: Board deadlines in the daily brief. Board members' briefs show pack and position-statement deadlines. Other people see a board outcome only if they are marked Informed. ([#29](https://github.com/tomchute/open-org/issues/29))
- [ ] **CC-06**: Control Centre: board panel. A panel for board members and admins only: the next board meeting, links to the pack and the board's Drive folder, and which position statements are in or outstanding. ([#58](https://github.com/tomchute/open-org/issues/58))

### Meeting preparation agent (Phase 6)

- [ ] **PREP-01**: Briefing notes for agenda items. For an agenda item the agent writes a briefing note from the organisation's own Drive documents and past decisions, with a link to each source. It reads only what the requesting person can already see. ([#30](https://github.com/tomchute/open-org/issues/30))
- [ ] **PREP-02**: Chase missing input. The agent reminds people whose agenda items, decision input or position statements are missing as a deadline approaches. ([#31](https://github.com/tomchute/open-org/issues/31))
- [ ] **PREP-03**: Draft positions and decision notices. On request the agent drafts a position statement or a decision notice for a person to edit. ([#32](https://github.com/tomchute/open-org/issues/32))
- [ ] **PREP-04**: Approval before sending, and an audit log. Nothing the agent drafts is sent or saved to a shared place until a person approves it. Every agent action (what it read, drafted, sent, and who approved) is in an audit log the admin can read. ([#33](https://github.com/tomchute/open-org/issues/33))
- [ ] **CC-07**: Control Centre: agent activity panel. A panel shows drafts waiting for the person's approval, and for admins what the agent has done recently with a link to the audit log. ([#59](https://github.com/tomchute/open-org/issues/59))

### ARCI map (Phase 7)

- [ ] **ARCI-01**: Two-level starter list of areas and responsibilities. Open Org ships an editable starter list: areas (finance, people, sales and so on), each with responsibilities beneath it, such as Finance > Payroll. The admin can add, rename and remove entries. ([#34](https://github.com/tomchute/open-org/issues/34))
- [ ] **ARCI-02**: Assign A/R/C/I to each responsibility. Each responsibility has exactly one Accountable person and any number of Responsible, Consulted and Informed people. ([#35](https://github.com/tomchute/open-org/issues/35))
- [ ] **ARCI-03**: Pre-fill the map from decision history. The map is pre-filled with suggestions drawn from who has been Accountable, Responsible, Consulted and Informed on past decisions. Each is marked as a suggestion until the admin accepts it. ([#36](https://github.com/tomchute/open-org/issues/36))
- [ ] **ARCI-04**: Each person confirms or disputes their roles. Each person is asked in Discord to confirm or dispute the roles assigned to them. Disputes reach the admin. ([#37](https://github.com/tomchute/open-org/issues/37))
- [ ] **ARCI-05**: Who owns X, and what each person holds. Anyone can ask who owns a responsibility in the web UI or Discord, and see a per-person list of what they are Accountable and Responsible for. ([#38](https://github.com/tomchute/open-org/issues/38))
- [ ] **ARCI-06**: New decisions use the map. A new decision filed under a responsibility is offered that responsibility's Accountable, Consulted and Informed people by default. ([#39](https://github.com/tomchute/open-org/issues/39))
- [ ] **CC-08**: Control Centre: ARCI panel. A panel shows the health of the ARCI map: responsibilities with no Accountable person, roles not yet confirmed and roles in dispute, with links into the map. ([#60](https://github.com/tomchute/open-org/issues/60))

## Open decisions

- [#40](https://github.com/tomchute/open-org/issues/40) Do scheduled messages need approval before they are sent? (needed before Phase 2 is specced)
- [#41](https://github.com/tomchute/open-org/issues/41) How does Open Org get access to Google: each person grants it, or the Workspace admin grants it once for everyone? (needed before Phase 1 is specced)

## Later (not in v1.0)

- [#42](https://github.com/tomchute/open-org/issues/42) Formal board mechanics: quorum, recorded votes, numbered resolutions, minute approval
- [#43](https://github.com/tomchute/open-org/issues/43) OKR reports in the daily brief
- [#44](https://github.com/tomchute/open-org/issues/44) Compliance and policy library
- [#45](https://github.com/tomchute/open-org/issues/45) Business methodology library
- [#46](https://github.com/tomchute/open-org/issues/46) AI consultant programmes
- [#47](https://github.com/tomchute/open-org/issues/47) Updates blog for internal announcements
- [#48](https://github.com/tomchute/open-org/issues/48) Slack as a second chat platform
- [#49](https://github.com/tomchute/open-org/issues/49) Email delivery of the daily brief
- [#50](https://github.com/tomchute/open-org/issues/50) Project management links
- [#51](https://github.com/tomchute/open-org/issues/51) Install polish for pilot organisations
- [#52](https://github.com/tomchute/open-org/issues/52) Consultant-led ARCI setup interview
- [#62](https://github.com/tomchute/open-org/issues/62) WordPress website integration
- [#63](https://github.com/tomchute/open-org/issues/63) Trello integration

## Out of Scope

| Feature | Reason |
|---|---|
| Task manager | To-dos come from decisions, meeting actions and Google; a second list would compete with them. |
| Built-in forum | Discord already does this. |
| Multi-tenant hosting | One deployment per organisation keeps data with its owner and the code simple. |
| Other AI providers | One provider until v1.0 is in daily use. |
| Non-Google organisations | v1.0 depends on Workspace sign-in, Calendar, Docs and Drive. |

## Traceability

| Requirement | Phase | Issue | Status |
|---|---|---|---|
| FOUND-01 | Phase 1 | #1 | Pending |
| FOUND-02 | Phase 1 | #2 | Pending |
| FOUND-03 | Phase 1 | #3 | Pending |
| FOUND-04 | Phase 1 | #4 | Pending |
| FOUND-05 | Phase 1 | #5 | Pending |
| FOUND-06 | Phase 1 | #6 | Pending |
| FOUND-07 | Phase 1 | #61 | Pending |
| BRIEF-01 | Phase 2 | #7 | Pending |
| BRIEF-02 | Phase 2 | #8 | Pending |
| BRIEF-03 | Phase 2 | #9 | Pending |
| BRIEF-04 | Phase 2 | #10 | Pending |
| BRIEF-05 | Phase 2 | #11 | Pending |
| BRIEF-06 | Phase 2 | #12 | Pending |
| DEC-01 | Phase 3 | #13 | Pending |
| DEC-02 | Phase 3 | #14 | Pending |
| DEC-03 | Phase 3 | #15 | Pending |
| DEC-04 | Phase 3 | #16 | Pending |
| DEC-05 | Phase 3 | #17 | Pending |
| DEC-06 | Phase 3 | #18 | Pending |
| MEET-01 | Phase 4 | #19 | Pending |
| MEET-02 | Phase 4 | #20 | Pending |
| MEET-03 | Phase 4 | #21 | Pending |
| MEET-04 | Phase 4 | #22 | Pending |
| MEET-05 | Phase 4 | #23 | Pending |
| MEET-06 | Phase 4 | #24 | Pending |
| BOARD-01 | Phase 5 | #25 | Pending |
| BOARD-02 | Phase 5 | #26 | Pending |
| BOARD-03 | Phase 5 | #27 | Pending |
| BOARD-04 | Phase 5 | #28 | Pending |
| BOARD-05 | Phase 5 | #29 | Pending |
| PREP-01 | Phase 6 | #30 | Pending |
| PREP-02 | Phase 6 | #31 | Pending |
| PREP-03 | Phase 6 | #32 | Pending |
| PREP-04 | Phase 6 | #33 | Pending |
| ARCI-01 | Phase 7 | #34 | Pending |
| ARCI-02 | Phase 7 | #35 | Pending |
| ARCI-03 | Phase 7 | #36 | Pending |
| ARCI-04 | Phase 7 | #37 | Pending |
| ARCI-05 | Phase 7 | #38 | Pending |
| ARCI-06 | Phase 7 | #39 | Pending |
| CC-01 | Phase 1 | #53 | Pending |
| CC-02 | Phase 1 | #54 | Pending |
| CC-03 | Phase 2 | #55 | Pending |
| CC-04 | Phase 3 | #56 | Pending |
| CC-05 | Phase 4 | #57 | Pending |
| CC-06 | Phase 5 | #58 | Pending |
| CC-07 | Phase 6 | #59 | Pending |
| CC-08 | Phase 7 | #60 | Pending |

**Coverage:** 48 v1.0 requirements, all mapped to a phase and an issue.
