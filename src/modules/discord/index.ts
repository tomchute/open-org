import type { AppModule, ModuleContext } from "../../web/module.js";
import { mountLinkRoutes } from "./link-routes.js";
import { mountSettingsRoutes } from "./settings-routes.js";
import { recordGatewayFailure } from "./status.js";

/** A fresh instance per app, so several apps in one process do not share a start-up promise. */
export function createDiscordModule(): AppModule {
  let connecting: Promise<void> | undefined;
  let ports: ModuleContext["ports"] | undefined;

  return {
    id: "discord",
    order: 40,
    register(ctx) {
      mountLinkRoutes(ctx);
      mountSettingsRoutes(ctx);
    },
    start(ctx) {
      ports = ctx.ports;
      // Connect the bot to Discord's gateway once, at start-up (A-4). Not awaited: an unreachable Discord must not
      // hold up the web server. A failure is recorded in the Discord status row and never stops Open Org.
      connecting = (async () => {
        try {
          const result = await ctx.ports.discord.start();
          if (!result.ok) {
            ctx.log.warn("discord bot could not connect", { reason: result.reason });
            recordGatewayFailure({ db: ctx.db, clock: ctx.clock }, result.reason);
          }
        } catch {
          // The port promises not to throw; if it does, say so without its text.
          ctx.log.warn("discord bot could not connect", { reason: "unknown" });
          try {
            recordGatewayFailure({ db: ctx.db, clock: ctx.clock }, "unknown");
          } catch {
            // the database may already be closing
          }
        }
      })();
    },
    async stop() {
      await connecting;
      await ports?.discord.stop();
      connecting = undefined;
    },
  };
}

const discord = createDiscordModule();
export default discord;
