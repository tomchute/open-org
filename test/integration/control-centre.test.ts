import { jsx } from "hono/jsx";
import { describe, expect, it } from "vitest";
import { createLink, LINK_KINDS, MAX_LINKS } from "../../src/modules/control-centre/links.js";
import { findByEmail, insertPerson } from "../../src/modules/registry/people.js";
import { buildTestApp } from "../helpers/app.js";
import { signIn } from "../helpers/sign-in.js";

/** The Control Centre as a person sees it, with every module loaded and the real authenticator. */

async function world() {
  const t = await buildTestApp({ realAuth: true });
  const user = (id: string, email: string, name: string) => ({ id, primaryEmail: email, fullName: name, suspended: false, archived: false });
  t.fakes.googleDirectory.setUsers([
    user("d1", "first.admin@example.org", "First Admin"),
    user("d2", "board.person@example.org", "Board Person"),
    user("d3", "team.person@example.org", "Team Person"),
  ]);
  const admin = await signIn(t, { email: "first.admin@example.org" });
  await admin.post("/sync/run", {});
  const boardId = findByEmail(t.db, "board.person@example.org")!.id;
  const teamId = findByEmail(t.db, "team.person@example.org")!.id;
  await admin.post(`/people/${boardId}/role`, { role: "board" });
  const board = await signIn(t, { email: "board.person@example.org" });
  const team = await signIn(t, { email: "team.person@example.org" });
  return { t, admin, board, team, boardId, teamId };
}

