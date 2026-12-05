# Open Org

Open source, self-hosted governance for small organisations: who decides what,
how meetings are prepared and recorded, and who needs to know. Open Org sits on
the tools you already use (Google Workspace and Discord) and uses Claude to do
the administration.

**Status: Phase 1 (Foundation) is built and tested against fakes; it has not yet been run against a real
Google Workspace, Discord server or Anthropic account.** The install guide below is complete, but the
[live checklist](#live-checklist) lists what only your first real install can confirm. The later phases
(daily brief, decisions, meetings, board, preparation agent, ARCI map) are not built yet.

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

## Install

Open Org runs as one Docker container with one data volume. It is written for one organisation, on a
server you control. Run exactly one instance, on a local disk (never a network share): SQLite does not
tolerate two writers or unreliable file locking.

Anything marked "check against the current console" describes a step whose exact menu wording could not
be confirmed when this guide was written. The goal of the step is stated, so you can find it if a menu has moved.

### What you need first

- A server with Docker, and a domain name you control (this guide uses `open-org.example.org` and `example.org`).
- A **public HTTPS address** that reaches the server. Google sign-in requires it, and sign-in cookies are
  marked Secure so a browser does not send them over plain HTTP. The container itself serves plain HTTP on
  port 3000; something in front of it terminates TLS (see "Put HTTPS in front" below).
- Google Workspace, with a super administrator who can use the Google Cloud console and the Admin console.
- A Discord server you manage, and a Discord account that can create an application.
- An Anthropic API key (optional at start-up; needed for the Claude connection test).

### 1. Google Cloud: the project and the sign-in client

1. In the Google Cloud console, create a project owned by your organisation (or choose an existing one).
2. Enable the **Admin SDK API** for the project. (Menu wording: check against the current console.)
3. Configure the OAuth consent screen with the user type **Internal**, so only your Workspace accounts can use it.
   (Check against the current console.)
4. Create an **OAuth client ID** of type "Web application". Under authorised redirect URIs add exactly:

   ```text
   https://open-org.example.org/auth/google/callback
   ```

   Use your own base URL in place of `https://open-org.example.org`. Open Org asks Google for the scopes
   `openid email profile` only. Keep the client ID (`GOOGLE_CLIENT_ID`) and the client secret (`GOOGLE_CLIENT_SECRET`).

### 2. Google Cloud: the service account and its key

Open Org reads your staff directory with a service account, so nobody has to consent one by one.

1. In the same project, create a **service account** (no project roles are needed). (Check against the current console.)
2. Create a **JSON key** for it and download the file. Some organisations block service-account key
   creation by policy; if yours does, an administrator has to allow it for this project.
3. Note the service account's numeric **client ID** (shown on the service account's details page; check
   against the current console). You need it in the next step.

> **Warning: this key is the most sensitive secret in the install.** In this phase it can read directory
> data (names and email addresses) for your whole organisation, and later phases will add read access to
> calendars and documents. Keep the file private: store it as a secret, never commit it, never paste it in
> chat or a ticket, and restrict who can read your `.env` file. See "Revoking access" to remove it.

### 3. Google Admin console: the one-off domain-wide delegation grant

A Workspace super administrator does this once.

1. In the Admin console, open the domain-wide delegation page (under Security, then Access and data
   control, then API controls; check against the current console).
2. Add a new API client with the service account's numeric client ID from step 2 and **exactly this one scope**:

   ```text
   https://www.googleapis.com/auth/admin.directory.user.readonly
   ```

   That is the read-only directory scope Phase 1 uses and nothing else. Do not add other scopes now.
   Later phases will ask you to edit this grant to add read-only Calendar and Drive scopes.
3. Choose, or create, a Workspace administrator for the service account to act as. Directory reads need
   an administrator identity even with delegation. Their email address is `GOOGLE_DELEGATED_ADMIN_EMAIL`.

### 4. Discord: the application and the bot

1. In the Discord developer portal, create an **application**. Note its **Application ID**
   (`DISCORD_CLIENT_ID`) and, under OAuth2, its **Client secret** (`DISCORD_CLIENT_SECRET`).
2. Under OAuth2, add the redirect URI exactly:

   ```text
   https://open-org.example.org/link/discord/callback
   ```

   That is `<your base URL>/link/discord/callback`. People use it to link their own Discord account.
3. Under Bot, create the bot and copy its **token** (`DISCORD_BOT_TOKEN`). Leave every privileged intent
   switched off: Open Org needs no privileged intent (it uses the Guilds intent at most).
