import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import type { Config } from "../../config/index.js";

/** How long a Google sign-in may take from the start click to the callback. */
export const LOGIN_COOKIE_MINUTES = 10;

/** Distinct HKDF label: the session-ID hash and this cookie never share a key. */
const KEY_LABEL = "open-org/google-login-cookie/v1";

export interface LoginCookieData {
  state: string;
  nonce: string;
  codeVerifier: string;
  /** Epoch milliseconds after which the cookie is refused. */
  expiresAt: number;
}

function key(config: Pick<Config, "sessionSecret">): Buffer {
  return Buffer.from(hkdfSync("sha256", config.sessionSecret, "", KEY_LABEL, 32));
}

function mac(config: Pick<Config, "sessionSecret">, body: string): Buffer {
  return createHmac("sha256", key(config)).update(body).digest();
}

/** Constant-time string comparison (hashes first, so lengths do not leak). */
export function sameString(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

/** A fresh attempt: random state, nonce and PKCE verifier, valid for 10 minutes. */
export function newLoginData(now: Date): LoginCookieData {
  return {
    state: randomBytes(32).toString("base64url"),
    nonce: randomBytes(32).toString("base64url"),
    codeVerifier: randomBytes(32).toString("base64url"),
    expiresAt: now.getTime() + LOGIN_COOKIE_MINUTES * 60_000,
  };
}

/** `base64url(json).base64url(hmac-sha256)`. */
export function sealLoginCookie(config: Pick<Config, "sessionSecret">, data: LoginCookieData): string {
  const body = Buffer.from(JSON.stringify({ s: data.state, n: data.nonce, v: data.codeVerifier, e: data.expiresAt })).toString("base64url");
  return `${body}.${mac(config, body).toString("base64url")}`;
}

/** The cookie's contents, or undefined if it is malformed, its MAC is wrong or it has expired. */
export function openLoginCookie(config: Pick<Config, "sessionSecret">, value: string | undefined, now: Date): LoginCookieData | undefined {
  if (!value) return undefined;
  const parts = value.split(".");
  if (parts.length !== 2) return undefined;
  const [body, tag] = parts as [string, string];
  const given = Buffer.from(tag, "base64url");
  const expected = mac(config, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const p = parsed as { s?: unknown; n?: unknown; v?: unknown; e?: unknown };
  if (typeof p.s !== "string" || typeof p.n !== "string" || typeof p.v !== "string" || typeof p.e !== "number") return undefined;
  if (p.e <= now.getTime()) return undefined;
  return { state: p.s, nonce: p.n, codeVerifier: p.v, expiresAt: p.e };
}
