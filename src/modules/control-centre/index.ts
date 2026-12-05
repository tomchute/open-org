import type { AppModule } from "../../web/module.js";
import { helpPanel, registerHelpRoutes } from "./help.js";
import { registerHome } from "./home.js";
import { linksPanel } from "./links-panel.js";
import { registerLinkRoutes } from "./links-routes.js";

const controlCentre: AppModule = {
  id: "control-centre",
  order: 10,
  register(ctx) {
    registerHome({ app: ctx.app, panels: ctx.panels, db: ctx.db, config: ctx.config, clock: ctx.clock, log: ctx.log });
    registerLinkRoutes({ app: ctx.app, db: ctx.db, clock: ctx.clock });
    registerHelpRoutes(ctx.app);
    ctx.panels.register(linksPanel);
    ctx.panels.register(helpPanel);
  },
};

export default controlCentre;
