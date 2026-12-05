import type { AppModule } from "../../web/module.js";
import { statusPanel } from "./panel.js";
import { registerRoutes } from "./routes.js";

const status: AppModule = {
  id: "status",
  order: 50,
  register(ctx) {
    ctx.panels.register(statusPanel);
    registerRoutes(ctx);
  },
};

export default status;
