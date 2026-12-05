import { describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../../../test/helpers/app.js";
import { SENTINELS } from "../../../test/helpers/config.js";
import type { DmFailure } from "../../ports/discord.js";
import registry from "../registry/index.js";
import { linkDiscord } from "../registry/linked-accounts.js";
import { insertPerson, setActive } from "../registry/people.js";
import { getDiscordServerId, setDiscordServerId } from "../settings/settings.js";
import { getDiscordStatus } from "./status.js";
import { TEST_MESSAGE_TEXT } from "./messaging.js";
import discord from "./index.js";

const NOW = "2026-12-05T09:00:00.000Z";
const GUILD = "9000000000000000001";
const ADMIN = 500;

async function setup() {
  const t = await buildTestApp({ modules: [discord, registry], now: NOW });
  setDiscordServerId(t.db, GUILD, t.clock.now());
  const linked = insertPerson(t.db, { email: "linked@example.org", displayName: "Lin Ked" }, NOW);
  linkDiscord(t.db, { personId: linked.id, discordId: "1001", username: "linked-user" }, NOW);
  const unlinked = insertPerson(t.db, { email: "unlinked@example.org", displayName: "Un Linked" }, NOW);
  return { t, linked, unlinked, admin: t.as("admin", ADMIN) };
}

const activity = (t: TestApp) => t.db.prepare("SELECT kind, subject_id, actor_id, detail FROM activity_log WHERE kind = 'discord.message'").all();

describe("discord settings routes", () => {
  it("AC-4.6 an Admin sends a test message to linked person 1001: exactly one fake call with the test text, the page then shows Delivered, and an activity row exists; no approval step is involved", async () => {
    const { t, linked, admin } = await setup();
    const res = await admin.post("/settings/discord/test-message", { personId: linked.id });
    expect(res.status).toBe(303);
    expect(t.fakes.discord.calls).toEqual([{ method: "sendDirectMessage", args: ["1001", TEST_MESSAGE_TEXT] }]);
    const page = await (await admin.get(res.headers.get("location") as string)).text();
    expect(page).toContain("Delivered");
    expect(activity(t)).toHaveLength(1);
    expect(activity(t)[0]).toMatchObject({ subject_id: linked.id, actor_id: ADMIN });
  });

  it("AC-4.6 a Board member and a Team member POSTing the same endpoint get 403 and the fake records no call", async () => {
    const { t, linked } = await setup();
    for (const client of [t.as("board", 501), t.as("team", 502)]) {
      expect((await client.post("/settings/discord/test-message", { personId: linked.id })).status).toBe(403);
    }
    expect(t.fakes.discord.calls).toEqual([]);
    expect(activity(t)).toEqual([]);
  });

  it("AC-4.7 each failure the fake can return shows its own distinct plain sentence and the fake records exactly one call", async () => {
    const texts = new Set<string>();
    const expected: Record<string, string> = {
      dm_closed: "The person has direct messages closed for this server",
      missing_permission: "The bot lacks permission to message this person",
      invalid_token: "Discord rejected the bot token",
      unreachable: "Cannot reach Discord from this server",
      unknown: "Discord returned an unexpected answer",
    };
    for (const reason of Object.keys(expected) as DmFailure[]) {
      const { t, linked, admin } = await setup();
      t.fakes.discord.failDmWith(reason);
      const res = await admin.post("/settings/discord/test-message", { personId: linked.id });
      expect(res.status).toBe(303);
      expect(t.fakes.discord.calls).toHaveLength(1);
      const page = await (await admin.get(res.headers.get("location") as string)).text();
      expect(page).toContain(expected[reason] as string);
      texts.add(expected[reason] as string);
      const json = await admin.post("/settings/discord/test-message", { personId: linked.id }, { headers: { accept: "application/json" } });
      expect(json.status).toBe(502);
      expect(((await json.json()) as { reason: string }).reason).toBe(reason);
    }
    expect(texts.size).toBe(5);
  });

  it("AC-4.8 a test message to an unlinked person and to an inactive person returns 409 with a reason and zero fake calls", async () => {
    const { t, linked, unlinked, admin } = await setup();
    const none = await admin.post("/settings/discord/test-message", { personId: unlinked.id });
    expect(none.status).toBe(409);
    expect(await none.text()).toContain("has not linked a Discord account");
    setActive(t.db, linked.id, false, "left", NOW);
    const gone = await admin.post("/settings/discord/test-message", { personId: linked.id });
    expect(gone.status).toBe(409);
    expect(await gone.text()).toContain("is inactive");
    expect((await admin.post("/settings/discord/test-message", { personId: "abc" })).status).toBe(400);
    expect((await admin.post("/settings/discord/test-message", { personId: 99999 })).status).toBe(400);
    expect(t.fakes.discord.calls).toEqual([]);
  });

  it("AC-6.5 a server ID the fake says the bot is not in is refused with a reason and the previous value stays; a valid one is saved", async () => {
    const { t, admin } = await setup();
    t.fakes.discord.setBotGuilds(["5550001"]);
    const bad = await admin.post("/settings/discord/server", { serverId: "777" });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain("The bot is not in that server");
    expect(getDiscordServerId(t.db)).toBe(GUILD);
    const junk = await admin.post("/settings/discord/server", { serverId: "12ab" });
    expect(junk.status).toBe(400);
    expect(getDiscordServerId(t.db)).toBe(GUILD);
    const ok = await admin.post("/settings/discord/server", { serverId: "5550001" });
    expect(ok.status).toBe(303);
    expect(getDiscordServerId(t.db)).toBe("5550001");
  });

  it("AC-6.8 every /settings/discord route is 403 for Board and Team members and 401 signed out", async () => {
    const { t, linked } = await setup();
    const posts = [
      ["/settings/discord/server", { serverId: GUILD }],
      ["/settings/discord/test-message", { personId: linked.id }],
      ["/settings/discord/check", {}],
    ] as const;
    for (const client of [t.as("board", 501), t.as("team", 502)]) {
      expect((await client.get("/settings/discord")).status).toBe(403);
      for (const [path, body] of posts) expect((await client.post(path, body)).status).toBe(403);
    }
    expect((await t.anonymous.get("/settings/discord")).status).toBe(302);
    for (const [path, body] of posts) expect((await t.anonymous.post(path, body)).status).toBe(401);
    expect(t.fakes.discord.calls).toEqual([]);
  });

  it("every state-changing form is refused without a CSRF token", async () => {
    const { t, linked, admin } = await setup();
    for (const [path, body] of [
      ["/settings/discord/server", { serverId: GUILD }],
      ["/settings/discord/test-message", { personId: linked.id }],
      ["/settings/discord/check", {}],
    ] as const) {
      expect((await admin.post(path, body, { raw: true })).status).toBe(403);
    }
    expect(t.fakes.discord.calls).toEqual([]);
  });

  it("A-9 saving the server with a revoked bot token says the token was rejected, not that Discord is unreachable; a real outage still says unreachable", async () => {
    const { t, admin } = await setup();
    t.fakes.discord.botInGuild = () => Promise.reject(Object.assign(new Error("Discord rejected the credentials"), { reason: "invalid_token" }));
    const bad = await admin.post("/settings/discord/server", { serverId: GUILD }, { headers: { accept: "application/json" } });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ reason: "invalid_token", message: "Discord rejected the bot token. Check DISCORD_BOT_TOKEN." });
    t.fakes.discord.botInGuild = () => Promise.reject(Object.assign(new Error("Cannot reach Discord"), { reason: "unreachable" }));
    const down = await admin.post("/settings/discord/server", { serverId: GUILD }, { headers: { accept: "application/json" } });
    expect(await down.json()).toMatchObject({ reason: "discord_unreachable", message: "Cannot reach Discord from this server" });
    t.fakes.discord.botInGuild = () => Promise.reject(new Error("plain failure"));
    expect(await (await admin.post("/settings/discord/server", { serverId: GUILD }, { headers: { accept: "application/json" } })).json()).toMatchObject({ reason: "discord_unreachable" });
  });

  it("the page escapes a hostile Discord username and carries a CSRF field in each form", async () => {
    const { t, linked, admin } = await setup();
    t.db.prepare("UPDATE linked_accounts SET username = ? WHERE person_id = ?").run("<img src=x onerror=alert(1)>", linked.id);
    const page = await (await admin.get("/settings/discord")).text();
    expect(page).not.toContain("<img src=x");
    expect(page).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect((page.match(/name="_csrf"/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });

  it("AC-4.9 with sentinel bot token and client secret in the config, no response body, page or captured log line from any route in this module contains either sentinel, including after a forced failure", async () => {
    const { t, linked, admin } = await setup();
    const bodies: string[] = [];
    const grab = async (r: Response) => {
      bodies.push(await r.text());
      const loc = r.headers.get("location");
      if (loc?.startsWith("/")) bodies.push(await (await admin.get(loc)).text());
    };
    t.fakes.discord.failDmWith("unreachable");
    t.fakes.discord.setConnection({ ok: false, reason: "invalid_token" });
    await grab(await admin.get("/settings/discord"));
    await grab(await admin.post("/settings/discord/test-message", { personId: linked.id }));
    await grab(await admin.post("/settings/discord/check", {}));
    await grab(await admin.post("/settings/discord/server", { serverId: "123" }));
    const a = t.as("team", 502);
    await grab(await a.post("/link/discord/start"));
    await grab(await a.get("/link/discord/callback?code=x&state=y"));
    expect(bodies.length).toBeGreaterThan(6);
    for (const text of [...bodies, ...t.logLines]) {
      expect(text).not.toContain(SENTINELS.discordBotToken);
      expect(text).not.toContain(SENTINELS.discordClientSecret);
    }
    expect(t.logLines.length).toBeGreaterThan(0);
  });

  it("AC-8.3 the Check now button stores connected, not_set_up and problem rows for the three fake connection results", async () => {
    const { t, admin } = await setup();
    expect((await admin.post("/settings/discord/check", {})).status).toBe(303);
    expect(getDiscordStatus(t.db)).toMatchObject({ state: "connected", message: "Connected" });
    t.fakes.discord.setConnection({ ok: false, reason: "guild_unreachable" });
    await admin.post("/settings/discord/check", {});
    expect(getDiscordStatus(t.db)).toMatchObject({ state: "problem", message: expect.stringContaining("cannot reach the configured server") });
    t.db.prepare("DELETE FROM settings WHERE key = 'discord_server_id'").run();
    await admin.post("/settings/discord/check", {});
    expect(getDiscordStatus(t.db)).toMatchObject({ state: "not_set_up", message: "No Discord server set" });
    const page = await (await admin.get("/settings/discord")).text();
    expect(page).toContain("No Discord server set");
  });
});
