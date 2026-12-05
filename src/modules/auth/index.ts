import { getCookie } from "hono/cookie";
import type { AppModule } from "../../web/module.js";
import { ensureFirstAdmin } from "./first-admin.js";
import { registerAuthRoutes } from "./routes.js";
import { loadSession, purgeExpiredSessions, SESSION_COOKIE } from "./sessions.js";

export { decideSignIn } from "./decision.js";
export { ensureFirstAdmin } from "./first-admin.js";
export { createSession, destroySession, loadSession } from "./sessions.js";

const auth: AppModule = {
  id: "auth",
  order: 5,
  register(ctx) {
    ctx.setAuthenticator((c) => loadSession(ctx.db, ctx.config, getCookie(c, SESSION_COOKIE), ctx.clock.now().toISOString())?.actor);
    ctx.publicPath("GET", "/login");
    ctx.publicPath("GET", "/auth/google/start");
    ctx.publicPath("GET", "/auth/google/callback");
    registerAuthRoutes(ctx);
  },
  start(ctx) {
    const now = ctx.clock.now().toISOString();
    purgeExpiredSessions(ctx.db, now);
    ensureFirstAdmin(ctx.db, ctx.config, now, ctx.log);
  },
};

export default auth;
