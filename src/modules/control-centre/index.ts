import type { AppModule } from "../../web/module.js";
import { registerHome } from "./home.js";

const controlCentre: AppModule = {
  id: "control-centre",
  order: 10,
  register(ctx) {
    registerHome({ app: ctx.app, panels: ctx.panels, db: ctx.db, config: ctx.config, clock: ctx.clock, log: ctx.log });
  },
};

export default controlCentre;
