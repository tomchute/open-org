import { describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../../../test/helpers/app.js";
import { SENTINELS } from "../../../test/helpers/config.js";
import { discordAuthorizeUrl } from "../../../test/helpers/discord-link.js";
import { CONTENT_SECURITY_POLICY } from "../../web/middleware/security-headers.js";
import { recent } from "../registry/history.js";
import registry from "../registry/index.js";
import { insertPerson } from "../registry/people.js";
import { linkDiscord, listLinks } from "../registry/linked-accounts.js";
import { setDiscordServerId } from "../settings/settings.js";
import discord from "./index.js";

const GUILD = "9000000000000000001";

async function setup(opts: { server?: boolean } = {}) {
  const t = await buildTestApp({ modules: [discord, registry], now: "2026-12-05T09:00:00Z" });
  if (opts.server !== false) setDiscordServerId(t.db, GUILD, t.clock.now());
  t.fakes.discord.setIdentity("code-a", { id: "1001", username: "alex" });
  t.fakes.discord.setMembers(GUILD, ["1001", "1002"]);
  return t;
}

/** Starts as the client and returns the state Open Org put in the authorise URL. */
async function start(client: ReturnType<TestApp["as"]>): Promise<string> {
  const res = await client.post("/link/discord/start");
  expect(res.status).toBe(200);
  const loc = await discordAuthorizeUrl(res);
  expect(loc.searchParams.get("redirect_uri")).toBe("http://localhost:3000/link/discord/callback");
  return loc.searchParams.get("state") as string;
}

const discordLinks = (t: TestApp, personId: number) => listLinks(t.db, personId).filter((l) => l.tool === "discord");

describe("discord link flow", () => {
  it("A-1 starting answers on this site with a page holding a plain link to Discord, so form-action stays 'self'", async () => {
    const t = await setup();
    const res = await t.as("team", 50).post("/link/discord/start");
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    const csp = res.headers.get("content-security-policy") as string;
    expect(csp).toBe(CONTENT_SECURITY_POLICY);
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain("discord.com");
    const html = await res.text();
    expect(html).not.toMatch(/<form[^>]*discord/i);
    const link = await discordAuthorizeUrl(new Response(html));
    expect(link.origin).toBe("https://discord.example.test");
    expect(link.searchParams.get("state")).toMatch(/^[\w-]{43}$/);
  });

  it("A-1 each start makes a new single-use state bound to the person who pressed the button", async () => {
    const t = await setup();
    const a = t.as("team", 50);
    const s1 = await start(a);
    const s2 = await start(a);
    expect(s1).not.toBe(s2);
    expect((await t.as("board", 51).get(`/link/discord/callback?code=code-a&state=${s1}`)).status).toBe(403);
    expect((await a.get(`/link/discord/callback?code=code-a&state=${s1}`)).status).toBe(400);
    expect((await a.get(`/link/discord/callback?code=code-a&state=${s2}`)).status).toBe(303);
  });

  it("AC-4.1 completing the flow as person A with the fake reporting 1001 and alex stores a verified Discord link with that ID and username", async () => {
    const t = await setup();
    const a = t.as("team", 50);
    const state = await start(a);
    const res = await a.get(`/link/discord/callback?code=code-a&state=${state}`);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/me?msg=link_saved");
    expect(discordLinks(t, 50)).toEqual([expect.objectContaining({ externalId: "1001", username: "alex", verified: true, source: "self" })]);
    expect(t.fakes.discord.calls.map((c) => c.method)).toEqual(["authorizeUrl", "exchangeIdentity", "isGuildMember"]);
  });

  it("AC-4.1 a forged id and username in the callback query or form do not change what is stored", async () => {
    const t = await setup();
    const a = t.as("team", 50);
    const state = await start(a);
    const res = await a.get(`/link/discord/callback?code=code-a&state=${state}&id=7777&discordId=7777&username=mallory&external_id=7777`);
    expect(res.status).toBe(303);
    expect(discordLinks(t, 50)).toEqual([expect.objectContaining({ externalId: "1001", username: "alex" })]);
    const forged = await a.post("/link/discord/callback", { id: "7777", username: "mallory", code: "code-a", state });
    expect([404, 405]).toContain(forged.status);
    expect(discordLinks(t, 50)).toHaveLength(1);
  });

  it("AC-4.2 a callback using a state started by another person's session is refused and nothing is stored", async () => {
    const t = await setup();
    const a = t.as("team", 50);
    const b = t.as("board", 51);
    const state = await start(a);
    const res = await b.get(`/link/discord/callback?code=code-a&state=${state}`);
    expect(res.status).toBe(403);
    expect(discordLinks(t, 50)).toEqual([]);
    expect(discordLinks(t, 51)).toEqual([]);
    expect(t.fakes.discord.calls.map((c) => c.method)).not.toContain("exchangeIdentity");
    // The state is spent: the rightful person cannot reuse it either.
    expect((await a.get(`/link/discord/callback?code=code-a&state=${state}`)).status).toBe(400);
  });

  it("AC-4.3 linking 1001 when person B holds it is refused with a message and B's link is unchanged", async () => {
    const t = await setup();
    const b = insertPerson(t.db, { email: "b@example.org", displayName: "Bea" }, "2026-12-05T09:00:00.000Z");
    linkDiscord(t.db, { personId: b.id, discordId: "1001", username: "bea" }, "2026-12-05T09:00:00.000Z");
    const a = t.as("team", 50);
    const state = await start(a);
    const res = await a.get(`/link/discord/callback?code=code-a&state=${state}`);
    expect(res.status).toBe(409);
    expect(await res.text()).toContain("That Discord account is already linked to someone else");
    expect(discordLinks(t, 50)).toEqual([]);
    expect(discordLinks(t, b.id)).toEqual([expect.objectContaining({ externalId: "1001", username: "bea" })]);
  });

  it("AC-4.4 a person who is not a member of the configured server is told to join first and no link is stored", async () => {
    const t = await setup();
    t.fakes.discord.setIdentity("code-out", { id: "5555", username: "outsider" });
    const a = t.as("team", 50);
    const state = await start(a);
    const res = await a.get(`/link/discord/callback?code=code-out&state=${state}`);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("Join the server first, then try again");
    expect(discordLinks(t, 50)).toEqual([]);
  });

  it("a replayed or expired state is refused", async () => {
    const t = await setup();
    const a = t.as("team", 50);
    const state = await start(a);
    expect((await a.get(`/link/discord/callback?code=code-a&state=${state}`)).status).toBe(303);
    expect((await a.get(`/link/discord/callback?code=code-a&state=${state}`)).status).toBe(400);
    const second = await start(a);
    t.clock.advance(11 * 60_000);
    const late = await a.get(`/link/discord/callback?code=code-a&state=${second}`);
    expect(late.status).toBe(400);
    expect((await a.get("/link/discord/callback?code=code-a&state=never-issued")).status).toBe(400);
    expect((await a.get("/link/discord/callback?code=code-a")).status).toBe(400);
  });

  it("AC-7.11 completing a Discord link records link.added with the person as actor", async () => {
    const t = await setup();
    const a = t.as("team", 50);
    const state = await start(a);
    await a.get(`/link/discord/callback?code=code-a&state=${state}`);
    expect(recent(t.db, 50)).toEqual([expect.objectContaining({ kind: "link.added", actorId: 50, subjectId: 50 })]);
  });

  it("re-linking replaces the person's own Discord link", async () => {
    const t = await setup();
    t.fakes.discord.setIdentity("code-b", { id: "1002", username: "alex2" });
    const a = t.as("team", 50);
    await a.get(`/link/discord/callback?code=code-a&state=${await start(a)}`);
    await a.get(`/link/discord/callback?code=code-b&state=${await start(a)}`);
    expect(discordLinks(t, 50)).toEqual([expect.objectContaining({ externalId: "1002", username: "alex2" })]);
    expect(recent(t.db, 50).map((h) => h.kind).sort()).toEqual(["link.added", "link.added", "link.removed"]);
  });

  it("a failed re-link leaves the person's existing link in place", async () => {
    const t = await setup();
    const b = insertPerson(t.db, { email: "b@example.org", displayName: "Bea" }, "2026-12-05T09:00:00.000Z");
    linkDiscord(t.db, { personId: b.id, discordId: "1002", username: "bea" }, "2026-12-05T09:00:00.000Z");
    t.fakes.discord.setIdentity("code-b", { id: "1002", username: "bea-again" });
    const a = t.as("team", 50);
    await a.get(`/link/discord/callback?code=code-a&state=${await start(a)}`);
    const res = await a.get(`/link/discord/callback?code=code-b&state=${await start(a)}`);
    expect(res.status).toBe(409);
    expect(discordLinks(t, 50)).toEqual([expect.objectContaining({ externalId: "1001" })]);
  });

  it("starting without a configured Discord server is refused with a plain message", async () => {
    const t = await setup({ server: false });
    const res = await t.as("team", 50).post("/link/discord/start");
    expect(res.status).toBe(409);
    expect(await res.text()).toContain("Ask an Admin to set the Discord server first");
    expect(t.fakes.discord.calls).toEqual([]);
  });

  it("a Discord username is escaped wherever it is shown and the page and logs never carry the secrets", async () => {
    const t = await setup();
    t.fakes.discord.setIdentity("code-x", { id: "1001", username: "<script>alert(1)</script>" });
    const a = t.as("team", 50);
    await a.get(`/link/discord/callback?code=code-x&state=${await start(a)}`);
    const me = await (await a.get("/me")).text();
    expect(me).not.toContain("<script>alert(1)</script>");
    expect(me).toContain("&lt;script&gt;");
    for (const line of [me, ...t.logLines]) {
      expect(line).not.toContain(SENTINELS.discordBotToken);
      expect(line).not.toContain(SENTINELS.discordClientSecret);
    }
  });

  it("an unreachable Discord on the exchange is refused plainly and stores nothing", async () => {
    const t = await setup();
    const a = t.as("team", 50);
    const res = await a.get(`/link/discord/callback?code=unknown-code&state=${await start(a)}`);
    expect(res.status).toBe(502);
    expect(discordLinks(t, 50)).toEqual([]);
  });

  it("starting needs a session and a CSRF token", async () => {
    const t = await setup();
    expect((await t.anonymous.post("/link/discord/start")).status).toBe(401);
    expect((await t.as("team", 50).post("/link/discord/start", {}, { raw: true })).status).toBe(403);
  });
});
