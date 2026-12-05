import { jsx } from "hono/jsx";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import type { AppModule } from "../../web/module.js";
import type { Role } from "../../web/types.js";
import controlCentre from "./index.js";

function panelModule(
  id: string,
  roles: Role[],
  render: () => ReturnType<typeof jsx> | Promise<ReturnType<typeof jsx>>,
  order = 50,
): AppModule {
  return {
    id: `mod-${id}`,
    order: 20,
    register(ctx) {
      ctx.panels.register({ id, title: `Title ${id}`, roles, order, render });
    },
  };
}

const adminOnly = panelModule("adminonly", ["admin"], () => jsx("p", null, "ADMIN-ONLY-TEXT"), 30);
const everyone = panelModule("everyone", ["admin", "board", "team"], () => jsx("p", null, "EVERYONE-TEXT"), 40);

describe("control centre home", () => {
  it("AC-8.1 every role lands on / with 200 and sees only the panels its role may see", async () => {
    const t = await buildTestApp({ modules: [controlCentre, adminOnly, everyone] });
    for (const role of ["admin", "board", "team"] as const) {
      const res = await t.as(role).get("/");
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('id="panel-everyone"');
      expect(html).toContain("EVERYONE-TEXT");
      if (role === "admin") expect(html).toContain('id="panel-adminonly"');
      else {
        expect(html).not.toContain('id="panel-adminonly"');
        expect(html).not.toContain("ADMIN-ONLY-TEXT");
      }
    }
    const panelIds = (await (await t.as("admin").get("/")).text()).match(/id="panel-[a-z]+"/g);
    expect(panelIds).toEqual(['id="panel-links"', 'id="panel-adminonly"', 'id="panel-everyone"', 'id="panel-help"']);
  });

  it("AC-8.2 a dummy panel registered for Board and Admin appears for Board and Admin, is absent for Team, and GET /panels/<id> as Team returns 403", async () => {
    const dummy = panelModule("boardpanel", ["admin", "board"], () => jsx("p", null, "BOARD-PANEL-TEXT"));
    const t = await buildTestApp({ modules: [controlCentre, dummy] });
    for (const role of ["admin", "board"] as const) {
      expect(await (await t.as(role).get("/")).text()).toContain("BOARD-PANEL-TEXT");
      const direct = await t.as(role).get("/panels/boardpanel");
      expect(direct.status).toBe(200);
      expect(await direct.text()).toContain("BOARD-PANEL-TEXT");
    }
    expect(await (await t.as("team").get("/")).text()).not.toContain("BOARD-PANEL-TEXT");
    const denied = await t.as("team").get("/panels/boardpanel");
    expect(denied.status).toBe(403);
    expect(await denied.text()).not.toContain("BOARD-PANEL-TEXT");
    expect((await t.as("team").get("/panels/nonexistent")).status).toBe(404);
    expect((await t.anonymous.get("/panels/boardpanel")).status).toBe(302);
  });

  it("AC-8.8 a panel whose render throws shows a placeholder and the page is 200 with the other panels present", async () => {
    const broken = panelModule("broken", ["admin", "board", "team"], () => {
      throw new Error("secret detail xyz");
    }, 35);
    const t = await buildTestApp({ modules: [controlCentre, broken, everyone] });
    const res = await t.as("team").get("/");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("This panel could not be loaded.");
    expect(html).toContain("EVERYONE-TEXT");
    expect(html).not.toContain("secret detail xyz");
    const logged = t.logLines.join("\n");
    expect(logged).toContain("broken");
    expect(logged).not.toContain("secret detail xyz");
  });

  it("AC-8.8 / B-3 a panel whose NESTED component throws while the page is rendered shows the placeholder, the page is 200 and the others are present", async () => {
    function Exploding(): never {
      throw new Error("nested secret detail xyz");
    }
    async function ExplodingLater(): Promise<never> {
      await Promise.resolve();
      throw new Error("async nested secret detail xyz");
    }
    const nested = panelModule("nested", ["admin", "board", "team"], () => jsx("div", null, jsx("p", null, "before"), jsx(Exploding, {})), 35);
    const nestedAsync = panelModule("nestedasync", ["admin", "board", "team"], () => jsx("div", null, jsx(ExplodingLater, {})), 36);
    const t = await buildTestApp({ modules: [controlCentre, nested, nestedAsync, everyone] });
    for (const path of ["/", "/panels/nested", "/panels/nestedasync"]) {
      const res = await t.as("team").get(path);
      expect(res.status, path).toBe(200);
      const html = await res.text();
      expect(html, path).toContain("This panel could not be loaded.");
      expect(html, path).not.toContain("secret detail xyz");
      expect(html, path).not.toContain("before"); // a half-rendered panel is not shown
    }
    const home = await (await t.as("team").get("/")).text();
    expect(home).toContain("EVERYONE-TEXT");
    expect(home.match(/This panel could not be loaded\./g)).toHaveLength(2);
    const logged = t.logLines.join("\n");
    expect(logged).toContain("nested");
    expect(logged).not.toContain("secret detail xyz");
  });

  it("AC-8.7 a Team member's home page contains no Settings navigation entry and no admin panel text", async () => {
    const t = await buildTestApp({ modules: [controlCentre, adminOnly, everyone] });
    const html = await (await t.as("team").get("/")).text();
    expect(html).not.toContain("Settings");
    expect(html).not.toContain('href="/settings"');
    expect(html).not.toContain("ADMIN-ONLY-TEXT");
    const adminHtml = await (await t.as("admin").get("/")).text();
    expect(adminHtml).toContain('href="/settings"');
  });

  it("loading / makes no call to any fake port", async () => {
    const t = await buildTestApp({ modules: [controlCentre, adminOnly, everyone] });
    for (const role of ["admin", "board", "team"] as const) await t.as(role).get("/");
    const { googleSignIn, googleDirectory, discord, claude } = t.fakes;
    for (const fake of [googleSignIn, googleDirectory, discord, claude]) expect(fake.calls).toEqual([]);
  });

  it("the home page renders with 200 links and 10 panels in under 2 seconds", async () => {
    const mods: AppModule[] = [controlCentre];
    for (let i = 0; i < 8; i += 1) mods.push(panelModule(`p${i}`, ["admin", "board", "team"], () => jsx("p", null, `body ${i}`), 30 + i));
    const t = await buildTestApp({ modules: mods });
    const insert = t.db.prepare(
      "insert into control_links (kind, label, url, source, created_at, updated_at) values ('other', ?, ?, 'admin', ?, ?)",
    );
    for (let i = 0; i < 200; i += 1) insert.run(`Link ${i}`, `https://example.org/${i}`, "2026-12-05T00:00:00Z", "2026-12-05T00:00:00Z");
    const start = performance.now();
    const res = await t.as("team").get("/");
    expect(res.status).toBe(200);
    expect((await res.text()).match(/class="panel"/g)).toHaveLength(10);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
