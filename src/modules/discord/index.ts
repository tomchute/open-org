import type { AppModule } from "../../web/module.js";
import { mountLinkRoutes } from "./link-routes.js";

const discord: AppModule = {
  id: "discord",
  order: 40,
  register(ctx) {
    mountLinkRoutes(ctx);
  },
};

export default discord;