4. Invite the bot to your Discord server with the `bot` scope and **no channel permissions**. Open Org only
   sends direct messages, which need no server permission. A person can receive them only if they share
   the server with the bot and allow direct messages from server members. (Invite-link and permission
   wording: check against the current Discord developer portal.)

### 5. Anthropic

Create an API key in your Anthropic console (`ANTHROPIC_API_KEY`). It is optional at start-up, and Open
Org starts without it; set it to use the Claude connection test. The model used for that test is
`OPEN_ORG_CLAUDE_MODEL`; `.env.example` names `claude-sonnet-5-5`, which is not yet verified against a live
account, so confirm it works for your account (see the live checklist).

### 6. Configure Open Org

Every setting is an environment variable. Secrets (marked "secret" below) must live only in the
environment (or in a file named by `<NAME>_FILE`), never in the database, a backup or the repository.

| Variable | Secret | Required | What it is for |
|---|---|---|---|
| `OPEN_ORG_BASE_URL` | no | yes | The public HTTPS address people use, with no path. Every link and redirect is built from it; forwarded headers are ignored. `http://localhost` is accepted for local trials only. |
| `OPEN_ORG_WORKSPACE_DOMAIN` | no | yes | Your Workspace primary domain. Only people in it can sign in. |
| `OPEN_ORG_FIRST_ADMIN_EMAIL` | no | yes | The first Admin, who can sign in before the directory has been read, and the recovery route if every Admin leaves. Must be in the Workspace domain. |
| `GOOGLE_CLIENT_ID` | no | yes | The OAuth client ID from step 1. |
| `GOOGLE_CLIENT_SECRET` | yes | yes | The OAuth client secret from step 1. |
| `GOOGLE_SERVICE_ACCOUNT_KEY` | yes (most sensitive) | yes | The service-account key from step 2, as JSON on one line. |
| `GOOGLE_DELEGATED_ADMIN_EMAIL` | no | yes | The administrator the service account acts as (step 3). |
| `DISCORD_BOT_TOKEN` | yes | yes | The bot token from step 4. |
| `DISCORD_CLIENT_ID` | no | yes | The Discord application ID from step 4. |
| `DISCORD_CLIENT_SECRET` | yes | yes | The Discord client secret from step 4. |
| `OPEN_ORG_SESSION_SECRET` | yes | yes | A random string of at least 32 characters that signs sign-in sessions. Make one with `openssl rand -hex 32`. |
| `ANTHROPIC_API_KEY` | yes | no | Your Anthropic API key (step 5). |
| `OPEN_ORG_CLAUDE_MODEL` | no | no | The Claude model ID for the connection test. No default in code. |
| `OPEN_ORG_DATA_DIR` | no | no | Where the database lives. Default `/data`; the container already sets it. |
| `OPEN_ORG_PORT` | no | no | The port inside the container. Default `3000`. |
| `OPEN_ORG_SYNC_INTERVAL_MINUTES` | no | no | How often the directory is read, from 5 to 1440 minutes. Default `60`. |

Each secret can instead be supplied as `<NAME>_FILE`, the path of a file holding the value. If both are set the
plain variable wins.

**Plain variable or file?** A secret in `.env` is a plain environment variable, so anyone who can run
`docker inspect` on the host (every member of the `docker` group) can read it, and so can anything that reads
`/proc/1/environ` in the container. That is acceptable for the lower-risk secrets on a server only you administer. For the
**service-account key**, which can read directory data for the whole organisation, use the file form:
`GOOGLE_SERVICE_ACCOUNT_KEY_FILE`, pointing at a file that only you can read, mounted into the container read-only.
That read-only secrets mount is the one permitted exception to "one data volume, no other mount": the data
volume is still the only place Open Org writes. With `docker run`, put the key in `~/open-org-secrets/google-key.json`
(`chmod 600`), delete the `GOOGLE_SERVICE_ACCOUNT_KEY` line from `.env`, add `GOOGLE_SERVICE_ACCOUNT_KEY_FILE=/run/secrets/google-key.json`
to `.env`, and add `-v "$HOME/open-org-secrets":/run/secrets:ro` to the `docker run` command of step 7. With Compose,
use the `secrets:` block in `docker-compose.example.yml`, which does the same thing. The container runs as user ID 1000, so
the file must be readable by that user (`sudo chown 1000:1000` on the file, mode 600). Starting with a required variable missing or malformed stops Open Org at once with a
plain message naming the **variable** (never its value). You can check without starting it:
`docker run --rm --env-file .env open-org node dist/cli.js check-config`. It also reports any value still
holding a `replace-with-...` placeholder from `.env.example`.

If you use the plain variable, put the key file's contents on one line in `.env` by running this yourself (it is
not part of the scripted install, because it needs your real file). The file form above needs no such step:

