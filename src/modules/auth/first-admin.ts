import type { Config } from "../../config/index.js";
import type { Db } from "../../db/connection.js";
import type { Logger } from "../../log.js";
import { countActiveAdmins, findByEmail, grantAdmin } from "../registry/people.js";

/**
 * Keeps the registry from being left without an Admin. Run at start and when the first-Admin email signs in.
 * Grants only when no active Admin exists and the first-Admin email belongs to an active person.
 */
export function ensureFirstAdmin(
  db: Db,
  config: Pick<Config, "firstAdminEmail">,
  now: string,
  log: Logger,
): "ok" | "granted" | "no_active_admin" {
  if (countActiveAdmins(db) > 0) return "ok";
  const person = findByEmail(db, config.firstAdminEmail, { activeOnly: true });
  if (!person) {
    // An empty registry is a fresh install, not a recovery case (B-10).
    const people = db.prepare("SELECT COUNT(*) AS n FROM people").get() as { n: number };
    if (people.n > 0) log.warn("no active admin and the first admin is not active; see the README recovery section");
    return "no_active_admin";
  }
  grantAdmin(db, person.id, now, "first admin restored");
  log.info("first admin restored", { personId: person.id });
  return "granted";
}
