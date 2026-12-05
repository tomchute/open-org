import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import controlCentre from "./index.js";

const GOOD = { label: "Board folder", url: "https://example.org/board", kind: "drive" };

async function setup() {
  return buildTestApp({ modules: [controlCentre] });
}

function count(t: Awaited<ReturnType<typeof setup>>): number {
  return (t.db.prepare("select count(*) as n from control_links").get() as { n: number }).n;
}

describe("links routes and panel", () => {
  it("AC-9.1 an Admin adds a link with label, https URL and kind and a Team member then sees it grouped by kind and sorted by label", async () => {
    const t = await setup();
    const admin = t.as("admin");
    for (const body of [
      { label: "zeta doc", url: "https://example.org/z", kind: "document" },
      { label: "Beta", url: "https://example.org/b", kind: "drive" },
      { label: "alpha", url: "https://example.org/a", kind: "drive" },
    ]) {
      const res = await admin.post("/links", body);
      expect(res.status).toBe(303);
    }
    const html = await (await t.as("team").get("/")).text();
    expect(html.indexOf("Drive folder")).toBeGreaterThan(-1);
    expect(html.indexOf("Drive folder")).toBeLessThan(html.indexOf("Document"));
    expect(html.indexOf(">alpha<")).toBeLessThan(html.indexOf(">Beta<"));
    expect(html.indexOf(">Beta<")).toBeLessThan(html.indexOf(">zeta doc<"));
    expect(html).toContain('href="https://example.org/a"');
    const adminPage = await (await admin.get("/links")).text();
    expect(adminPage).toContain("Add a link");
  });

  it("AC-9.2 an Admin edits and removes a link and a Team member sees the change on the next load; Board and Team members get 403 on create, edit and remove and nothing changes", async () => {
    const t = await setup();
    await t.as("admin").post("/links", GOOD);
    const id = (t.db.prepare("select id from control_links").get() as { id: number }).id;
    expect(await (await t.as("team").get("/")).text()).toContain("Board folder");

    expect((await t.as("admin").post(`/links/${id}`, { label: "Renamed", url: "https://example.org/r", kind: "calendar" })).status).toBe(303);
    const after = await (await t.as("team").get("/")).text();
    expect(after).toContain("Renamed");
    expect(after).not.toContain("Board folder");

    const before = t.db.prepare("select * from control_links").all();
    for (const role of ["board", "team"] as const) {
      const c = t.as(role);
      expect((await c.get("/links")).status).toBe(403);
      expect((await c.post("/links", GOOD)).status).toBe(403);
      expect((await c.post(`/links/${id}`, { ...GOOD, label: "Hacked" })).status).toBe(403);
      expect((await c.post(`/links/${id}/delete`, {})).status).toBe(403);
    }
    expect(t.db.prepare("select * from control_links").all()).toEqual(before);

    expect((await t.as("admin").post(`/links/${id}/delete`, {})).status).toBe(303);
    expect(count(t)).toBe(0);
    expect((await t.as("admin").post(`/links/${id}/delete`, {})).status).toBe(303);
    expect(await (await t.as("team").get("/")).text()).not.toContain("Renamed");
  });

  it("AC-9.2 a POST without the CSRF token is refused", async () => {
    const t = await setup();
    const res = await t.as("admin").post("/links", GOOD, { raw: true });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(count(t)).toBe(0);
  });

  it("AC-9.3 javascript:, data:, http:, ftp: and malformed URLs and over-long values are refused with a reason and nothing is saved", async () => {
    const t = await setup();
    const admin = t.as("admin");
    for (const url of ["javascript:alert(1)", "data:text/html,x", "http://example.org/", "ftp://example.org/", "nonsense", "https://example.org/" + "a".repeat(2100)]) {
      const res = await admin.post("/links", { ...GOOD, url });
      expect(res.status).toBe(422);
      expect(await res.text()).toContain("web address");
    }
    expect((await admin.post("/links", { ...GOOD, label: "x".repeat(81) })).status).toBe(422);
    expect(count(t)).toBe(0);
    await admin.post("/links", GOOD);
    const id = (t.db.prepare("select id from control_links").get() as { id: number }).id;
    expect((await admin.post(`/links/${id}`, { ...GOOD, url: "javascript:alert(1)" })).status).toBe(422);
    expect((t.db.prepare("select url from control_links").get() as { url: string }).url).toBe("https://example.org/board");
  });

  it("AC-9.3 a label containing <script> is rendered escaped", async () => {
    const t = await setup();
    await t.as("admin").post("/links", { ...GOOD, label: "<script>alert(1)</script>" });
    for (const path of ["/", "/links"]) {
      const html = await (await t.as("admin").get(path)).text();
      expect(html).not.toContain("<script>alert(1)</script>");
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    }
    expect(await (await t.as("team").get("/")).text()).not.toContain("<script>alert");
  });

  it("AC-9.4 every rendered anchor carries target _blank and rel noopener noreferrer", async () => {
    const t = await setup();
    for (const n of [1, 2, 3]) await t.as("admin").post("/links", { ...GOOD, label: `L${n}`, url: `https://example.org/${n}` });
    const html = await (await t.as("team").get("/")).text();
    const anchors = html.match(/<a [^>]*href="https:\/\/[^"]*"[^>]*>/g) ?? [];
    expect(anchors).toHaveLength(3);
    for (const a of anchors) {
      expect(a).toContain('target="_blank"');
      expect(a).toContain('rel="noopener noreferrer"');
    }
  });

  it("AC-9.5 adding, editing and viewing links as Admin and Team member leaves every fake (Google sign-in, directory, Discord, Claude) with an empty call log", async () => {
    const t = await setup();
    await t.as("admin").post("/links", GOOD);
    const id = (t.db.prepare("select id from control_links").get() as { id: number }).id;
    await t.as("admin").post(`/links/${id}`, { ...GOOD, label: "Edited" });
    await t.as("admin").get("/");
    await t.as("admin").get("/links");
    await t.as("team").get("/");
    await t.as("admin").post(`/links/${id}/delete`, {});
    const { googleSignIn, googleDirectory, discord, claude } = t.fakes;
    for (const fake of [googleSignIn, googleDirectory, discord, claude]) expect(fake.calls).toEqual([]);
  });

  it("AC-9.8 zero links shows the Admin prompt and the others' message", async () => {
    const t = await setup();
    const admin = await (await t.as("admin").get("/")).text();
    expect(admin).toContain("Add the first link");
    expect(admin).toContain('href="/links"');
    for (const role of ["board", "team"] as const) {
      const html = await (await t.as(role).get("/")).text();
      expect(html).toContain("Your Admin has not added any links yet");
      expect(html).not.toContain("Add the first link");
    }
  });

  it("AC-9.9 the 201st link is refused with a reason", async () => {
    const t = await setup();
    const insert = t.db.prepare(
      "insert into control_links (kind, label, url, source, created_at, updated_at) values ('other', ?, ?, 'admin', 'x', 'x')",
    );
    for (let i = 0; i < 200; i += 1) insert.run(`L${i}`, `https://example.org/${i}`);
    const res = await t.as("admin").post("/links", GOOD, { headers: { accept: "application/json" } });
    expect(res.status).toBe(422);
    expect(JSON.stringify(await res.json())).toContain("at most 200");
    expect(count(t)).toBe(200);
  });
});
