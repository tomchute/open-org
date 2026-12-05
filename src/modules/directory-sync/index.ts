import type { AppModule, ModuleContext } from "../../web/module.js";
import { registerRoutes } from "./routes.js";
import { runSync } from "./service.js";

/** A fresh module instance holds its own timer, so several apps in one process do not share it. */
export function createDirectorySyncModule(): AppModule {
  let timer: { stop(): void } | undefined;

  const trigger = (ctx: ModuleContext) => {
    runSync({ db: ctx.db, ports: ctx.ports, clock: ctx.clock, log: ctx.log, firstAdminEmail: ctx.config.firstAdminEmail }).catch((err: unknown) => {
      // runSync reports failures as results; this only catches a bug, and never throws into the timer.
      ctx.log.error("Directory sync crashed", { error: err });
    });
  };

  return {
    id: "directory-sync",
    order: 30,
    register(ctx) {
      registerRoutes(ctx);
    },
    start(ctx) {
      trigger(ctx); // start-up run, not awaited
      timer = ctx.clock.setInterval(() => trigger(ctx), ctx.config.syncIntervalMinutes * 60_000);
    },
    stop() {
      timer?.stop();
      timer = undefined;
    },
  };
}

const directorySync = createDirectorySyncModule();
export default directorySync;
