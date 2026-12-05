import { createHash } from "node:crypto";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { SignInError } from "../../ports/index.js";
import type { ModuleContext } from "../../web/module.js";
import { flash } from "../../web/respond.js";
import type { AppEnv } from "../../web/types.js";
import { Layout } from "../../web/views/layout.js";
import { countActiveAdmins, findByEmail } from "../registry/people.js";
import { decideSignIn, type RefusalReason } from "./decision.js";
import { ensureFirstAdmin } from "./first-admin.js";
import { LOGIN_COOKIE_MINUTES, newLoginData, openLoginCookie, sameString, sealLoginCookie } from "./login-cookie.js";
import {
  cookieOptions,
  createSession,
  destroySession,
  LOGIN_COOKIE,
  SESSION_ABSOLUTE_DAYS,
  SESSION_COOKIE,
} from "./sessions.js";

/** The only scopes Open Org ever asks Google for at sign-in (AC-2.9). */
export const SIGN_IN_SCOPES = ["openid", "email", "profile"];

const LOGIN_MESSAGES: Record<string, string> = {
  domain: "Only accounts in this organisation's Google Workspace can sign in.",
  not_in_registry: "You are not in Open Org yet. Ask an Admin to run a sync, then try again.",
  refused: "Sign-in was refused. If you think this is a mistake, ask an Admin.",
  expired: "That sign-in attempt expired or was not started here. Please try again.",
};

type Ctx = Context<AppEnv>;

function emailDomain(email: string): string {
  return email.includes("@") ? email.slice(email.lastIndexOf("@") + 1).slice(0, 100) : "";
}

export function registerAuthRoutes(ctx: ModuleContext): void {
  const { app, db, config, ports, clock, log } = ctx;
  const nowIso = () => clock.now().toISOString();
  const redirectUri = `${config.baseUrl}/auth/google/callback`;

  function clearLoginCookie(c: Ctx): void {
    deleteCookie(c, LOGIN_COOKIE, { path: "/", secure: true });
  }

  function refusalPage(c: Ctx, code: "domain" | "not_in_registry" | "refused" | "expired"): Response | Promise<Response> {
    clearLoginCookie(c);
    const text =
      code === "domain"
        ? `Only ${config.workspaceDomain} accounts can sign in to Open Org. Sign in with your ${config.workspaceDomain} Google account.`
        : LOGIN_MESSAGES[code]!;
    return c.html(
      <Layout title="Sign-in refused">
        <p>{text}</p>
        <p>
          <a href="/login">Back to sign in</a>
        </p>
      </Layout>,
      403,
    );
  }

  function refusal(c: Ctx, reason: string, page: "domain" | "not_in_registry" | "refused" | "expired", domain?: string): Response | Promise<Response> {
    log.info("sign-in refused", { reason, ...(domain === undefined ? {} : { emailDomain: domain }) });
    return refusalPage(c, page);
  }

  app.get("/login", (c) => {
    if (c.get("actor")) return c.redirect("/", 302);
    const firstAdmin = findByEmail(db, config.firstAdminEmail);
    const noAdmin = countActiveAdmins(db) === 0 && firstAdmin !== undefined && !firstAdmin.active;
    return c.html(
      <Layout title="Sign in" notice={flash(c, LOGIN_MESSAGES)}>
        {noAdmin ? (
          <p class="notice" role="alert">
            No active admin; see the README recovery section
          </p>
        ) : null}
        <p>Sign in with your organisation's Google account.</p>
        <p>
          <a class="button" href="/auth/google/start">
            Sign in with Google
          </a>
        </p>
      </Layout>,
    );
  });

  // Sign-in attempts live in the signed `__Host-oo_login` cookie, not in the database, so a signed-out visitor
  // costs the server nothing and no flood of starts can block anyone else (S-1).
  app.get("/auth/google/start", (c) => {
    const data = newLoginData(clock.now());
    const codeChallenge = createHash("sha256").update(data.codeVerifier).digest("base64url");
    setCookie(c, LOGIN_COOKIE, sealLoginCookie(config, data), { ...cookieOptions, maxAge: LOGIN_COOKIE_MINUTES * 60 });
    const url = ports.googleSignIn.authorizeUrl({
      state: data.state,
      nonce: data.nonce,
      codeChallenge,
      redirectUri,
      scopes: [...SIGN_IN_SCOPES],
    });
    return c.redirect(url, 302);
  });

  app.get("/auth/google/callback", async (c) => {
    const state = c.req.query("state");
    const code = c.req.query("code");
    const cookieValue = getCookie(c, LOGIN_COOKIE);
    // Single use: the cookie is cleared here, success or failure, so a browser cannot replay the callback, and
    // Google's authorisation code is itself single-use, so a copied cookie and URL cannot be replayed either.
    clearLoginCookie(c);
    const attempt = openLoginCookie(config, cookieValue, clock.now());
    if (!attempt) return refusal(c, "state_cookie", "expired");
    if (!state || !sameString(state, attempt.state)) return refusal(c, "state_mismatch", "expired");
    if (c.req.query("error") !== undefined || !code) return refusal(c, "google_error", "refused");

    let claims;
    try {
      claims = await ports.googleSignIn.exchangeCode({ code, codeVerifier: attempt.codeVerifier, redirectUri });
    } catch (err) {
      return refusal(c, err instanceof SignInError ? `exchange_${err.kind}` : "exchange_unknown", "refused");
    }
    if (typeof claims.nonce !== "string" || !sameString(claims.nonce, attempt.nonce)) {
      return refusal(c, "nonce", "expired", emailDomain(claims.email));
    }

    const now = nowIso();
    const decision = decideSignIn({ db, config, now, log }, claims);
    if (decision.kind === "refused") {
      const reason: RefusalReason = decision.reason;
      const page = reason === "domain" ? "domain" : reason === "not_in_registry" ? "not_in_registry" : "refused";
      return refusal(c, reason, page, emailDomain(claims.email));
    }
    if (claims.email.trim().toLowerCase() === config.firstAdminEmail.toLowerCase()) ensureFirstAdmin(db, config, now, log);

    // A new ID every time: whatever session cookie the browser arrived with is ended, never reused.
    destroySession(db, config, getCookie(c, SESSION_COOKIE));
    const session = createSession(db, config, decision.personId, now);
    clearLoginCookie(c);
    setCookie(c, SESSION_COOKIE, session.cookieValue, { ...cookieOptions, maxAge: SESSION_ABSOLUTE_DAYS * 86_400 });
    log.info("sign-in ok", { personId: decision.personId });
    return c.redirect("/", 302);
  });

  app.post("/logout", (c) => {
    destroySession(db, config, getCookie(c, SESSION_COOKIE));
    deleteCookie(c, SESSION_COOKIE, { path: "/", secure: true });
    return c.redirect("/login", 303);
  });
}
