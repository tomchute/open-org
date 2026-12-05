import { requireRole } from "../../web/middleware/roles.js";
import type { ModuleContext } from "../../web/module.js";
import { checkDiscord } from "../discord/status.js";
import { runClaudeCheck } from "../settings/claude.js";
import { buildStatus } from "./status.js";

/** `GET /api/status` and `POST /status/check`, both Admin only. */
export function registerRoutes(ctx: ModuleContext): void {
  ctx.app.get("/api/status", requireRole("admin"), (c) =>
    c.json(buildStatus({ db: ctx.db, config: ctx.config, clock: ctx.clock })),
  );

  ctx.app.post("/status/check", requireRole("admin"), async (c) => {
    // Google is not re-checked here: the directory sync is its own check.
    try {
      await checkDiscord({ db: ctx.db, ports: ctx.ports, clock: ctx.clock });
    } catch {
      ctx.log.error("status check failed", { check: "discord" });
    }
    try {
      await runClaudeCheck({ config: ctx.config, db: ctx.db, ports: ctx.ports, clock: ctx.clock, log: ctx.log });
    } catch {
      ctx.log.error("status check failed", { check: "claude" });
    }
    return c.redirect("/", 303);
  });
}
