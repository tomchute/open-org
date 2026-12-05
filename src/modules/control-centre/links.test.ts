import { describe, expect, it } from "vitest";
import { makeTestDb } from "../../../test/helpers/db.js";
import { MAX_LINKS, createLink, deleteLink, listLinksGrouped, updateLink, validateLink } from "./links.js";

const NOW = new Date("2026-12-05T10:00:00Z");

function seedPerson(db: ReturnType<typeof makeTestDb>): number {
  db.prepare(
    "insert into people (id, email, display_name, role, active, created_at, updated_at) values (1, 'a@example.org', 'A', 'admin', 1, ?, ?)",
  ).run(NOW.toISOString(), NOW.toISOString());
  return 1;
}

describe("links service", () => {
  it("AC-9.3 javascript:, data:, http:, ftp: and malformed URLs and over-long values are refused with a reason and nothing is saved", () => {
    const bad = [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://example.org/",
      "ftp://example.org/file",
      "not a url",
      "https://",
      "https://user:pass@example.org/",
      "//example.org",
      "",
      "https://example.org/" + "a".repeat(2048),
    ];
    for (const url of bad) {
      const r = validateLink({ label: "X", url, kind: "other" });
      expect(r.ok, url).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
    }
    expect(validateLink({ label: "x".repeat(81), url: "https://example.org/", kind: "other" }).ok).toBe(false);
    expect(validateLink({ label: "   ", url: "https://example.org/", kind: "other" }).ok).toBe(false);
    expect(validateLink({ label: "X", url: "https://example.org/", kind: "bogus" }).ok).toBe(false);
    expect(validateLink({ label: "x".repeat(80), url: "https://example.org/", kind: "drive" }).ok).toBe(true);
  });

  it("AC-9.6 a created link has source admin", () => {
    const db = makeTestDb();
    const id = createLink(db, seedPerson(db), { label: "Board folder", url: "https://example.org/f", kind: "drive" }, NOW);
    const row = db.prepare("select source, created_by from control_links where id = ?").get(id) as { source: string; created_by: number };
    expect(row).toEqual({ source: "admin", created_by: 1 });
  });

  it("AC-9.9 the 201st link is refused with a reason", () => {
    const db = makeTestDb();
    const actor = seedPerson(db);
    for (let i = 0; i < MAX_LINKS; i += 1) createLink(db, actor, { label: `L${i}`, url: `https://example.org/${i}`, kind: "other" }, NOW);
    expect(() => createLink(db, actor, { label: "extra", url: "https://example.org/x", kind: "other" }, NOW)).toThrow(/at most 200/);
    expect((db.prepare("select count(*) as n from control_links").get() as { n: number }).n).toBe(200);
  });

  it("lists in fixed kind order, label order case-insensitive, omitting empty groups; edit and delete work", () => {
    const db = makeTestDb();
    const actor = seedPerson(db);
    const add = (label: string, kind: "drive" | "other" | "calendar") =>
      createLink(db, actor, { label, url: `https://example.org/${label}`, kind }, NOW);
    add("zebra", "other");
    add("Beta", "drive");
    const a = add("alpha", "drive");
    add("Cal", "calendar");
    const grouped = listLinksGrouped(db);
    expect(grouped.map((g) => g.kind)).toEqual(["drive", "calendar", "other"]);
    expect(grouped[0]?.links.map((l) => l.label)).toEqual(["alpha", "Beta"]);
    expect(updateLink(db, a, { label: "omega", url: "https://example.org/o", kind: "drive" }, NOW)).toBe(true);
    expect(listLinksGrouped(db)[0]?.links.map((l) => l.label)).toEqual(["Beta", "omega"]);
    expect(deleteLink(db, a)).toBe(true);
    expect(deleteLink(db, a)).toBe(false);
  });
});
