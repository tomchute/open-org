import { Client, GatewayIntentBits, HTTPError, RateLimitError, REST, Routes } from "discord.js";
import type { DiscordPort, DmFailure, GatewayStart } from "../../ports/discord.js";

/** The Guilds intent only (D-15). No privileged intent, no message content. */
export const GATEWAY_INTENTS = [GatewayIntentBits.Guilds];

/** The slice of a discord.js `Client` the adapter uses, so tests inject one that never opens a connection. */
export interface GatewayClientLike {
  login(token: string): Promise<unknown>;
  destroy(): Promise<void> | void;
}

/** Builds the real discord.js client. Building it opens nothing: only `login` connects. */
export function createGatewayClient(): Client {
  return new Client({ intents: GATEWAY_INTENTS });
}

/** How long a direct message waits for a login that is still in progress. */
const GATEWAY_WAIT_MS = 10_000;

export interface DiscordPortOptions {
  botToken: string;
  clientId: string;
  clientSecret: string;
  /** Base of the REST API, default `https://discord.com/api` (the version is appended by the client). */
  apiBase?: string;
  /** Base for the browser authorisation page and the OAuth token and identity calls, default `https://discord.com`. */
  oauthBase?: string;
  /** Transport for the OAuth code exchange; default global `fetch`. Tests inject a loopback or a fake. */
  fetch?: typeof fetch;
  /** The gateway client factory; default `createGatewayClient`. Tests inject a fake so no real connection is made. */
  createClient?: () => GatewayClientLike;
}

/** Thrown by the adapter for any failure other than a mapped one. The message is fixed text: no token, secret or ID. */
export class DiscordAdapterError extends Error {
  readonly reason: DmFailure;
  constructor(reason: DmFailure, message: string) {
    super(message);
    this.name = "DiscordAdapterError";
    this.reason = reason;
  }
}

const NETWORK_CODES = /^(ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE|UND_ERR)/;

