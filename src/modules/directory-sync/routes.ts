import type { ModuleContext } from "../../web/module.js";
import { requireRole } from "../../web/middleware/roles.js";
import { respond } from "../../web/respond.js";
import { runSync } from "./service.js";

/** POST /sync/run: an Admin's "Sync now". Same code path as the schedule. */
export function registerRoutes(ctx: ModuleContext): void {
  ctx.app.post("/sync/run", requireRole("admin"), async (c) => {
    const result = await runSync({
      db: ctx.db,
      ports: ctx.ports,
      clock: ctx.clock,
      log: ctx.log,
      firstAdminEmail: ctx.config.firstAdminEmail,
    });
    if (result.ok) return respond(c, { json: { ok: true, counts: result.counts }, redirectTo: "/people", msg: "sync_ok" });
    return respond(c, { status: 502, json: { ok: false, reason: result.reason }, redirectTo: "/people", msg: "sync_failed" });
  });
}
