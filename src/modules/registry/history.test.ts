import { describe, expect, it } from "vitest";
import { makeTestDb } from "../../../test/helpers/db.js";
import { record, recent } from "./history.js";
import { insertPerson } from "./people.js";

describe("history", () => {
  it("AC-7.11 every role change records actor and time and recent() returns the newest 20", () => {
    const db = makeTestDb();
    const admin = insertPerson(db, { email: "a@example.org", displayName: "Ada", role: "admin" }, "2026-01-01T00:00:00.000Z");
    const p = insertPerson(db, { email: "p@example.org", displayName: "Pat" }, "2026-01-01T00:00:00.000Z");
    for (let i = 0; i < 25; i++) {
      record(db, { actorId: admin.id, subjectId: p.id, kind: "role.changed", detail: { n: i } }, `2026-01-01T00:00:${String(i).padStart(2, "0")}.000Z`);
    }
    const entries = recent(db, p.id);
    expect(entries).toHaveLength(20);
    expect(entries[0]?.detail).toEqual({ n: 24 });
    expect(entries[19]?.detail).toEqual({ n: 5 });
    expect(entries[0]).toMatchObject({ actorId: admin.id, actorName: "Ada", at: "2026-01-01T00:00:24.000Z", kind: "role.changed" });
    expect(recent(db, p.id, 3)).toHaveLength(3);
  });
});
