import type { AppModule } from "../../web/module.js";
import { mountSettingsRoutes } from "./routes.js";

const settings: AppModule = {
  id: "settings",
  order: 30,
  register(ctx) {
    mountSettingsRoutes(ctx);
  },
};

export default settings;