const panelIds = (html: string): string[] => [...html.matchAll(/<section id="panel-([^"]+)"/g)].map((m) => m[1]!);
const navLinks = (html: string): string[] => {
  const nav = /<nav[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
  return [...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!);
};

describe("Control Centre", () => {
  it("AC-8.1 each role sees exactly its panels on /", async () => {
    const { t, admin, board, team } = await world();
    t.db.prepare("INSERT OR REPLACE INTO status_checks (kind, state, reason, checked_at) VALUES ('claude', 'connected', 'Connected', ?)").run(t.clock.now().toISOString());

    const adminPage = await admin.get("/");
    expect(adminPage.status).toBe(200);
    const adminHtml = await adminPage.text();
    expect(panelIds(adminHtml)).toEqual(["status", "links", "help"]);
    expect(adminHtml).toContain("Status");
    expect(navLinks(adminHtml)).toContain("/settings");
    expect(adminHtml).toContain(">Settings<");

    for (const client of [board, team]) {
      const res = await client.get("/");
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(panelIds(html)).toEqual(["links", "help"]);
      expect(html).not.toContain("Check now");
      expect(html).not.toContain("have linked Discord");
      expect(html).not.toContain("Last directory sync");
      expect(html).not.toContain("Connected");
      expect(html).not.toContain("Settings");
      expect(navLinks(html)).not.toContain("/settings");
      expect(navLinks(html)).not.toContain("/people");
    }
  });

  it("AC-8.1 signing in lands on the Control Centre", async () => {
    const { t, team } = await world();
    expect(team.callbackResponse.status).toBe(302);
    expect(team.callbackResponse.headers.get("location")).toBe("/");
    expect((await team.get("/")).status).toBe(200);
    expect(t.app.panels.list().map((p) => p.id)).toEqual(expect.arrayContaining(["status", "links", "help"]));
  });

  it("AC-8.7 Board and Team members get no status text, no settings link and a 403 on the direct routes", async () => {
    const { board, team } = await world();
    for (const client of [board, team]) {
      for (const path of ["/api/status", "/settings", "/settings/general", "/settings/claude", "/settings/discord", "/api/settings", "/panels/status"]) {
        expect((await client.get(path)).status, path).toBe(403);
      }
      expect((await client.post("/status/check", {})).status).toBe(403);
      expect((await client.post("/settings/claude/test", {})).status).toBe(403);
    }
  });

  it("AC-6.2 the Board-only panel appears and disappears without signing in again", async () => {
    const { t, admin, team, teamId } = await world();
    t.app.panels.register({ id: "board-only", title: "Board only", roles: ["board", "admin"], order: 40, render: () => jsx("p", null, "Papers for the board") });
    const before = await (await team.get("/")).text();
    expect(panelIds(before)).not.toContain("board-only");
    expect((await team.get("/panels/board-only")).status).toBe(403);

    expect((await admin.post(`/people/${teamId}/role`, { role: "board" })).status).toBeLessThan(400);
    const during = await team.get("/"); // same session cookie
    expect(during.status).toBe(200);
    const duringHtml = await during.text();
    expect(panelIds(duringHtml)).toContain("board-only");
    expect(duringHtml).toContain("Papers for the board");
    expect((await team.get("/panels/board-only")).status).toBe(200);

    expect((await admin.post(`/people/${teamId}/role`, { role: "team" })).status).toBeLessThan(400);
    const after = await (await team.get("/")).text();
    expect(panelIds(after)).not.toContain("board-only");
    expect(after).not.toContain("Papers for the board");
    expect((await team.get("/panels/board-only")).status).toBe(403);
  });

  it("AC-8.8 a failing panel does not break the page", async () => {
    const { t, admin, team } = await world();
    t.db.exec("ALTER TABLE job_runs RENAME TO job_runs_broken");
    const res = await admin.get("/");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(panelIds(html)).toEqual(["status", "links", "help"]);
    expect(html).toContain("This panel could not be loaded.");
    expect(html).toContain("Help");
    expect(html).not.toContain("no such table");
    expect(t.logLines.join("\n")).toContain("panel render failed");
    expect(t.logLines.join("\n")).not.toContain("no such table");
    // other roles never see the broken panel and are unaffected
    const teamHtml = await (await team.get("/")).text();
    expect(teamHtml).not.toContain("This panel could not be loaded.");
    t.db.exec("ALTER TABLE job_runs_broken RENAME TO job_runs");
    expect(await (await admin.get("/")).text()).not.toContain("This panel could not be loaded.");
  });

  it("AC-8.8 / B-3 a panel that throws inside a nested component, in the real app, leaves the home page 200 with the other panels", async () => {
    const { t, admin, team } = await world();
    function Child(): never {
      throw new Error("no such table: nested_detail");
    }
    t.app.panels.register({ id: "nested-failure", title: "Nested", roles: ["admin", "board", "team"], order: 5, render: () => jsx("div", null, jsx(Child, {})) });
    for (const client of [admin, team]) {
      const res = await client.get("/");
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain("This panel could not be loaded.");
      expect(html).not.toContain("nested_detail");
      expect(panelIds(html)).toContain("links");
      expect(panelIds(html)).toContain("help");
    }
    expect(t.logLines.join("\n")).toContain("nested-failure");
    expect(t.logLines.join("\n")).not.toContain("nested_detail");
  });

  it("AC-9.5 the fake call logs equal the sign-in and directory calls exactly", async () => {
    const { t, admin, team } = await world();
    const snapshot = (): string =>
      JSON.stringify({
        googleSignIn: t.fakes.googleSignIn.calls.map((c) => c.method),
        googleDirectory: t.fakes.googleDirectory.calls.map((c) => c.method),
        discord: t.fakes.discord.calls.map((c) => c.method),
        claude: t.fakes.claude.calls.map((c) => c.method),
      });
    const before = snapshot();
    // The only external calls so far: three sign-ins and one directory page (the first sync).
    expect(JSON.parse(before)).toEqual({
      googleSignIn: ["authorizeUrl", "exchangeCode", "authorizeUrl", "exchangeCode", "authorizeUrl", "exchangeCode"],
      googleDirectory: ["listUsersPage"],
      discord: [],
      claude: [],
    });

    const add = await admin.post("/links", { label: "Board folder", url: "https://drive.example.org/folder/1", kind: "drive" });
    expect(add.status).toBeLessThan(400);
    const add2 = await admin.post("/links", { label: "Calendar", url: "https://calendar.example.org/c/1", kind: "calendar" });
    expect(add2.status).toBeLessThan(400);
    const id = (t.db.prepare("SELECT id FROM control_links ORDER BY id LIMIT 1").get() as { id: number }).id;
    expect((await admin.post(`/links/${id}`, { label: "Board folder (renamed)", url: "https://drive.example.org/folder/1", kind: "drive" })).status).toBeLessThan(400);
    expect((await admin.get("/links")).status).toBe(200);
    expect((await admin.get("/")).status).toBe(200);
    const teamPage = await (await team.get("/")).text();
    expect(teamPage).toContain("Board folder (renamed)");
    expect(teamPage).toContain("Calendar");
    expect((await admin.post(`/links/${id}/delete`, {})).status).toBeLessThan(400);
    expect((await team.get("/")).status).toBe(200);

    expect(snapshot()).toBe(before);
    expect(t.fakes.discord.directMessages).toEqual([]);
  });

  it("the home page renders for 500 people and 200 links in under 2 seconds", async () => {
    const { t, admin, board, team } = await world();
    const now = t.clock.now().toISOString();
    t.db.transaction(() => {
      for (let i = 0; i < 500; i++) {
        const p = insertPerson(t.db, { email: `bulk${i}@example.org`, displayName: `Bulk ${i}`, role: "team" }, now);
        if (i % 3 === 0) {
          t.db
            .prepare("INSERT INTO linked_accounts (person_id, tool, username, external_id, verified, source, created_at, updated_at) VALUES (?, 'discord', ?, ?, 1, 'self', ?, ?)")
            .run(p.id, `bulk${i}`, `${5000 + i}`, now, now);
        }
      }
      for (let i = 0; i < MAX_LINKS; i++) {
        createLink(t.db, 1, { label: `Link ${i}`, url: `https://docs.example.org/doc/${i}`, kind: LINK_KINDS[i % LINK_KINDS.length]! }, new Date(now));
      }
    })();
    for (const [name, client] of [["admin", admin], ["board", board], ["team", team]] as const) {
      const started = performance.now();
      const res = await client.get("/");
      const html = await res.text();
      const ms = performance.now() - started;
      expect(res.status, name).toBe(200);
      expect(html, name).toContain("Link 199");
      expect(ms, `${name} took ${ms.toFixed(0)} ms`).toBeLessThan(2000);
    }
    expect(await (await admin.get("/")).text()).toContain("of 503 people have linked Discord");
  });
});
