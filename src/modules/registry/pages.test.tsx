import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import registry from "./index.js";
import { adminUpsertLink, linkDiscord } from "./linked-accounts.js";
import { insertPerson, setActive } from "./people.js";

const T0 = "2026-01-01T00:00:00.000Z";

async function setup() {
  const t = await buildTestApp({ modules: [registry] });
  insertPerson(t.db, { email: "person1@example.org", displayName: "Ada", role: "admin" }, T0);
  insertPerson(t.db, { email: "person2@example.org", displayName: "Bo", role: "board" }, T0);
  insertPerson(t.db, { email: "person3@example.org", displayName: "Tam", role: "team" }, T0);
  return t;
}

describe("registry pages", () => {
  it("AC-7.7 /me shows the person's own record and /people and /people/:id are 403 for Board and Team members", async () => {
    const t = await setup();
    for (const role of ["board", "team"] as const) {
      const c = t.as(role);
      const me = await c.get("/me");
      expect(me.status).toBe(200);
      const html = await me.text();
      expect(html).toContain(`person${c.actor?.personId}@example.org`);
      expect(html).not.toContain("person1@example.org");
      expect((await c.get("/people")).status).toBe(403);
      expect((await c.get("/people/1")).status).toBe(403);
    }
    expect((await t.anonymous.get("/people")).status).toBe(302);
    expect((await t.as("admin").get("/me")).status).toBe(200);
  });

  it("the people page for an Admin lists every person with role and active state, and posts Sync now to /sync/run", async () => {
    const t = await setup();
    setActive(t.db, 3, false, "left", T0);
    const html = await (await t.as("admin").get("/people")).text();
    for (const name of ["Ada", "Bo", "Tam"]) expect(html).toContain(name);
    expect(html).toContain("Board member");
    expect(html).toContain("Inactive");
    expect(html).toContain('action="/sync/run"');
    expect(html).toContain("Sync now");
    expect(html).toContain('href="/people/2"');
    expect(html).toContain('name="_csrf"');
  });

  it("the Discord card offers Link Discord when unlinked and Remove when linked, and an Admin's person page offers no Discord add form", async () => {
    const t = await setup();
    const team = t.as("team");
    let html = await (await team.get("/me")).text();
    expect(html).toContain('action="/link/discord/start"');
    expect(html).toContain("Link Discord");
    expect(html).not.toContain("/me/links/discord/delete");
    linkDiscord(t.db, { personId: 3, discordId: "1001", username: "tam#1" }, T0);
    adminUpsertLink(t.db, 1, 3, "trello", { username: "tamt", externalId: "7" }, T0);
    html = await (await team.get("/me")).text();
    expect(html).toContain("Linked as tam#1 (1001)");
    expect(html).toContain('action="/me/links/discord/delete"');
    expect(html).not.toContain('action="/link/discord/start"');
    expect(html).toContain("An Admin manages this link.");
    expect(html).not.toContain('action="/me/links/trello');
    const person = await (await t.as("admin").get("/people/3")).text();
    expect(person).toContain('action="/people/3/links/discord/delete"');
    expect(person).toContain('action="/people/3/links/wordpress"');
    expect(person).toContain('action="/people/3/links/trello"');
    expect(person).not.toContain('action="/people/3/links/discord"');
    expect(person).toContain('action="/people/3/role"');
  });

  it("a label or display name containing <script> is rendered escaped", async () => {
    const t = await setup();
    insertPerson(t.db, { email: "x@example.org", displayName: "<script>alert(1)</script>", role: "team" }, T0);
    adminUpsertLink(t.db, 1, 4, "wordpress", { username: "<img src=x onerror=1>", externalId: "9" }, T0);
    const admin = t.as("admin");
    for (const path of ["/people", "/people/4"]) {
      const html = await (await admin.get(path)).text();
      expect(html).not.toContain("<script>alert(1)");
      expect(html).not.toContain("<img src=x");
      expect(html).toContain("&lt;script&gt;");
    }
  });

  it("an unknown ?msg= code shows nothing", async () => {
    const t = await setup();
    const html = await (await t.as("admin").get("/people?msg=<b>hacked</b>")).text();
    expect(html).not.toContain("hacked");
    expect(html).not.toContain('class="notice"');
    const known = await (await t.as("admin").get("/people?msg=last_admin")).text();
    expect(known).toContain("There must always be at least one active Admin.");
  });

  it("AC-7.11 the person page shows the history to an Admin only", async () => {
    const t = await setup();
    const admin = t.as("admin");
    await admin.post("/people/3/role", { role: "board" });
    const html = await (await admin.get("/people/3")).text();
    expect(html).toContain("role.changed");
    expect(html).toContain("by Ada");
    expect(html).toContain("to: board");
    expect((await t.as("team").get("/people/3")).status).toBe(403);
    expect(await (await t.as("team").get("/me")).text()).not.toContain("role.changed");
    expect((await admin.get("/people/999")).status).toBe(404);
  });
});
