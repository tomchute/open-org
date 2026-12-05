import type { Hono } from "hono";
import type { Config } from "../../config/index.js";
import type { Db } from "../../db/connection.js";
import type { Logger } from "../../log.js";
import type { Clock } from "../../ports/clock.js";
import type { Panel, PanelContent, PanelRegistry } from "../../web/panels.js";
import type { Actor, AppEnv } from "../../web/types.js";
import { Layout } from "../../web/views/layout.js";

export interface HomeDeps {
  app: Hono<AppEnv>;
  panels: PanelRegistry;
  db: Db;
  config: Config;
  clock: Clock;
  log: Logger;
}

const PLACEHOLDER = "This panel could not be loaded.";

function PanelSection(props: { panel: Panel; content: PanelContent | undefined; failed: boolean }) {
  const { panel, content, failed } = props;
  return (
    <section id={`panel-${panel.id}`} class="panel">
      <h2>{panel.title}</h2>
      {failed ? <p class="panel-error">{PLACEHOLDER}</p> : content}
    </section>
  );
}

/** Registers GET / and GET /panels/:id. Panels come from the registry; this file never names one. */
export function registerHome(deps: HomeDeps): void {
  const { app, panels, db, config, clock, log } = deps;

  async function renderPanel(panel: Panel, actor: Actor) {
    try {
      const content = await panel.render({ actor, db, config, clock });
      return <PanelSection panel={panel} content={content} failed={false} />;
    } catch {
      // Panel id only: the error message could carry data from the panel.
      log.error("panel render failed", { panel: panel.id });
      return <PanelSection panel={panel} content={undefined} failed={true} />;
    }
  }

  app.get("/", async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.text("Please sign in.", 401);
    const sections = [];
    for (const panel of panels.visibleTo(actor.role)) sections.push(await renderPanel(panel, actor));
    return c.html(
      <Layout title="Control Centre" actor={actor}>
        <div class="panels">{sections}</div>
      </Layout>,
    );
  });

  app.get("/panels/:id", async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.text("Please sign in.", 401);
    const panel = panels.get(c.req.param("id"));
    if (!panel) return c.text("Not found.", 404);
    if (!panel.roles.includes(actor.role)) return c.text("You do not have access to this page.", 403);
    const section = await renderPanel(panel, actor);
    return c.html(
      <Layout title={panel.title} actor={actor}>
        {section}
      </Layout>,
    );
  });
}
