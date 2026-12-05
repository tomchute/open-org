import type { Context } from "hono";
import { jsx } from "hono/jsx";
import { consumeAttempt, createAttempt, purgeExpiredAttempts } from "../../web/oauth-attempts.js";
import type { ModuleContext } from "../../web/module.js";
import type { Actor, AppEnv } from "../../web/types.js";
import { Layout } from "../../web/views/layout.js";
import { linkDiscord, listLinks, removeLink } from "../registry/linked-accounts.js";
import { RegistryError } from "../registry/people.js";
import { getDiscordServerId } from "../settings/settings.js";

export const LINK_REFUSALS = {
  no_server: "Discord is not set up yet. Ask an Admin to set the Discord server first.",
  bad_state: "That sign-in link is no longer valid. Start again from My record.",
  wrong_session: "That sign-in was started by someone else, so it was refused. Start again from your own My record.",
  cancelled: "Discord sign-in was cancelled. Nothing was linked.",
  exchange_failed: "Discord could not confirm your account just now. Try again in a few minutes.",
  not_member: "Join the server first, then try again.",
  membership_unavailable: "Open Org could not check the server just now. Try again in a few minutes.",
  duplicate: "That Discord account is already linked to someone else.",
  invalid: "Your Discord link could not be saved.",
} as const;

type Refusal = keyof typeof LINK_REFUSALS;

const STATUS: Record<Refusal, 400 | 403 | 409 | 502> = {
  no_server: 409,
  bad_state: 400,
  wrong_session: 403,
  cancelled: 400,
  exchange_failed: 502,
  not_member: 403,
  membership_unavailable: 502,
  duplicate: 409,
  invalid: 400,
};

export function mountLinkRoutes(ctx: Pick<ModuleContext, "app" | "config" | "db" | "ports" | "clock" | "log">): void {
  const { app, db, ports, clock, log } = ctx;
  const redirectUri = `${ctx.config.baseUrl}/link/discord/callback`;

  function refuse(c: Context<AppEnv>, actor: Actor, reason: Refusal): Response | Promise<Response> {
    log.warn("discord link refused", { reason });
    const page = jsx(
      Layout,
      { title: "Link Discord", actor },
      jsx("p", { class: "notice", role: "alert" }, LINK_REFUSALS[reason]),
      jsx("p", null, jsx("a", { href: "/me" }, "Back to My record")),
    );
    return c.html(page.toString(), STATUS[reason]);
  }

  app.post("/link/discord/start", (c) => {
    const actor = c.get("actor") as Actor;
    if (getDiscordServerId(db) === undefined) return refuse(c, actor, "no_server");
    // Signed-in only (the auth middleware runs first), so rows are bounded by the people in the registry.
    purgeExpiredAttempts(db, clock.now());
    const attempt = createAttempt(db, "discord", { personId: actor.personId }, clock.now());
    // A same-origin page with an ordinary link, not a 303 to Discord: browsers apply `form-action` to the whole
    // redirect chain of a form post, and the policy stays 'self' for every page (A-1). Following a link is not a
    // form submission, so it is not covered by `form-action`.
    const authorizeUrl = ports.discord.authorizeUrl({ state: attempt.state, redirectUri });
    const page = jsx(
      Layout,
      { title: "Link Discord", actor },
      jsx("p", null, "Continue to Discord to confirm which account is yours. Open Org only reads your Discord name and ID."),
      jsx("p", null, jsx("a", { id: "continue-to-discord", class: "button", href: authorizeUrl, rel: "noopener" }, "Continue to Discord")),
      jsx("p", null, jsx("a", { href: "/me" }, "Back to My record")),
    );
    return c.html(page.toString());
  });

  app.get("/link/discord/callback", async (c) => {
    const actor = c.get("actor") as Actor;
    const state = c.req.query("state");
    const code = c.req.query("code");
    const attempt = typeof state === "string" ? consumeAttempt(db, state, "discord", clock.now()) : undefined;
    if (!attempt) return refuse(c, actor, "bad_state");
    if (attempt.personId !== actor.personId) return refuse(c, actor, "wrong_session");
    if (typeof code !== "string" || code === "") return refuse(c, actor, c.req.query("error") ? "cancelled" : "bad_state");
    const serverId = getDiscordServerId(db);
    if (serverId === undefined) return refuse(c, actor, "no_server");

    // Only what Discord reports is used; no other query value is read.
    let identity: { id: string; username: string };
    try {
      identity = await ports.discord.exchangeIdentity({ code, redirectUri });
    } catch {
      return refuse(c, actor, "exchange_failed");
    }
    let member: boolean;
    try {
      member = await ports.discord.isGuildMember(serverId, identity.id);
    } catch {
      return refuse(c, actor, "membership_unavailable");
    }
    if (!member) return refuse(c, actor, "not_member");

    const now = clock.now().toISOString();
    try {
      db.transaction(() => {
        if (listLinks(db, actor.personId).some((l) => l.tool === "discord")) removeLink(db, actor.personId, actor.personId, "discord", now);
        linkDiscord(db, { personId: actor.personId, discordId: identity.id, username: identity.username }, now);
      })();
    } catch (e) {
      if (e instanceof RegistryError) return refuse(c, actor, e.code === "duplicate_external_id" ? "duplicate" : "invalid");
      throw e;
    }
    log.info("discord link added", { personId: actor.personId });
    return c.redirect("/me?msg=link_saved", 303);
  });
}
