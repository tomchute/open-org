import type { Context } from "hono";
import type { Db } from "../../db/connection.js";
import type { DmFailure } from "../../ports/discord.js";
import { requireRole } from "../../web/middleware/roles.js";
import type { ModuleContext } from "../../web/module.js";
import { flash, respond } from "../../web/respond.js";
import { CsrfField } from "../../web/views/csrf-field.js";
import { Layout } from "../../web/views/layout.js";
import type { Actor, AppEnv } from "../../web/types.js";
import { listLinks } from "../registry/linked-accounts.js";
import { getPerson, listPeople } from "../registry/people.js";
import { getDiscordServerId, getTimeZone, setDiscordServerId } from "../settings/settings.js";
import { formatTime } from "../../web/time.js";
import { sendToPerson, TEST_MESSAGE_TEXT, type SendOutcome } from "./messaging.js";
import { checkDiscord, getDiscordStatus } from "./status.js";

export const DM_FAILURE_TEXT: Record<DmFailure, string> = {
  dm_closed: "The person has direct messages closed for this server",
  missing_permission: "The bot lacks permission to message this person",
  invalid_token: "Discord rejected the bot token",
  unreachable: "Cannot reach Discord from this server",
  unknown: "Discord returned an unexpected answer",
};

const REFUSAL_TEXT = {
  no_link: "This person has not linked a Discord account, so no message was sent.",
  inactive: "This person is inactive, so no message was sent.",
  bad_person: "Choose a person from the list.",
  bad_server: "Enter the server ID as digits only.",
  bot_not_in_server: "The bot is not in that server",
  discord_unreachable: "Cannot reach Discord from this server",
  invalid_token: "Discord rejected the bot token. Check DISCORD_BOT_TOKEN.",
} as const;

const MESSAGES: Record<string, string> = {
  saved: "Discord server saved.",
  checked: "Connection check finished.",
  test_ok: "Test message delivered.",
  ...Object.fromEntries(Object.entries(DM_FAILURE_TEXT).map(([k, v]) => [`test_${k}`, `Test message not delivered: ${v}.`])),
};

interface Row {
  id: number;
  name: string;
  username: string;
  last: string;
}

/** The latest test-message outcome per person, from the activity log. */
function lastTestResults(db: Db): Map<number, string> {
  const rows = db
    .prepare(
      `SELECT subject_id, detail FROM activity_log
       WHERE kind = 'discord.message' AND json_extract(detail, '$.kind') = 'test' AND subject_id IS NOT NULL
       ORDER BY id`,
    )
    .all() as { subject_id: number; detail: string }[];
  const out = new Map<number, string>();
  for (const r of rows) {
    const d = JSON.parse(r.detail) as { ok?: boolean; reason?: string };
    if (d.ok === true) out.set(r.subject_id, "Delivered");
    else if (d.reason && Object.hasOwn(DM_FAILURE_TEXT, d.reason)) out.set(r.subject_id, DM_FAILURE_TEXT[d.reason as DmFailure]);
    else if (d.reason === "no_link" || d.reason === "inactive") out.set(r.subject_id, REFUSAL_TEXT[d.reason]);
  }
  return out;
}

function peopleRows(db: Db): Row[] {
  const last = lastTestResults(db);
  const rows: Row[] = [];
  for (const p of listPeople(db)) {
    if (!p.active) continue;
    const link = listLinks(db, p.id).find((l) => l.tool === "discord");
    if (link) rows.push({ id: p.id, name: p.displayName, username: link.username, last: last.get(p.id) ?? "Not tested" });
  }
  return rows;
}

