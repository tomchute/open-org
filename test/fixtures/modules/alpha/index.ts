import { jsx } from "hono/jsx";
import type { AppModule } from "../../../../src/web/module.js";

const alpha: AppModule = {
  id: "alpha",
  order: 50,
  register(ctx) {
    ctx.app.get("/alpha", (c) => c.text("alpha page"));
    ctx.panels.register({
      id: "alpha-panel",
      title: "Alpha",
      roles: ["admin", "board", "team"],
      order: 20,
      render: () => jsx("p", null, "Alpha panel"),
    });
  },
};

export default alpha;
