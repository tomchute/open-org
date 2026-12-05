import { createHmac, randomBytes } from "node:crypto";
import type { Config } from "../../config/index.js";
import type { Db } from "../../db/connection.js";
import type { Actor, Role } from "../../web/types.js";

/** Absolute lifetime of a session. */
export const SESSION_ABSOLUTE_DAYS = 7;
/** A session with no request for this long is dead. */
export const SESSION_IDLE_HOURS = 8;
/** `last_seen_at` is rewritten at most this often. */
const TOUCH_EVERY_MS = 60_000;

export const SESSION_COOKIE = "__Host-oo_session";
export const LOGIN_COOKIE = "__Host-oo_login";

/** Attributes for every cookie Open Org sets. No `domain`, so the `__Host-` prefix rules hold. */
export const cookieOptions = { httpOnly: true, secure: true, sameSite: "Lax", path: "/" } as const;

const ID_SHAPE = /^[A-Za-z0-9_-]{43}$/;

function hashId(config: Pick<Config, "sessionSecret">, id: string): string {
  return createHmac("sha256", config.sessionSecret).update(id).digest("hex");
}

/**
 * Starts a session. The 256-bit ID is returned once, as the cookie value; only its keyed hash is stored.
 * Every call makes a new ID, so a sign-in never reuses one the browser already holds (no fixation).
 */
export function createSession(
  db: Db,
  config: Pick<Config, "sessionSecret">,
  personId: number,
  now: string,
): { cookieValue: string; csrfToken: string } {
  const cookieValue = randomBytes(32).toString("base64url");
  const csrfToken = randomBytes(32).toString("base64url");
  const expires = new Date(new Date(now).getTime() + SESSION_ABSOLUTE_DAYS * 86_400_000).toISOString();
  db.prepare(
    "INSERT INTO sessions (id_hash, person_id, csrf_token, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(hashId(config, cookieValue), personId, csrfToken, now, now, expires);
  return { cookieValue, csrfToken };
}

interface SessionRow {
  id_hash: string;
  person_id: number;
  csrf_token: string;
  last_seen_at: string;
  expires_at: string;
  email: string;
  display_name: string;
  role: Role;
  active: number;
}

/**
 * Resolves a cookie to an actor. The role and the active state are read from `people` on this call, never
 * from the cookie. An unknown, expired or idle session, or one whose person is inactive, gives undefined
 * (and the row of an expired or inactive one is deleted).
 */
export function loadSession(
  db: Db,
  config: Pick<Config, "sessionSecret">,
  cookieValue: string | undefined,
  now: string,
): { actor: Actor } | undefined {
  if (cookieValue === undefined || !ID_SHAPE.test(cookieValue)) return undefined;
  const idHash = hashId(config, cookieValue);
  const row = db
    .prepare(
      `SELECT s.id_hash, s.person_id, s.csrf_token, s.last_seen_at, s.expires_at,
              p.email, p.display_name, p.role, p.active
       FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.id_hash = ?`,
    )
    .get(idHash) as SessionRow | undefined;
  if (!row) return undefined;
  const t = new Date(now).getTime();
  const idleLimit = new Date(row.last_seen_at).getTime() + SESSION_IDLE_HOURS * 3_600_000;
  if (row.active !== 1 || new Date(row.expires_at).getTime() <= t || idleLimit <= t) {
    db.prepare("DELETE FROM sessions WHERE id_hash = ?").run(idHash);
    return undefined;
  }
  if (t - new Date(row.last_seen_at).getTime() >= TOUCH_EVERY_MS) {
    db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?").run(now, idHash);
  }
  return {
    actor: {
      personId: row.person_id,
      role: row.role,
      email: row.email,
      displayName: row.display_name,
      csrfToken: row.csrf_token,
    },
  };
}

export function destroySession(db: Db, config: Pick<Config, "sessionSecret">, cookieValue: string | undefined): void {
  if (cookieValue === undefined || !ID_SHAPE.test(cookieValue)) return;
  db.prepare("DELETE FROM sessions WHERE id_hash = ?").run(hashId(config, cookieValue));
}

/** Removes every expired session; returns how many. */
export function purgeExpiredSessions(db: Db, now: string): number {
  return db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now).changes;
}