```sh
echo "GOOGLE_SERVICE_ACCOUNT_KEY=$(tr -d '\n' < ~/open-org-service-account.json)" >> .env
```

### 7. Build and run the container

These are the exact commands. They build the image from source, create your settings file and start the
container with one data volume. Before the last command, edit `.env` and replace every placeholder
(steps 1 to 6).

```bash
git clone https://github.com/tomchute/open-org.git
cd open-org
docker build -t open-org .
cp .env.example .env
chmod 600 .env
```

Edit `.env` now, then start Open Org:

```bash
docker run -d --name open-org --restart unless-stopped -p 127.0.0.1:3000:3000 -v open-org-data:/data --env-file .env open-org
```

The container runs as the unprivileged `node` user, writes only to `/data`, and answers `/healthz`
(Docker uses it as its health check). The port is published on `127.0.0.1` only, so the world reaches it
only through your HTTPS front end. A named volume is created with the right ownership; if you use a
bind mount instead, give the folder to user ID 1000 first (`sudo chown 1000:1000 <folder>`).
A `docker-compose.example.yml` with the same settings is included. Look at the logs with `docker logs open-org`.

### 8. Put HTTPS in front

Any reverse proxy or tunnel that reaches `127.0.0.1:3000` works. One worked example with Caddy, which
obtains and renews the certificate itself:

```caddy
open-org.example.org {
    reverse_proxy 127.0.0.1:3000
}
```

Open Org builds every URL from `OPEN_ORG_BASE_URL` and ignores `X-Forwarded-*` headers, so the base URL
must be the public address exactly.

### 9. First sign-in and first checks

1. Open your base URL. You land on the sign-in page; choose **Sign in with Google** and sign in with the
   `OPEN_ORG_FIRST_ADMIN_EMAIL` account. That person becomes the first Admin.
2. On the People page choose **Sync now**. This reads the directory through the service account. Everyone
   else can sign in after the next sync (it also runs at start-up and hourly). A person not yet synced is
   refused until then.
3. In Settings, open Discord, enter your Discord server ID (in Discord, switch on developer mode and copy
   the server ID; check against the current Discord client) and save. Open Org checks that the bot is in it.
4. In Settings, open Claude and press **Test connection**.
5. Ask each person to open their own page and link their Discord account. Then send yourself a test message from Settings.

Only one instance, on a local volume. To update, take a backup, then `git pull`, `docker build -t open-org .`,
remove the container (`docker rm -f open-org`) and run the same `docker run` command again; the volume keeps your data.

## Backup and restore

All state is on the data volume, in one SQLite file. **No secret is ever written to it or to a backup**:
the keys and tokens live only in your `.env` file or secret files, so keep your own copy of them somewhere safe.

