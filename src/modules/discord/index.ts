import type { AppModule } from "../../web/module.js";
import { mountLinkRoutes } from "./link-routes.js";
import { mountSettingsRoutes } from "./settings-routes.js";

const discord: AppModule = {
  id: "discord",
  order: 40,
  register(ctx) {
    mountLinkRoutes(ctx);
    mountSettingsRoutes(ctx);
  },
};

export default discord;