function DiscordPage(props: { actor: Actor; db: Db; notice?: string | undefined; error?: string | undefined }) {
  const { actor, db, notice, error } = props;
  const server = getDiscordServerId(db);
  const status = getDiscordStatus(db);
  const rows = peopleRows(db);
  return (
    <Layout title="Discord" actor={actor} {...(notice === undefined ? {} : { notice })}>
      {error === undefined ? null : (
        <p class="notice" role="alert">
          {error}
        </p>
      )}
      <h2>Connection</h2>
      <p>
        <strong>{status.message}</strong>
      </p>
      <p class="muted">{status.checkedAt === null ? "Not checked yet" : `Last checked ${formatTime(status.checkedAt, getTimeZone(db))}`}</p>
      <form method="post" action="/settings/discord/check">
        <CsrfField token={actor.csrfToken} />
        <button type="submit">Check now</button>
      </form>
      <h2>Server</h2>
      <p>{server === undefined ? "Not set" : `Server ID ${server}`}</p>
      <form method="post" action="/settings/discord/server">
        <CsrfField token={actor.csrfToken} />
        <label for="serverId">Discord server ID</label>
        <br />
        <input id="serverId" name="serverId" type="text" inputmode="numeric" value={server ?? ""} />
        <button type="submit">Save server</button>
      </form>
      <p class="muted">The bot must already be in the server. Open Org checks this before saving.</p>
      <h2>Test message</h2>
      <p class="muted">Sends one direct message to a person who has linked their Discord account. Nothing is retried.</p>
      {rows.length === 0 ? (
        <p>Nobody has linked a Discord account yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Discord</th>
              <th scope="col">Latest test</th>
              <th scope="col">Send</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr>
                <td>{r.name}</td>
                <td>{r.username}</td>
                <td>{r.last}</td>
                <td>
                  <form method="post" action="/settings/discord/test-message">
                    <CsrfField token={actor.csrfToken} />
                    <input type="hidden" name="personId" value={String(r.id)} />
                    <button type="submit">Send test message</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Layout>
  );
}

function wantsJson(c: Context<AppEnv>): boolean {
  return c.req.path.startsWith("/api/") || (c.req.header("accept") ?? "").includes("application/json");
}

export function mountSettingsRoutes(ctx: Pick<ModuleContext, "app" | "db" | "ports" | "clock" | "log">): void {
  const { app, db, ports, clock, log } = ctx;
  const admin = requireRole("admin");
  const actorOf = (c: Context<AppEnv>): Actor => c.get("actor") as Actor;

  function refuse(c: Context<AppEnv>, status: 400 | 409, code: string, text: string): Response | Promise<Response> {
    if (wantsJson(c)) return c.json({ ok: false, reason: code, message: text }, status);
    return c.html(<DiscordPage actor={actorOf(c)} db={db} error={text} />, status);
  }

  app.get("/settings/discord", admin, (c) => c.html(<DiscordPage actor={actorOf(c)} db={db} notice={flash(c, MESSAGES)} />));

  app.post("/settings/discord/server", admin, async (c) => {
    const body = await c.req.parseBody();
    const raw = typeof body["serverId"] === "string" ? body["serverId"].trim() : "";
    if (!/^\d{1,32}$/.test(raw)) return refuse(c, 400, "bad_server", REFUSAL_TEXT.bad_server);
    let inGuild: boolean;
    try {
      inGuild = await ports.discord.botInGuild(raw);
    } catch (e) {
      // The adapter carries a fixed reason; a revoked token is the token's fault, not the network's (A-9).
      if (typeof e === "object" && e !== null && (e as { reason?: unknown }).reason === "invalid_token") {
        return refuse(c, 400, "invalid_token", REFUSAL_TEXT.invalid_token);
      }
      return refuse(c, 400, "discord_unreachable", REFUSAL_TEXT.discord_unreachable);
    }
    if (!inGuild) return refuse(c, 400, "bot_not_in_server", REFUSAL_TEXT.bot_not_in_server);
    setDiscordServerId(db, raw, clock.now());
    log.info("discord server saved");
    return respond(c, { json: { ok: true }, redirectTo: "/settings/discord", msg: "saved" });
  });

  app.post("/settings/discord/test-message", admin, async (c) => {
    const actor = actorOf(c);
    const body = await c.req.parseBody();
    const personId = typeof body["personId"] === "string" && /^\d{1,12}$/.test(body["personId"]) ? Number(body["personId"]) : undefined;
    if (personId === undefined || !getPerson(db, personId)) return refuse(c, 400, "bad_person", REFUSAL_TEXT.bad_person);
    const outcome: SendOutcome = await sendToPerson({ db, ports, clock, log }, personId, TEST_MESSAGE_TEXT, "test", { actorId: actor.personId });
    if (outcome.ok) return respond(c, { json: { ok: true }, redirectTo: "/settings/discord", msg: "test_ok" });
    if (outcome.reason === "no_link" || outcome.reason === "inactive") {
      return refuse(c, 409, outcome.reason, REFUSAL_TEXT[outcome.reason]);
    }
    return respond(c, {
      status: 502,
      json: { ok: false, reason: outcome.reason, message: DM_FAILURE_TEXT[outcome.reason] },
      redirectTo: "/settings/discord",
      msg: `test_${outcome.reason}`,
    });
  });

  app.post("/settings/discord/check", admin, async (c) => {
    const status = await checkDiscord({ db, ports, clock });
    return respond(c, { json: { state: status.state, message: status.message, checkedAt: status.checkedAt }, redirectTo: "/settings/discord", msg: "checked" });
  });
}