**Take a backup** (safe while Open Org runs; it uses SQLite's online backup and checks the copy):

```sh
docker exec open-org node dist/cli.js backup
```

The command prints the file it wrote, `/data/backups/openorg-<UTC timestamp>.db`, and keeps the newest
14. Copy them off the host regularly, for example:

```sh
docker cp open-org:/data/backups/. ./open-org-backups/
```

**Restore** a backup into a stopped Open Org. **Make sure Open Org is stopped before restoring.** The
restore command does not check whether it is running. First stop it:

```sh
docker stop open-org
```

Then restore a file that is already in the volume's `backups` folder, or one you copied to the current folder:

```sh
docker run --rm -v open-org-data:/data open-org node dist/cli.js restore /data/backups/openorg-<UTC timestamp>.db
docker run --rm -v open-org-data:/data -v "$PWD":/in:ro open-org node dist/cli.js restore /in/openorg-<UTC timestamp>.db
```

On a new server, do steps 1 to 6 and the build commands of step 7, run one of the restore commands above
(the empty volume is created on first use), then start Open Org with the `docker run` command of step 7.
After restoring on the same server, run `docker start open-org`. Restore refuses a damaged file, a file that is not an Open Org
backup (for example another program's database) and a backup made by a newer version of Open Org, and leaves the current
database as it was. Otherwise it checks the backup and applies any newer database changes on a copy, then copies the old
database, never deleting it, into `/data/pre-restore-<UTC timestamp>/` and replaces it. People, roles, Discord links, the links panel and settings come back.
A restore on a machine with none of your secrets configured still works; you need them only to start Open Org afterwards.

**Cold copy alternative:** stop the container and copy the whole volume (the database file and any
`-wal` and `-shm` files beside it). Restore it by putting the files back into an empty volume before you start.

## Recovery

- **Every Admin left the directory.** On its next start Open Org grants Admin to `OPEN_ORG_FIRST_ADMIN_EMAIL`
  if that person is active, and logs it. If that person is also inactive, the sign-in page says "No active admin;
  see the README recovery section". Set `OPEN_ORG_FIRST_ADMIN_EMAIL` to the address of a person who is
  currently active in your Workspace directory, recreate the container (`docker rm -f open-org`, then the same
  `docker run` command) and sign in as them. They become Admin when there is no other active Admin.
- **Sign-in is refused for someone who should be allowed.** They may not be in the registry yet. An Admin
  presses **Sync now** on the People page, or waits for the next sync. A person marked inactive was absent
  from the directory (suspended or removed); they return when the same Google user reappears.
- **The directory sync fails.** Status in the Control Centre says so in plain words. Check that the domain-wide
  delegation entry still names the service account and the exact scope, and that
  `GOOGLE_DELEGATED_ADMIN_EMAIL` is an active administrator. Nobody is deactivated by a failed sync.

## Revoking access

To take away Open Org's access to your Google data:

1. In the Admin console, open the domain-wide delegation page again and **remove the service account's
   entry** (check against the current console). This should stop the service account reading your directory as an
   administrator, but how quickly Google applies it, and what the key can still do as the service account itself,
   are not verified here.
2. In the Google Cloud console, **delete the service account's key** (and the service account itself if
   you no longer need it). Deleting the key is what actually disables it, so do not skip this step.
3. Stop Open Org (`docker stop open-org`). It needs a service-account key to start, so it will not run without one.
4. Remove the OAuth client in Google Cloud and the bot in Discord if you are removing Open Org entirely.

If the key may have leaked, do steps 1 and 2 first, then create a new key and update `.env`.

## Live checklist

These checks need real Google, Discord and Anthropic accounts, so the automated tests cannot do them.
Tick each once on your first real install and record the result in `docs/owner/phases/01-foundation.md`.

- [ ] Sign in with a real in-domain Google account; sign in with a personal Gmail account and see it refused.
- [ ] Authorise the service account for domain-wide delegation in the Admin console with exactly the directory read-only scope; run a real directory sync; the people page matches the real Workspace user list; suspend a test user and see them become inactive after a sync; remove the scope from the delegation and see the plain failure message.
- [ ] Sign in as a second, non-admin person and confirm there is no Settings entry and no Status panel.
- [ ] Add the bot to the real Discord server; link two real accounts; send a test message and see it arrive; close direct messages on one account and see the plain failure message.
- [ ] Set the real Claude key and model ID in the install environment; Test connection says Connected; set a deliberately wrong key and see the plain message; confirm the key is not visible anywhere.
- [ ] Back up the real volume, restore it on a second machine or volume, and sign in.
- [ ] Add one real Drive folder, one calendar and one Discord channel link and open each; confirm that a person without access to the Drive folder still cannot open it (the link did not widen access).
- [ ] Read the Help pages once for wording.
- [ ] Google behaviours that could not be verified without a real account: the ID token's `hd` and `email` claims for an account on a secondary domain or alias; whether the ID-token subject equals the Directory ID (Open Org stores both and assumes neither); an in-domain account's ID token carries `hd` equal to the Workspace domain (Open Org refuses a token without it); the Directory list accepts a page size of 500 and returns `suspended` and `archived` flags; a deleted user disappears from the list; the OAuth consent screen type "Internal" works and the HTTPS redirect URI is accepted; your organisation does not block service-account key creation.
- [ ] Discord behaviours that could not be verified: pressing Link Discord on My record shows a page with a Continue to Discord link, and following it reaches Discord's authorise page with no blocked-request message in the browser console; the bot logs in to the gateway at start-up with the Guilds intent only (the Discord status row shows no problem after start-up), and a first direct message succeeds on a bot that had never connected before; the bot works without any privileged intent; the OAuth2 `identify` scope returns the user ID and username; the bot can check one user's membership of the server without the privileged members intent; a recipient with direct messages closed gives the "direct messages closed" message (Discord error 50007), a bot without permission and an invalid token each give their own message; the first direct message to a person who shares the server arrives.
- [ ] Anthropic behaviours that could not be verified: the configured model ID answers a one-token call; a wrong key gives the "rejected" message; a key supplied through a `_FILE` path is read.
- [ ] Hosting: behind your reverse proxy the sign-in redirect uses the public base URL and cookies carry the Secure attribute; the container starts as a non-root user with a freshly created named volume, and on a host bind mount after the ownership fix above. The Docker image itself (build and the scripted smoke test) is exercised by CI and by you on first install; the build environment this guide was written in had no Docker daemon.

## Licence

[AGPL-3.0](LICENSE).
