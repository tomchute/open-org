import type { AppModule } from "../../web/module.js";
import { registerApiRoutes } from "./api-routes.js";
import { registerPages } from "./pages.js";

const registry: AppModule = {
  id: "registry",
  order: 20,
  register(ctx) {
    registerApiRoutes(ctx);
    registerPages(ctx);
  },
};

export default registry;
