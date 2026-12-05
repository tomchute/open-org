import { describe, expect, it } from "vitest";
import { exampleConfig } from "../../../test/helpers/config.js";
import { makeTestDb } from "../../../test/helpers/db.js";
import { captureSink, createLogger } from "../../log.js";
import { getPerson, insertPerson, setActive } from "../registry/people.js";
import { ensureFirstAdmin } from "./first-admin.js";

const NOW = "2026-01-01T00:00:00.000Z";
const config = exampleConfig();

function setup() {
  const sink = captureSink();
  const log = createLogger({ redact: [], sink });
  const db = makeTestDb();
  return { db, sink, log };
}

describe("ensureFirstAdmin", () => {
  it("returns ok and changes nothing while an active Admin exists", () => {
    const { db, log } = setup();
    insertPerson(db, { email: "boss@example.org", displayName: "Boss", role: "admin" }, NOW);
    const first = insertPerson(db, { email: config.firstAdminEmail, displayName: "First", role: "team" }, NOW);
    expect(ensureFirstAdmin(db, config, NOW, log)).toBe("ok");
    expect(getPerson(db, first.id)?.role).toBe("team");
  });

  it("AC-3.9 with no active Admin, ensureFirstAdmin grants Admin to the active first-Admin person", () => {
    const { db, log, sink } = setup();
    const boss = insertPerson(db, { email: "boss@example.org", displayName: "Boss", role: "admin" }, NOW);
    const first = insertPerson(db, { email: config.firstAdminEmail, displayName: "First", role: "board" }, NOW);
    setActive(db, boss.id, false, "left", NOW);
    expect(ensureFirstAdmin(db, config, NOW, log)).toBe("granted");
    expect(getPerson(db, first.id)?.role).toBe("admin");
    expect(sink.lines.some((l) => l.includes("first admin restored"))).toBe(true);
    expect(ensureFirstAdmin(db, config, NOW, log)).toBe("ok");
  });

  it("AC-6.4 with no active Admin, ensureFirstAdmin returns no_active_admin when the first-Admin person is inactive", () => {
    const { db, log, sink } = setup();
    const first = insertPerson(db, { email: config.firstAdminEmail, displayName: "First", role: "admin" }, NOW);
    setActive(db, first.id, false, "left", NOW);
    expect(ensureFirstAdmin(db, config, NOW, log)).toBe("no_active_admin");
    expect(getPerson(db, first.id)?.role).toBe("admin");
    expect(getPerson(db, first.id)?.active).toBe(false);
    expect(sink.lines.some((l) => l.includes('"level":"warn"'))).toBe(true);
  });

  it("returns no_active_admin on an empty registry and creates nobody", () => {
    const { db, log } = setup();
    expect(ensureFirstAdmin(db, config, NOW, log)).toBe("no_active_admin");
    expect(db.prepare("SELECT COUNT(*) AS n FROM people").get()).toEqual({ n: 0 });
  });

  it("B-10 a fresh install with nobody in the registry yet logs no recovery warning; a registry with people but no usable Admin does", () => {
    const { db, log, sink } = setup();
    ensureFirstAdmin(db, config, NOW, log);
    expect(sink.lines).toEqual([]);
    insertPerson(db, { email: "someone@example.org", displayName: "Someone" }, NOW);
    ensureFirstAdmin(db, config, NOW, log);
    expect(sink.lines.filter((l) => l.includes('"level":"warn"'))).toHaveLength(1);
  });
});
