import type { Config } from "../../config/index.js";
import type { Db } from "../../db/connection.js";
import type { Logger } from "../../log.js";
import type { IdClaims } from "../../ports/google-signin.js";
import {
  attachSubject,
  countActiveAdmins,
  findByEmail,
  grantAdmin,
  insertPerson,
  RegistryError,
} from "../registry/people.js";

export type RefusalReason = "domain" | "unverified" | "inactive" | "not_in_registry" | "subject_mismatch";

export type SignInDecision = { kind: "ok"; personId: number } | { kind: "refused"; reason: RefusalReason };

export interface DecisionDeps {
  db: Db;
  config: Pick<Config, "workspaceDomain" | "firstAdminEmail">;
  now: string;
  log?: Logger;
}

function domainOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1);
}

/**
 * The whole sign-in policy, over claims that the port has already verified (signature, audience, issuer,
 * expiry). It writes: it may create the first Admin, attach the token subject and grant Admin. It returns
 * no registry contents.
 */
export function decideSignIn(deps: DecisionDeps, claims: IdClaims): SignInDecision {
  const { db, config, now, log } = deps;
  const refuse = (reason: RefusalReason): SignInDecision => ({ kind: "refused", reason });
  const workspace = config.workspaceDomain.toLowerCase();

  // 1. Google must say the address is verified.
  if (claims.email_verified !== true) return refuse("unverified");

  // 2. The address itself must be in the domain: exact match after the last "@", ignoring letter case.
  const email = claims.email.trim();
  if (!email.includes("@") || domainOf(email).toLowerCase() !== workspace) return refuse("domain");

  // 2b. The hosted-domain claim must be present and equal (D-03). One line, so a wrong live assumption is a one-file fix.
  if (typeof claims.hd !== "string" || claims.hd.toLowerCase() !== workspace) return refuse("domain");

  const run = db.transaction((): SignInDecision => {
    const isFirstAdminEmail = email.toLowerCase() === config.firstAdminEmail.toLowerCase();

    // 3. The active record with this email; an inactive record is never reactivated by signing in.
    let person = findByEmail(db, email, { activeOnly: true });
    if (!person) {
      if (findByEmail(db, email)) return refuse("inactive");
      // 4. Not in the registry: only the first-Admin email may be created here.
      if (!isFirstAdminEmail) return refuse("not_in_registry");
    }

    // 5. Store the token subject next to the directory ID; they are never assumed equal (D-17).
    const owner = db.prepare("SELECT id FROM people WHERE google_sub = ?").get(claims.sub) as { id: number } | undefined;
    if (owner && owner.id !== person?.id) {
      log?.warn("sign-in refused", { reason: "subject_mismatch", detail: "subject belongs to another record" });
      return refuse("subject_mismatch");
    }
    if (!person) {
      person = insertPerson(
        db,
        { email, displayName: claims.name?.trim() || email.slice(0, email.lastIndexOf("@")), role: countActiveAdmins(db) === 0 ? "admin" : "team" },
        now,
      );
    }
    try {
      attachSubject(db, person.id, claims.sub, now);
    } catch (err) {
      if (err instanceof RegistryError && err.code === "subject_mismatch") {
        log?.warn("sign-in refused", { reason: "subject_mismatch", personId: person.id });
        return refuse("subject_mismatch");
      }
      throw err;
    }

    // 6. The first-Admin email regains Admin when none is left.
    if (isFirstAdminEmail && countActiveAdmins(db) === 0) grantAdmin(db, person.id, now, "first admin sign-in");
    return { kind: "ok", personId: person.id };
  });
  return run();
}
