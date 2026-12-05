import { randomBytes } from "node:crypto";
import type { Db } from "../db/connection.js";

export type OauthPurpose = "google" | "discord";

export const OAUTH_ATTEMPT_MINUTES = 10;

export interface OauthAttempt {
  state: string;
  purpose: OauthPurpose;
  personId?: number;
  nonce?: string;
  codeVerifier?: string;
  createdAt: string;
  expiresAt: string;
}

interface Row {
  state: string;
  purpose: OauthPurpose;
  person_id: number | null;
  nonce: string | null;
  code_verifier: string | null;
  created_at: string;
  expires_at: string;
}

function toAttempt(r: Row): OauthAttempt {
  return {
    state: r.state,
    purpose: r.purpose,
    ...(r.person_id === null ? {} : { personId: r.person_id }),
    ...(r.nonce === null ? {} : { nonce: r.nonce }),
    ...(r.code_verifier === null ? {} : { codeVerifier: r.code_verifier }),
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };
}

/** Starts an attempt: a fresh 32-byte random `state`, valid for 10 minutes. */
export function createAttempt(
  db: Db,
  purpose: OauthPurpose,
  data: { personId?: number; nonce?: string; codeVerifier?: string },
  now: Date,
): OauthAttempt {
  const state = randomBytes(32).toString("base64url");
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + OAUTH_ATTEMPT_MINUTES * 60_000).toISOString();
  db.prepare(
    "insert into oauth_attempts (state, purpose, person_id, nonce, code_verifier, created_at, expires_at) values (?, ?, ?, ?, ?, ?, ?)",
  ).run(state, purpose, data.personId ?? null, data.nonce ?? null, data.codeVerifier ?? null, createdAt, expiresAt);
  return {
    state,
    purpose,
    ...(data.personId === undefined ? {} : { personId: data.personId }),
    ...(data.nonce === undefined ? {} : { nonce: data.nonce }),
    ...(data.codeVerifier === undefined ? {} : { codeVerifier: data.codeVerifier }),
    createdAt,
    expiresAt,
  };
}

/**
 * Returns the attempt and deletes it in one transaction, or undefined if the state is unknown, already used,
 * expired (the expired row is removed) or belongs to another purpose (the row is left for its own purpose).
 */
export function consumeAttempt(db: Db, state: string, purpose: OauthPurpose, now: Date): OauthAttempt | undefined {
  return db.transaction((): OauthAttempt | undefined => {
    const row = db.prepare("select * from oauth_attempts where state = ?").get(state) as Row | undefined;
    if (!row) return undefined;
    if (row.purpose !== purpose) return undefined;
    db.prepare("delete from oauth_attempts where state = ?").run(state);
    if (row.expires_at <= now.toISOString()) return undefined;
    return toAttempt(row);
  })();
}

/** Removes expired attempts; returns how many. */
export function purgeExpiredAttempts(db: Db, now: Date): number {
  return db.prepare("delete from oauth_attempts where expires_at <= ?").run(now.toISOString()).changes;
}

/** How many attempts of this purpose have not expired. */
export function countLiveAttempts(db: Db, purpose: OauthPurpose, now: Date): number {
  const row = db.prepare("select count(*) as n from oauth_attempts where purpose = ? and expires_at > ?").get(purpose, now.toISOString()) as { n: number };
  return row.n;
}
