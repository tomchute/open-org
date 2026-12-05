import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import { recent } from "./history.js";
import registry from "./index.js";
import { adminUpsertLink, linkDiscord, listLinks } from "./linked-accounts.js";
import { getPerson, insertPerson, setActive } from "./people.js";

const T0 = "2026-01-01T00:00:00.000Z";
const JSON_ACCEPT = { accept: "application/json" };

/** Ids 1, 2, 3 match the default ids of t.as("admin" | "board" | "team"). */
async function setup() {
  const t = await buildTestApp({ modules: [registry] });
  const admin = insertPerson(t.db, { email: "person1@example.org", displayName: "Ada", role: "admin", googleId: "g1" }, T0);
  const board = insertPerson(t.db, { email: "person2@example.org", displayName: "Bo", role: "board", googleId: "g2" }, T0);
  const team = insertPerson(t.db, { email: "person3@example.org", displayName: "Tam", role: "team", googleId: "g3" }, T0);
  return { t, admin, board, team };
}

describe("registry api", () => {
  it("AC-7.7 a Team member and a Board member get 403 on /api/people, /api/people/:id and lookup, and /api/me contains only their own email, ID and links", async () => {
    const { t, admin, team } = await setup();
    linkDiscord(t.db, { personId: admin.id, discordId: "1001", username: "ada" }, T0);
    linkDiscord(t.db, { personId: team.id, discordId: "3003", username: "tam" }, T0);
    for (const role of ["team", "board"] as const) {
      const c = t.as(role);
      for (const path of ["/api/people", "/api/people/1", "/api/registry/lookup?tool=discord&id=1001"]) {
        expect((await c.get(path)).status).toBe(403);
      }
    }
    const me = await t.as("team").get("/api/me");
    expect(me.status).toBe(200);
    const text = await me.text();
    const body = JSON.parse(text);
    expect(body).toMatchObject({ id: 3, email: "person3@example.org", googleId: "g3", links: [{ tool: "discord", externalId: "3003" }] });
    for (const other of ["person1@example.org", "person2@example.org", "g1", "g2", "1001", "ada"]) expect(text).not.toContain(other);
  });

  it("AC-7.7 as Admin the same calls return the whole registry", async () => {
    const { t } = await setup();
    const a = t.as("admin");
    const list = await (await a.get("/api/people")).json();
    expect(list.people.map((p: { id: number }) => p.id)).toEqual([1, 2, 3]);
    expect((await a.get("/api/people/2")).status).toBe(200);
    expect((await a.get("/api/me")).status).toBe(200);
  });

  it("signed out is 401", async () => {
    const { t } = await setup();
    for (const path of ["/api/me", "/api/people", "/api/people/1", "/api/registry/lookup?tool=discord&id=1"]) {
      expect((await t.anonymous.get(path)).status).toBe(401);
    }
    expect((await t.anonymous.post("/people/1/role", { role: "team" })).status).toBe(401);
  });

  it("AC-7.4 GET /api/registry/lookup?tool=discord&id=1001 returns one person, 404 for an unknown ID, active false for a leaver", async () => {
    const { t, team } = await setup();
    linkDiscord(t.db, { personId: team.id, discordId: "1001", username: "tam" }, T0);
    const a = t.as("admin");
    const hit = await a.get("/api/registry/lookup?tool=discord&id=1001");
    expect(hit.status).toBe(200);
    expect(await hit.json()).toMatchObject({ id: 3, active: true });
    expect((await a.get("/api/registry/lookup?tool=discord&id=4004")).status).toBe(404);
    expect((await a.get("/api/registry/lookup?tool=discord")).status).toBe(400);
    setActive(t.db, team.id, false, "left", T0);
    expect(await (await a.get("/api/registry/lookup?tool=discord&id=1001")).json()).toMatchObject({ id: 3, active: false });
  });

  it("AC-6.2 an Admin changes a role to board then team and each is visible on GET /api/people", async () => {
    const { t } = await setup();
    const a = t.as("admin");
    const roleOf = async () => (await (await a.get("/api/people")).json()).people.find((p: { id: number }) => p.id === 3).role;
    expect((await a.post("/people/3/role", { role: "board" }, { headers: JSON_ACCEPT })).status).toBe(200);
    expect(await roleOf()).toBe("board");
    const res = await a.post("/people/3/role", { role: "team" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/people/3?msg=role_changed");
    expect(await roleOf()).toBe("team");
    expect((await a.post("/people/3/role", { role: "owner" }, { headers: JSON_ACCEPT })).status).toBe(400);
  });

  it("AC-6.3 demoting the only Admin returns 409 with a reason; promoting a second Admin first makes it succeed", async () => {
    const { t } = await setup();
    const a = t.as("admin");
    const res = await a.post("/people/1/role", { role: "team" }, { headers: JSON_ACCEPT });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "last_admin", message: expect.stringContaining("at least one active Admin") });
    expect(getPerson(t.db, 1)?.role).toBe("admin");
    const form = await a.post("/people/1/role", { role: "team" });
    expect(form.headers.get("location")).toBe("/people/1?msg=last_admin");
    expect((await a.post("/people/2/role", { role: "admin" }, { headers: JSON_ACCEPT })).status).toBe(200);
    expect((await a.post("/people/1/role", { role: "team" }, { headers: JSON_ACCEPT })).status).toBe(200);
  });

  it("AC-7.3 an Admin POST creating a Discord link returns 409 naming that the person must link it themselves", async () => {
    const { t } = await setup();
    const res = await t.as("admin").post("/people/3/links/discord", { username: "x", externalId: "1001" }, { headers: JSON_ACCEPT });
    expect(res.status).toBe(409);
    expect((await res.json()).message).toContain("person must link their own Discord");
    expect(listLinks(t.db, 3)).toEqual([]);
  });

  it("an Admin adds, changes and removes a WordPress link over HTTP", async () => {
    const { t } = await setup();
    const a = t.as("admin");
    expect((await a.post("/people/3/links/wordpress", { username: "tam", externalId: "9" }, { headers: JSON_ACCEPT })).status).toBe(200);
    expect(listLinks(t.db, 3)[0]).toMatchObject({ tool: "wordpress", externalId: "9", verified: false });
    expect((await a.post("/people/3/links/wordpress", { username: "tam", externalId: "10" }, { format: "json" })).status).toBe(303);
    expect(listLinks(t.db, 3)[0]?.externalId).toBe("10");
    expect((await a.post("/people/3/links/wordpress/delete", {}, { headers: JSON_ACCEPT })).status).toBe(200);
    expect(listLinks(t.db, 3)).toEqual([]);
    expect((await a.post("/people/3/links/wordpress/delete", {}, { headers: JSON_ACCEPT })).status).toBe(404);
    expect((await a.post("/people/3/links/nope", { username: "x", externalId: "1" }, { headers: JSON_ACCEPT })).status).toBe(400);
  });

  it("AC-7.8 a Team member POSTing to the role and link routes for themselves gets 403 and nothing changes", async () => {
    const { t, team } = await setup();
    adminUpsertLink(t.db, 1, team.id, "trello", { username: "tam", externalId: "5" }, T0);
    const c = t.as("team");
    expect((await c.post("/people/3/role", { role: "admin" })).status).toBe(403);
    expect((await c.post("/people/3/links/wordpress", { username: "x", externalId: "7" })).status).toBe(403);
    expect((await c.post("/people/3/links/trello", { username: "x", externalId: "8" })).status).toBe(403);
    expect((await c.post("/people/3/links/trello/delete", {})).status).toBe(403);
    expect((await t.as("board").post("/people/2/role", { role: "admin" })).status).toBe(403);
    expect(getPerson(t.db, 3)?.role).toBe("team");
    expect(listLinks(t.db, 3)).toEqual([expect.objectContaining({ tool: "trello", externalId: "5" })]);
  });

  it("AC-7.1 a request body containing googleId does not change the stored directory ID", async () => {
    const { t } = await setup();
    const a = t.as("admin");
    await a.post("/people/3/role", { role: "board", googleId: "evil", googleSub: "evil", email: "x@example.org" }, { headers: JSON_ACCEPT });
    await a.post("/people/3/links/trello", { username: "t", externalId: "1", googleId: "evil" }, { headers: JSON_ACCEPT });
    expect(getPerson(t.db, 3)).toMatchObject({ googleId: "g3", googleSub: null, email: "person3@example.org" });
    expect((await a.post("/api/people/3", { googleId: "evil" })).status).toBeGreaterThanOrEqual(400);
    expect(getPerson(t.db, 3)?.googleId).toBe("g3");
  });

  it("AC-3.8 the people API shows active false for a deactivated person", async () => {
    const { t, team } = await setup();
    setActive(t.db, team.id, false, "left", T0);
    const list = await (await t.as("admin").get("/api/people")).json();
    expect(list.people.find((p: { id: number }) => p.id === 3)).toMatchObject({ active: false });
  });

  it("AC-4.5 a person removes their own Discord link, an Admin removes anyone's, and a person cannot remove someone else's", async () => {
    const { t, board, team } = await setup();
    linkDiscord(t.db, { personId: team.id, discordId: "3003", username: "tam" }, T0);
    linkDiscord(t.db, { personId: board.id, discordId: "2002", username: "bo" }, T0);
    // a person's self route only ever touches their own link, whatever the request says
    const own = await t.as("team").post("/me/links/discord/delete", { personId: "2" }, { headers: JSON_ACCEPT });
    expect(own.status).toBe(200);
    expect(listLinks(t.db, 3)).toEqual([]);
    expect(listLinks(t.db, 2)).toHaveLength(1);
    expect((await t.as("team").post("/people/2/links/discord/delete", {})).status).toBe(403);
    expect((await t.as("team").post("/me/links/discord/delete", {}, { headers: JSON_ACCEPT })).status).toBe(404);
    expect((await t.as("admin").post("/people/2/links/discord/delete", {}, { headers: JSON_ACCEPT })).status).toBe(200);
    expect(listLinks(t.db, 2)).toEqual([]);
    const lookup = await t.as("admin").get("/api/registry/lookup?tool=discord&id=2002");
    expect(lookup.status).toBe(404);
  });

  it("AC-7.11 the person detail response includes at most 20 history entries, newest first, only to an Admin", async () => {
    const { t } = await setup();
    const a = t.as("admin");
    for (let i = 0; i < 12; i++) {
      await a.post("/people/3/role", { role: i % 2 === 0 ? "board" : "team" }, { headers: JSON_ACCEPT });
      await a.post("/people/3/links/trello", { username: `t${i}`, externalId: String(i) }, { headers: JSON_ACCEPT });
    }
    const detail = await (await a.get("/api/people/3")).json();
    expect(detail.history).toHaveLength(20);
    const ids = detail.history.map((h: { id: number }) => h.id);
    expect(ids).toEqual([...ids].sort((x: number, y: number) => y - x));
    expect(detail.history[0]).toMatchObject({ kind: "link.changed", actorId: 1 });
    expect(recent(t.db, 3, 100).length).toBeGreaterThan(20);
    const own = await (await t.as("team").get("/api/me")).json();
    expect(own.history).toBeUndefined();
    expect((await t.as("team").get("/api/people/3")).status).toBe(403);
  });
});
