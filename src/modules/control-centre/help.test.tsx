import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import { HELP_PAGES } from "./help.js";
import controlCentre from "./index.js";

const TITLES = [
  "Getting started",
  "Link your Discord account",
  "Roles: what each person can see",
  "What Open Org stores about you",
  "Install, backup and restore",
];

describe("help", () => {
  it("AC-9.7 each of the five pages returns 200 with a non-empty body to every role and redirects to /login when signed out", async () => {
    const t = await buildTestApp({ modules: [controlCentre] });
    expect(HELP_PAGES.map((p) => p.title)).toEqual(TITLES);
    for (const page of HELP_PAGES) {
      for (const role of ["admin", "board", "team"] as const) {
        const res = await t.as(role).get(`/help/${page.slug}`);
        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain(`<h1>${page.title}</h1>`);
        expect(html.replace(/<[^>]*>/g, "").length).toBeGreaterThan(500);
      }
      const out = await t.anonymous.get(`/help/${page.slug}`);
      expect(out.status).toBe(302);
      expect(out.headers.get("location")).toContain("/login");
    }
    expect((await t.anonymous.get("/help")).status).toBe(302);
    expect((await t.as("team").get("/help")).status).toBe(200);
  });

  it("AC-9.7 two apps built with different Workspace domains and base URLs render each help page identically for the same person", async () => {
    const a = await buildTestApp({ modules: [controlCentre], config: { baseUrl: "https://one.example.org" } });
    const b = await buildTestApp({
      modules: [controlCentre],
      config: { baseUrl: "https://two.example.net", workspaceDomain: "other.example.net" },
    });
    for (const page of HELP_PAGES) {
      const ha = await (await a.as("team").get(`/help/${page.slug}`)).text();
      const hb = await (await b.as("team").get(`/help/${page.slug}`)).text();
      expect(ha).toBe(hb);
      expect(ha).not.toContain("one.example.org");
    }
  });

  it("the Help panel lists the five pages by title", async () => {
    const t = await buildTestApp({ modules: [controlCentre] });
    const html = await (await t.as("board").get("/")).text();
    expect(html).toContain('id="panel-help"');
    for (const title of TITLES) expect(html).toContain(title);
    for (const page of HELP_PAGES) expect(html).toContain(`href="/help/${page.slug}"`);
  });

  it("an unknown help slug is 404", async () => {
    const t = await buildTestApp({ modules: [controlCentre] });
    expect((await t.as("admin").get("/help/no-such-page")).status).toBe(404);
    expect((await t.as("admin").get("/help/..%2Fsecret")).status).toBe(404);
  });

  it("B-7 the Discord help page tells a person they can remove their own link, and describes only the messages that exist in this release", async () => {
    const t = await buildTestApp({ modules: [controlCentre] });
    const slug = HELP_PAGES.find((p) => p.title === "Link your Discord account")!.slug;
    const page = (await (await t.as("team").get(`/help/${slug}`)).text()).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    expect(page).toContain("choose My record, then press Remove under Discord");
    expect(page).not.toContain("ask your Admin");
    expect(page).toContain("the test message an Admin can send");
    expect(page).not.toContain("records that it could not reach you");
  });

  it("B-8 the stored-data page lists the directory ID, sign-in subject, change history, message log and sign-in sessions", async () => {
    const t = await buildTestApp({ modules: [controlCentre] });
    const slug = HELP_PAGES.find((p) => p.title === "What Open Org stores about you")!.slug;
    const page = (await (await t.as("team").get(`/help/${slug}`)).text()).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    for (const phrase of [
      "Google directory ID",
      "sign-in subject",
      "history of changes to your record",
      "log entry for each test message",
      "sign-in sessions",
    ]) {
      expect(page).toContain(phrase);
    }
  });
});
