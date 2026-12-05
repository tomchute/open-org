import { describe, expect, it } from "vitest";
import { makeFakes } from "../../../test/fakes/index.js";
import { makeTestDb } from "../../../test/helpers/db.js";
import type { DmFailure } from "../../ports/discord.js";
import { recent } from "../registry/history.js";
import { insertPerson, setActive } from "../registry/people.js";
import { linkDiscord, removeLink } from "../registry/linked-accounts.js";
import { sendToPerson, TEST_MESSAGE_TEXT } from "./messaging.js";

const T0 = "2026-12-05T09:00:00.000Z";

function setup() {
  const db = makeTestDb();
  const fakes = makeFakes({ now: T0 });
  const admin = insertPerson(db, { email: "a@example.org", displayName: "Ada", role: "admin" }, T0);
  const p = insertPerson(db, { email: "p@example.org", displayName: "Pat" }, T0);
  const deps = { db, ports: fakes.ports, clock: fakes.clock };
  const activity = () =>
    (db.prepare("SELECT actor_id, subject_id, detail FROM activity_log WHERE kind = 'discord.message' ORDER BY id").all() as {
      actor_id: number | null;
      subject_id: number | null;
      detail: string;
    }[]).map((r) => ({ ...r, detail: JSON.parse(r.detail) as Record<string, unknown> }));
  return { db, fakes, admin, p, deps, activity };
}

describe("messaging door", () => {
  it("AC-3.8 sending to an inactive person returns inactive and the fake Discord records zero calls", async () => {
    const s = setup();
    linkDiscord(s.db, { personId: s.p.id, discordId: "1001", username: "pat" }, T0);
    setActive(s.db, s.p.id, false, "left", T0);
    expect(await sendToPerson(s.deps, s.p.id, "hi", "test")).toEqual({ ok: false, reason: "inactive" });
    expect(s.fakes.discord.calls).toEqual([]);
  });

  it("AC-4.8 sending to a person with no Discord link returns no_link and the fake records zero calls", async () => {
    const s = setup();
    expect(await sendToPerson(s.deps, s.p.id, "hi", "test")).toEqual({ ok: false, reason: "no_link" });
    expect(await sendToPerson(s.deps, 9999, "hi", "test")).toEqual({ ok: false, reason: "inactive" });
    expect(s.fakes.discord.calls).toEqual([]);
  });

  it("AC-4.5 after the person's link is removed no message can be sent to them", async () => {
    const s = setup();
    linkDiscord(s.db, { personId: s.p.id, discordId: "1001", username: "pat" }, T0);
    expect(await sendToPerson(s.deps, s.p.id, "hi", "test")).toEqual({ ok: true });
    removeLink(s.db, s.p.id, s.p.id, "discord", T0);
    expect(await sendToPerson(s.deps, s.p.id, "hi", "test")).toEqual({ ok: false, reason: "no_link" });
    expect(s.fakes.discord.directMessages).toHaveLength(1);
  });

  it("AC-4.6 a linked active person gets exactly one call to ID 1001 with the test text, and an activity row is recorded", async () => {
    const s = setup();
    linkDiscord(s.db, { personId: s.p.id, discordId: "1001", username: "pat" }, T0);
    const r = await sendToPerson(s.deps, s.p.id, TEST_MESSAGE_TEXT, "test", { actorId: s.admin.id });
    expect(r).toEqual({ ok: true });
    expect(s.fakes.discord.calls).toEqual([{ method: "sendDirectMessage", args: ["1001", TEST_MESSAGE_TEXT] }]);
    expect(TEST_MESSAGE_TEXT).toMatch(/Open Org/);
    expect(TEST_MESSAGE_TEXT).toMatch(/test/i);
    const rows = s.activity();
    expect(rows).toEqual([{ actor_id: s.admin.id, subject_id: s.p.id, detail: { kind: "test", ok: true } }]);
    expect(JSON.stringify(rows)).not.toContain(TEST_MESSAGE_TEXT);
    // The entry is readable through the history service, with the Admin named as who asked.
    expect(recent(s.db, s.p.id)[0]).toMatchObject({ kind: "discord.message", actorName: s.admin.displayName, detail: { kind: "test", ok: true } });
  });

  it("AC-4.7 each forced failure (dm_closed, missing_permission, invalid_token, unreachable) is returned as itself and the fake records exactly one call", async () => {
    for (const reason of ["dm_closed", "missing_permission", "invalid_token", "unreachable"] as DmFailure[]) {
      const s = setup();
      linkDiscord(s.db, { personId: s.p.id, discordId: "1001", username: "pat" }, T0);
      s.fakes.discord.failDmWith(reason);
      expect(await sendToPerson(s.deps, s.p.id, "hi", "test")).toEqual({ ok: false, reason });
      expect(s.fakes.discord.calls).toHaveLength(1);
      expect(s.activity()[0]!.detail).toEqual({ kind: "test", ok: false, reason });
    }
  });

  it("a port that throws is reported as unknown after one call", async () => {
    const s = setup();
    linkDiscord(s.db, { personId: s.p.id, discordId: "1001", username: "pat" }, T0);
    let calls = 0;
    const deps = { ...s.deps, ports: { discord: { ...s.fakes.discord, sendDirectMessage: () => { calls += 1; return Promise.reject(new Error("boom")); } } } as never };
    expect(await sendToPerson(deps, s.p.id, "hi", "test")).toEqual({ ok: false, reason: "unknown" });
    expect(calls).toBe(1);
  });
});
