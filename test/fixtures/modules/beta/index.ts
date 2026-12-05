import { jsx } from "hono/jsx";
import type { AppModule } from "../../../../src/web/module.js";

const beta: AppModule = {
  id: "beta",
  order: 10,
  register(ctx) {
    ctx.publicPath("GET", "/beta-public");
    ctx.app.get("/beta-public", (c) => c.text("beta public"));
    ctx.panels.register({
      id: "beta-panel",
      title: "Beta",
      roles: ["admin", "board"],
      order: 10,
      render: () => jsx("p", null, "Beta panel"),
    });
  },
};

export default beta;
