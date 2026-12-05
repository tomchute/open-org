import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDiscordPort, createGatewayClient, GATEWAY_INTENTS, mapDiscordError, type GatewayClientLike } from "./index.js";

const BOT = "SENTINEL-bot-token-A1";
const SECRET = "SENTINEL-client-secret-B2";
const BIG_ID = "1234567890123456789";

interface Seen {
  method: string;
  url: string;
  auth: string | undefined;
  body: string;
}

let server: http.Server;
let base: string;
let seen: Seen[];
/** Per "METHOD path-prefix" canned answers: status and JSON body. */
let routes: Map<string, { status: number; body: unknown; headers?: Record<string, string> }>;

beforeEach(async () => {
  seen = [];
  routes = new Map();
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = (req.url ?? "").replaceAll("%40", "@");
      seen.push({ method: req.method ?? "", url, auth: req.headers.authorization, body: Buffer.concat(chunks).toString("utf8") });
      const key = [...routes.keys()].find((k) => `${req.method} ${url}`.startsWith(k));
      const r = key ? routes.get(key)! : { status: 404, body: { message: "Unknown", code: 0 } };
      res.writeHead(r.status, { "content-type": "application/json", ...(r.headers ?? {}) });
      res.end(JSON.stringify(r.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

/** A gateway client that never opens a connection: no test here may reach Discord. */
const idleClient = (): GatewayClientLike => ({ login: () => Promise.resolve("ok"), destroy: () => undefined });

function port() {
  return createDiscordPort({
    botToken: BOT,
    clientId: "1001",
    clientSecret: SECRET,
    apiBase: `${base}/api`,
    oauthBase: base,
    createClient: idleClient,
  });
}

describe("discord adapter", () => {
  it("mapDiscordError maps 50007 to dm_closed, 50013 to missing_permission, 401 to invalid_token, a refused connection to unreachable, and anything else to unknown", () => {
    expect(mapDiscordError({ name: "DiscordAPIError[50007]", code: 50007, status: 400 })).toBe("dm_closed");
    expect(mapDiscordError({ name: "DiscordAPIError[50013]", code: 50013, status: 403 })).toBe("missing_permission");
    expect(mapDiscordError({ name: "DiscordAPIError[0]", code: 0, status: 403 })).toBe("missing_permission");
    expect(mapDiscordError({ name: "DiscordAPIError[0]", code: 0, status: 401 })).toBe("invalid_token");
    expect(mapDiscordError(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }))).toBe("unreachable");
    expect(mapDiscordError({ name: "HTTPError", status: 502 })).toBe("unreachable");
    expect(mapDiscordError({ name: "RateLimitError", retryAfter: 5 })).toBe("unreachable");
    expect(mapDiscordError({ name: "DiscordAPIError[10003]", code: 10003, status: 404 })).toBe("unknown");
    expect(mapDiscordError("surprise")).toBe("unknown");
    expect(mapDiscordError(undefined)).toBe("unknown");
  });

  it("AC-4.1 exchangeIdentity returns the ID and username as strings, including a 19-digit ID unchanged", async () => {
    routes.set("POST /api/v10/oauth2/token", { status: 200, body: { access_token: "tok-1", token_type: "Bearer" } });
    routes.set("GET /api/v10/users/@me", { status: 200, body: { id: BIG_ID, username: "alex", discriminator: "0" } });
    const r = await port().exchangeIdentity({ code: "abc", redirectUri: "http://localhost:3000/link/discord/callback" });
    expect(r).toEqual({ id: BIG_ID, username: "alex" });
    expect(typeof r.id).toBe("string");
    const tokenCall = seen[0]!;
    expect(tokenCall.body).toContain("code=abc");
    expect(tokenCall.body).toContain("grant_type=authorization_code");
    expect(seen[1]!.auth).toBe("Bearer tok-1");
  });

  it("the authorisation URL carries scope identify and no other scope", () => {
    const url = new URL(port().authorizeUrl({ state: "st1", redirectUri: "http://localhost:3000/link/discord/callback" }));
    expect(url.searchParams.get("scope")).toBe("identify");
    expect(url.searchParams.getAll("scope")).toHaveLength(1);
    expect(url.searchParams.get("state")).toBe("st1");
    expect(url.searchParams.get("client_id")).toBe("1001");
    expect(url.toString()).not.toContain(SECRET);
    expect(url.toString()).not.toContain(BOT);
  });

  it("sendDirectMessage makes at most one channel creation and one message post and returns dm_closed when the loopback server answers 50007", async () => {
    routes.set("POST /api/v10/users/@me/channels", { status: 200, body: { id: "555" } });
    routes.set("POST /api/v10/channels/555/messages", { status: 400, body: { code: 50007, message: "Cannot send messages to this user" } });
    const r = await port().sendDirectMessage("1001", "hello");
    expect(r).toEqual({ ok: false, reason: "dm_closed" });
    expect(seen.filter((s) => s.url.endsWith("/users/@me/channels"))).toHaveLength(1);
    expect(seen.filter((s) => s.url.endsWith("/messages"))).toHaveLength(1);
    expect(seen[0]!.auth).toBe(`Bot ${BOT}`);
    expect(JSON.parse(seen[0]!.body)).toEqual({ recipient_id: "1001" });
    expect(JSON.parse(seen[1]!.body)).toEqual({ content: "hello" });
  });

  it("AC-4.7 sendDirectMessage against a loopback server answering 500 makes exactly one message request and returns unreachable", async () => {
    routes.set("POST /api/v10/users/@me/channels", { status: 200, body: { id: "555" } });
    routes.set("POST /api/v10/channels/555/messages", { status: 500, body: { message: "boom" } });
    const r = await port().sendDirectMessage("1001", "hello");
    expect(r).toEqual({ ok: false, reason: "unreachable" });
    expect(seen.filter((s) => s.url.endsWith("/messages"))).toHaveLength(1);
  });

  it("a rate-limit answer is not waited on and maps to unreachable after one request", async () => {
    routes.set("POST /api/v10/users/@me/channels", { status: 200, body: { id: "555" } });
    routes.set("POST /api/v10/channels/555/messages", {
      status: 429,
      body: { message: "You are being rate limited.", retry_after: 30, global: false },
      headers: { "retry-after": "30", "x-ratelimit-limit": "1", "x-ratelimit-remaining": "0", "x-ratelimit-reset-after": "30", "x-ratelimit-bucket": "b1" },
    });
    const started = Date.now();
    const r = await port().sendDirectMessage("1001", "hello");
    expect(r).toEqual({ ok: false, reason: "unreachable" });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(seen.filter((s) => s.url.endsWith("/messages"))).toHaveLength(1);
  });

  it("botInGuild, isGuildMember and checkConnection read the loopback answers", async () => {
    routes.set("GET /api/v10/guilds/9/members/1001", { status: 200, body: { user: { id: "1001" } } });
    routes.set("GET /api/v10/guilds/9/members/1002", { status: 404, body: { code: 10007, message: "Unknown Member" } });
    routes.set("GET /api/v10/guilds/9", { status: 200, body: { id: "9" } });
    routes.set("GET /api/v10/guilds/8", { status: 404, body: { code: 10004, message: "Unknown Guild" } });
    routes.set("GET /api/v10/users/@me", { status: 200, body: { id: "77" } });
    const p = port();
    expect(await p.isGuildMember("9", "1001")).toBe(true);
    expect(await p.isGuildMember("9", "1002")).toBe(false);
    expect(await p.botInGuild("9")).toBe(true);
    expect(await p.botInGuild("8")).toBe(false);


    expect(await p.checkConnection("9")).toEqual({ ok: true });
    expect(await p.checkConnection("8")).toEqual({ ok: false, reason: "guild_unreachable" });
    expect(await p.checkConnection()).toEqual({ ok: true });
    routes.set("GET /api/v10/users/@me", { status: 401, body: { code: 0, message: "401: Unauthorized" } });
    expect(await p.checkConnection("9")).toEqual({ ok: false, reason: "invalid_token" });
  });

  it("AC-4.9 no returned value and no thrown message contains the bot token or the client secret", async () => {
    routes.set("POST /api/v10/oauth2/token", { status: 400, body: { error: "invalid_grant", echo: `${SECRET} ${BOT}` } });
    routes.set("GET /api/v10/guilds/", { status: 500, body: { message: `${BOT} ${SECRET}` } });
    routes.set("POST /api/v10/users/@me/channels", { status: 401, body: { message: `${BOT}` } });
    const p = port();
    const seenText: string[] = [];
    await p.exchangeIdentity({ code: "x", redirectUri: "http://localhost/cb" }).catch((e: unknown) => {
      seenText.push(String((e as Error).message), String((e as Error).stack));
    });
    await p.isGuildMember("9", "1").catch((e: unknown) => seenText.push(String((e as Error).message), String((e as Error).stack)));
    await p.botInGuild("9").catch((e: unknown) => seenText.push(String((e as Error).message), String((e as Error).stack)));
    seenText.push(JSON.stringify(await p.sendDirectMessage("1", "t")), JSON.stringify(await p.checkConnection("9")));
    const down = createDiscordPort({ botToken: BOT, clientId: "1", clientSecret: SECRET, apiBase: "http://127.0.0.1:1", oauthBase: "http://127.0.0.1:1" });
    await down.exchangeIdentity({ code: "x", redirectUri: "http://localhost/cb" }).catch((e: unknown) => seenText.push(String((e as Error).message), String((e as Error).stack)));
    seenText.push(JSON.stringify(await down.sendDirectMessage("1", "t")));
    expect(seenText.length).toBeGreaterThan(5);
    for (const t of seenText) {
      expect(t).not.toContain(BOT);
      expect(t).not.toContain(SECRET);
    }
  });
});

describe("gateway connection (A-4)", () => {
  class FakeClient implements GatewayClientLike {
    logins: string[] = [];
    destroyed = 0;
    loginResult: () => Promise<unknown> = () => Promise.resolve("ok");
    login(token: string): Promise<unknown> {
      this.logins.push(token);
      return this.loginResult();
    }
    destroy(): void {
      this.destroyed++;
    }
  }

  function withClient(client: FakeClient = new FakeClient()) {
    const made: FakeClient[] = [];
    const p = createDiscordPort({
      botToken: BOT,
      clientId: "1001",
      clientSecret: SECRET,
      apiBase: `${base}/api`,
      oauthBase: base,
      createClient: () => {
        made.push(client);
        return client;
      },
    });
    return { p, client, made };
  }

  it("the real client asks for the Guilds intent only, and building the port opens no connection", () => {
    expect(GATEWAY_INTENTS).toEqual([1]); // GatewayIntentBits.Guilds
    const client = createGatewayClient();
    expect(Number(client.options.intents.bitfield)).toBe(1);
    void client.destroy();
    // Constructing the port, with the default client factory, makes no client and no request.
    const p = createDiscordPort({ botToken: BOT, clientId: "1001", clientSecret: SECRET });
    expect(typeof p.start).toBe("function");
  });

  it("start logs in once with the bot token and keeps the connection; a second start does not log in again", async () => {
    const { p, client, made } = withClient();
    expect(made).toHaveLength(0); // nothing before start
    expect(await p.start()).toEqual({ ok: true });
    expect(await p.start()).toEqual({ ok: true });
    expect(made).toHaveLength(1);
    expect(client.logins).toEqual([BOT]);
    expect(client.destroyed).toBe(0);
    await p.stop();
    await p.stop();
    expect(client.destroyed).toBe(1);
  });

  it("a failed login is returned with a plain reason and never thrown, carries no token text, and a later start tries again", async () => {
    const client = new FakeClient();
    client.loginResult = () => Promise.reject(Object.assign(new Error(`An invalid token was provided ${BOT}`), { code: "TokenInvalid" }));
    const { p } = withClient(client);
    const first = await p.start();
    expect(first).toEqual({ ok: false, reason: "invalid_token" });
    expect(JSON.stringify(first)).not.toContain(BOT);
    client.loginResult = () => Promise.reject(Object.assign(new Error("getaddrinfo ENOTFOUND gateway.discord.gg"), { code: "ENOTFOUND" }));
    expect(await p.start()).toEqual({ ok: false, reason: "unreachable" });
    client.loginResult = () => Promise.reject(new Error("something odd"));
    expect(await p.start()).toEqual({ ok: false, reason: "unknown" });
    client.loginResult = () => Promise.resolve("ok");
    expect(await p.start()).toEqual({ ok: true });
    expect(client.logins).toHaveLength(4);
  });

  it("a direct message waits for a login that is still in progress, so the bot is connected before anything is sent", async () => {
    const client = new FakeClient();
    let finish!: () => void;
    const gate = new Promise((resolve) => {
      finish = () => resolve("ok");
    });
    client.loginResult = () => gate;
    const { p } = withClient(client);
    routes.set("POST /api/v10/users/@me/channels", { status: 200, body: { id: "555" } });
    routes.set("POST /api/v10/channels/555/messages", { status: 200, body: { id: "9" } });
    void p.start();
    const sending = p.sendDirectMessage("1001", "hi");
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toEqual([]);
    finish();
    expect(await sending).toEqual({ ok: true });
    expect(seen.map((s) => s.method)).toEqual(["POST", "POST"]);
  });

  it("a direct message is still tried when the login failed, and the answer is the REST answer", async () => {
    const client = new FakeClient();
    client.loginResult = () => Promise.reject(new Error("no"));
    const { p } = withClient(client);
    await p.start();
    routes.set("POST /api/v10/users/@me/channels", { status: 200, body: { id: "555" } });
    routes.set("POST /api/v10/channels/555/messages", { status: 403, body: { message: "Missing Access", code: 50001 } });
    expect(await p.sendDirectMessage("1001", "hi")).toEqual({ ok: false, reason: "missing_permission" });
  });

  it("checkConnection reconnects a gateway that failed earlier, so Check now is the retry", async () => {
    const client = new FakeClient();
    client.loginResult = () => Promise.reject(new Error("no"));
    const { p } = withClient(client);
    await p.start();
    routes.set("GET /api/v10/users/@me", { status: 200, body: { id: "1" } });
    client.loginResult = () => Promise.resolve("ok");
    expect(await p.checkConnection()).toEqual({ ok: true });
    expect(client.logins).toHaveLength(2);
    client.loginResult = () => Promise.reject(Object.assign(new Error("x"), { code: "TokenInvalid" }));
    await p.stop();
    expect(await p.checkConnection()).toEqual({ ok: false, reason: "invalid_token" });
  });
});
