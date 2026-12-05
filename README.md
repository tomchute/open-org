# Open Org

Open source, self-hosted governance for small organisations: who decides what,
how meetings are prepared and recorded, and who needs to know. Open Org sits on
the tools you already use (Google Workspace and Discord) and uses Claude to do
the administration.

**Status: planning.** There is no application code yet.

## What v1.0 will do

1. **Foundation**: install on your own server, sign in with Google, link Discord.
2. **Daily brief**: one Discord message per person each morning with today's meetings, links and to-dos.
3. **Decision log**: record a decision once; the people consulted and informed are told.
4. **Meetings**: an agenda Doc from a Calendar event, input gathered beforehand, decisions and actions captured.
5. **Board decisions**: board pack, position statements, recorded outcome and minutes.
6. **Meeting preparation agent**: Claude researches, chases and drafts; a person approves.
7. **ARCI map**: who is Accountable, Responsible, Consulted and Informed for each part of the organisation.

The **Control Centre** is the web home from phase 1: links to your Drive folders,
calendars and Discord channels, the health of outstanding decisions and actions,
help pages, and system status and settings. Each phase adds a panel to it.

## Principles

- Use the organisation's existing tools before writing custom code.
- Simple and solid over complete.
- Self-hosted: your data stays in your Workspace and on your server. Only calls to Claude leave, with your own API key.

## Where things are

| | |
|---|---|
| Plan and requirements | [`.planning/`](.planning/) (`PROJECT.md`, `REQUIREMENTS.md`, `ROADMAP.md`) |
| Plain-language project view | [`docs/owner/`](docs/owner/) |
| Services and technology | [`STACK.md`](STACK.md) |
| Features and bugs | [GitHub issues](https://github.com/tomchute/open-org/issues), one milestone per phase |

## Licence

[AGPL-3.0](LICENSE).
