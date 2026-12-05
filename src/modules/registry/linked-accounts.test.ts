import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTestDb } from "../../../test/helpers/db.js";
import { recent } from "./history.js";
import { listTools, registerTool, unregisterTool } from "./known-tools.js";
import { adminUpsertLink, findByExternalId, linkDiscord, listLinks, removeLink } from "./linked-accounts.js";
import { insertPerson, setActive } from "./people.js";

const T0 = "2026-01-01T00:00:00.000Z";

function setup() {
  const db = makeTestDb();
  const admin = insertPerson(db, { email: "a@example.org", displayName: "Ada", role: "admin" }, T0);
  const p = insertPerson(db, { email: "p@example.org", displayName: "Pat" }, T0);
  const q = insertPerson(db, { email: "q@example.org", displayName: "Quin" }, T0);
  return { db, admin, p, q };
}

afterEach(() => {
  unregisterTool("example-tool");
  vi.unstubAllGlobals();
});

describe("linked accounts", () => {
  it("AC-7.2 an Admin adds, changes and removes a WordPress and a Trello link, each stored as typed and unverified, and no network call is made", () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("network call");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const { db, admin, p } = setup();
    for (const tool of ["wordpress", "trello"]) {
      adminUpsertLink(db, admin.id, p.id, tool, { username: "Pat_W", externalId: "55" }, T0);
      expect(listLinks(db, p.id).find((l) => l.tool === tool)).toMatchObject({ username: "Pat_W", externalId: "55", verified: false, source: "admin" });
      adminUpsertLink(db, admin.id, p.id, tool, { username: "Pat2", externalId: "56" }, T0);
      expect(listLinks(db, p.id).filter((l) => l.tool === tool)).toEqual([expect.objectContaining({ username: "Pat2", externalId: "56" })]);
      removeLink(db, admin.id, p.id, tool, T0);
      expect(listLinks(db, p.id).filter((l) => l.tool === tool)).toEqual([]);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(recent(db, p.id).map((h) => h.kind)).toContain("link.changed");
  });

  it("AC-7.3 an Admin cannot create or edit a Discord link, and can remove one", () => {
    const { db, admin, p } = setup();
    expect(() => adminUpsertLink(db, admin.id, p.id, "discord", { username: "x", externalId: "1001" }, T0)).toThrowError(
      expect.objectContaining({ code: "discord_not_admin_editable", status: 409 }),
    );
    linkDiscord(db, { personId: p.id, discordId: "1001", username: "pat" }, T0);
    expect(() => adminUpsertLink(db, admin.id, p.id, "discord", { username: "x", externalId: "2002" }, T0)).toThrow();
    removeLink(db, admin.id, p.id, "discord", T0);
    expect(listLinks(db, p.id)).toEqual([]);
  });

  it("AC-7.4 lookup by tool and external ID returns one person for Discord, WordPress and Trello, nothing for an unknown ID, and an inactive person with active false", () => {
    const { db, admin, p, q } = setup();
    linkDiscord(db, { personId: p.id, discordId: "1001", username: "pat" }, T0);
    adminUpsertLink(db, admin.id, p.id, "wordpress", { username: "pw", externalId: "77" }, T0);
    adminUpsertLink(db, admin.id, q.id, "trello", { username: "qt", externalId: "88" }, T0);
    expect(findByExternalId(db, "discord", "1001")?.person.id).toBe(p.id);
    expect(findByExternalId(db, "wordpress", "77")?.person.id).toBe(p.id);
    expect(findByExternalId(db, "trello", "88")?.person.id).toBe(q.id);
    expect(findByExternalId(db, "discord", "9999")).toBeUndefined();
    setActive(db, p.id, false, "left", T0);
    expect(findByExternalId(db, "discord", "1001")?.person.active).toBe(false);
  });

  it("AC-7.5 the same ID under one tool on two people is refused while the same number under two tools is allowed", () => {
    const { db, admin, p, q } = setup();
    adminUpsertLink(db, admin.id, p.id, "trello", { username: "a", externalId: "55" }, T0);
    expect(() => adminUpsertLink(db, admin.id, q.id, "trello", { username: "b", externalId: "55" }, T0)).toThrowError(
      expect.objectContaining({ code: "duplicate_external_id", status: 409 }),
    );
    linkDiscord(db, { personId: q.id, discordId: "55", username: "q" }, T0);
    expect(findByExternalId(db, "discord", "55")?.person.id).toBe(q.id);
    expect(findByExternalId(db, "trello", "55")?.person.id).toBe(p.id);
    expect(() => linkDiscord(db, { personId: p.id, discordId: "55", username: "p" }, T0)).toThrowError(
      expect.objectContaining({ code: "duplicate_external_id" }),
    );
  });

  it("AC-7.6 a second link for the same tool on one person is refused until the first is removed", () => {
    const { db, p } = setup();
    linkDiscord(db, { personId: p.id, discordId: "1001", username: "pat" }, T0);
    expect(() => linkDiscord(db, { personId: p.id, discordId: "1002", username: "pat2" }, T0)).toThrowError(
      expect.objectContaining({ code: "already_linked" }),
    );
    removeLink(db, p.id, p.id, "discord", T0);
    linkDiscord(db, { personId: p.id, discordId: "1002", username: "pat2" }, T0);
    expect(listLinks(db, p.id)[0]?.externalId).toBe("1002");
  });

  it("AC-7.10 registering example-tool then linking and looking up an account leaves the schema (sqlite_master rows and schema_migrations rows) identical", () => {
    const { db, admin, p } = setup();
    const snapshot = () => ({
      master: db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY name").all(),
      migrations: db.prepare("SELECT * FROM schema_migrations").all(),
    });
    const before = snapshot();
    registerTool({ id: "example-tool", label: "Example tool", adminEditable: true });
    expect(listTools().map((t) => t.id)).toContain("example-tool");
    adminUpsertLink(db, admin.id, p.id, "example-tool", { username: "pat", externalId: "abc-1" }, T0);
    expect(findByExternalId(db, "example-tool", "abc-1")?.person.id).toBe(p.id);
    expect(snapshot()).toEqual(before);
    expect(() => registerTool({ id: "example-tool", label: "Again", adminEditable: true })).toThrow();
  });

  it("AC-4.5 after removal, lookup by that Discord ID returns nothing", () => {
    const { db, p } = setup();
    linkDiscord(db, { personId: p.id, discordId: "1001", username: "pat" }, T0);
    removeLink(db, p.id, p.id, "discord", T0);
    expect(findByExternalId(db, "discord", "1001")).toBeUndefined();
  });

  it("a 19-digit Discord ID round-trips unchanged", () => {
    const { db, p } = setup();
    const id = "1234567890123456789";
    linkDiscord(db, { personId: p.id, discordId: id, username: "pat" }, T0);
    expect(findByExternalId(db, "discord", id)?.link.externalId).toBe(id);
    expect(listLinks(db, p.id)[0]?.externalId).toBe(id);
  });

  it("AC-7.11 linkDiscord records link.added with the person as actor and subject", () => {
    const { db, p } = setup();
    linkDiscord(db, { personId: p.id, discordId: "1001", username: "pat" }, T0);
    expect(recent(db, p.id)[0]).toMatchObject({ kind: "link.added", actorId: p.id, subjectId: p.id, at: T0 });
  });

  it("rejects unknown tools and malformed IDs", () => {
    const { db, admin, p } = setup();
    expect(() => adminUpsertLink(db, admin.id, p.id, "nope", { username: "x", externalId: "1" }, T0)).toThrowError(expect.objectContaining({ code: "unknown_tool" }));
    expect(() => adminUpsertLink(db, admin.id, p.id, "trello", { username: "x", externalId: "has space" }, T0)).toThrowError(expect.objectContaining({ code: "invalid" }));
    expect(() => adminUpsertLink(db, admin.id, p.id, "trello", { username: "", externalId: "1" }, T0)).toThrowError(expect.objectContaining({ code: "invalid" }));
  });
});
