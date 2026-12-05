import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDiscordPort, mapDiscordError } from "./index.js";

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

function port() {
  return createDiscordPort({ botToken: BOT, clientId: "1001", clientSecret: SECRET, apiBase: `${base}/api`, oauthBase: base });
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