function numeric(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/**
 * Maps any thrown value to a fixed reason. Works on the library's error classes and on plain objects shaped like
 * them (`status`, `code`). Nothing from the error text is carried into the result.
 */
export function mapDiscordError(e: unknown): DmFailure {
  if (e instanceof DiscordAdapterError) return e.reason;
  if (e === null || typeof e !== "object") return "unknown";
  const o = e as { status?: unknown; code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
  const status = numeric(o.status);
  const code = numeric(o.code);
  if (code === 50007) return "dm_closed";
  if (code === 50013 || status === 403) return "missing_permission";
  if (status === 401) return "invalid_token";
  if (e instanceof RateLimitError || o.name === "RateLimitError") return "unreachable";
  if (e instanceof HTTPError) return "unreachable";
  if (status !== undefined && (status >= 500 || status === 429)) return "unreachable";
  if (status !== undefined) return "unknown";
  const cause = typeof o.cause === "object" && o.cause !== null ? (o.cause as { code?: unknown }) : undefined;
  const textCode = typeof o.code === "string" ? o.code : typeof cause?.code === "string" ? cause.code : "";
  if (NETWORK_CODES.test(textCode)) return "unreachable";
  if (o.name === "AbortError" || o.name === "TimeoutError") return "unreachable";
  if (typeof o.message === "string" && /fetch failed|timed? ?out|socket hang up/i.test(o.message)) return "unreachable";
  return "unknown";
}

function statusOf(e: unknown): number | undefined {
  return typeof e === "object" && e !== null ? numeric((e as { status?: unknown }).status) : undefined;
}

const FIXED: Record<DmFailure, string> = {
  dm_closed: "Discord refused: direct messages are closed",
  missing_permission: "Discord refused: missing permission",
  invalid_token: "Discord rejected the credentials",
  unreachable: "Cannot reach Discord",
  unknown: "Unexpected answer from Discord",
};

function sanitised(e: unknown): DiscordAdapterError {
  const reason = mapDiscordError(e);
  return new DiscordAdapterError(reason, FIXED[reason]);
}

function gatewayReason(e: unknown): Extract<GatewayStart, { ok: false }>["reason"] {
  if (typeof e === "object" && e !== null && (e as { code?: unknown }).code === "TokenInvalid") return "invalid_token"; // unverified: discord.js error code
  const reason = mapDiscordError(e);
  return reason === "invalid_token" || reason === "unreachable" ? reason : "unknown";
}

/**
 * The real Discord port. REST calls and the OAuth exchange make one attempt per call: no retries, and a
 * rate-limit answer is rejected instead of waited on.
 *
 * UNVERIFIED (A-4; needs a live bot): Discord's documentation says a bot must connect to and identify with the
 * gateway at least once before it can use the Create Message endpoint. So `start()` logs a discord.js client in
 * with the Guilds intent only, and keeps it for the life of the process. Every assumption about the gateway is in
 * this file: that `login()` resolving means the bot has identified; that `TokenInvalid` is the code for a bad
 * token; that a message sent without a prior connection can fail. If any is wrong, change it here only.
 */
export function createDiscordPort(opts: DiscordPortOptions): DiscordPort {
  const oauthBase = (opts.oauthBase ?? "https://discord.com").replace(/\/+$/, "");
  const transport = opts.fetch ?? fetch;
  const rest = new REST({
    version: "10",
    retries: 0,
    timeout: 15000,
    rejectOnRateLimit: () => true,
    ...(opts.apiBase === undefined ? {} : { api: opts.apiBase.replace(/\/+$/, "") }),
  }).setToken(opts.botToken);

  const makeClient = opts.createClient ?? createGatewayClient;
  let client: GatewayClientLike | undefined;
  let connected = false;
  let connecting: Promise<GatewayStart> | undefined;

  async function destroyClient(): Promise<void> {
    const c = client;
    client = undefined;
    connected = false;
    try {
      await c?.destroy();
    } catch {
      // closing a client that never connected can throw; nothing to report
    }
  }

  function start(): Promise<GatewayStart> {
    if (connected) return Promise.resolve({ ok: true });
    connecting ??= (async (): Promise<GatewayStart> => {
      try {
        client ??= makeClient();
        await client.login(opts.botToken);
        connected = true;
        return { ok: true };
      } catch (e) {
        await destroyClient(); // a retry starts from a fresh client
        return { ok: false, reason: gatewayReason(e) }; // fixed reason only: the library's text can carry the token
      } finally {
        connecting = undefined;
      }
    })();
    return connecting;
  }

  /** Waits (bounded) for a login that is in progress; does not start one and ignores its outcome. */
  async function settled(): Promise<void> {
    const pending = connecting;
    if (pending === undefined) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([pending, new Promise<void>((r) => (timer = setTimeout(r, GATEWAY_WAIT_MS)))]);
    clearTimeout(timer);
  }

  return {
    start,

    async stop() {
      const pending = connecting;
      if (pending !== undefined) await pending;
      await destroyClient();
    },

    authorizeUrl({ state, redirectUri }) {
      const q = new URLSearchParams({
        client_id: opts.clientId,
        response_type: "code",
        scope: "identify",
        redirect_uri: redirectUri,
        state,
      });
      return `${oauthBase}/oauth2/authorize?${q.toString()}`;
    },

    async exchangeIdentity({ code, redirectUri }) {
      try {
        const tokenRes = await transport(`${oauthBase}/api/v10/oauth2/token`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
          body: new URLSearchParams({
            client_id: opts.clientId,
            client_secret: opts.clientSecret,
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
          }).toString(),
          signal: AbortSignal.timeout(15000),
        });
        if (!tokenRes.ok) throw new DiscordAdapterError(tokenRes.status >= 500 ? "unreachable" : "unknown", "Discord refused the sign-in code");
        const tokenBody = (await tokenRes.json()) as { access_token?: unknown };
        if (typeof tokenBody.access_token !== "string" || tokenBody.access_token === "") {
          throw new DiscordAdapterError("unknown", "Discord sign-in gave no access token");
        }
        const userRes = await transport(`${oauthBase}/api/v10/users/@me`, {
          headers: { authorization: `Bearer ${tokenBody.access_token}`, accept: "application/json" },
          signal: AbortSignal.timeout(15000),
        });
        if (!userRes.ok) throw new DiscordAdapterError(userRes.status >= 500 ? "unreachable" : "unknown", "Discord would not give the account");
        // Discord sends snowflakes as strings; a number would already be rounded, so it is refused.
        const user = (await userRes.json()) as { id?: unknown; username?: unknown };
        if (typeof user.id !== "string" || !/^\d{1,32}$/.test(user.id) || typeof user.username !== "string") {
          throw new DiscordAdapterError("unknown", "Discord gave an unexpected account");
        }
        return { id: user.id, username: user.username };
      } catch (e) {
        throw sanitised(e);
      }
    },

    async isGuildMember(guildId, userId) {
      try {
        await rest.get(Routes.guildMember(guildId, userId));
        return true;
      } catch (e) {
        if (statusOf(e) === 404) return false;
        throw sanitised(e);
      }
    },

    async botInGuild(guildId) {
      try {
        await rest.get(Routes.guild(guildId));
        return true;
      } catch (e) {
        const s = statusOf(e);
        if (s === 404 || s === 403) return false;
        throw sanitised(e);
      }
    },

    async checkConnection(guildId) {
      try {
        await rest.get(Routes.user("@me"));
      } catch (e) {
        return { ok: false, reason: mapDiscordError(e) === "invalid_token" ? "invalid_token" : "unreachable" };
      }
      // "Check now" doubles as the retry for a gateway login that failed at start-up.
      const gateway = await start();
      if (!gateway.ok) return { ok: false, reason: gateway.reason === "invalid_token" ? "invalid_token" : "unreachable" };
      if (guildId === undefined) return { ok: true };
      try {
        await rest.get(Routes.guild(guildId));
        return { ok: true };
      } catch (e) {
        const s = statusOf(e);
        if (s === 404 || s === 403) return { ok: false, reason: "guild_unreachable" };
        return { ok: false, reason: mapDiscordError(e) === "invalid_token" ? "invalid_token" : "unreachable" };
      }
    },

    async sendDirectMessage(userId, text) {
      await settled();
      try {
        const channel = (await rest.post(Routes.userChannels(), { body: { recipient_id: userId } })) as { id?: unknown };
        if (typeof channel.id !== "string") return { ok: false, reason: "unknown" };
        await rest.post(Routes.channelMessages(channel.id), { body: { content: text } });
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: mapDiscordError(e) };
      }
    },
  };
}
