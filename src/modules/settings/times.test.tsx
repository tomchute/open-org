import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import discord from "../discord/index.js";
import { record } from "../registry/history.js";
import registry from "../registry/index.js";
import { insertPerson } from "../registry/people.js";
import settings from "./index.js";
import { setSetting } from "./settings.js";

const AT = "2026-12-05T09:00:00.000Z"; // 18:00 in Tokyo

async function world() {
  const t = await buildTestApp({ modules: [settings, discord, registry], now: AT });
  setSetting(t.db, "time_zone", "Asia/Tokyo", t.clock.now());
  t.db.prepare("INSERT INTO status_checks (kind, state, reason, checked_at) VALUES ('claude', 'connected', 'Connected', ?)").run(AT);
  t.db.prepare("INSERT INTO status_checks (kind, state, reason, checked_at) VALUES ('discord', 'connected', 'Connected', ?)").run(AT);
  t.db.prepare("INSERT INTO job_runs (job, last_attempt_at, last_success_at, last_status, last_message) VALUES ('directory-sync', ?, ?, 'ok', 'x')").run(AT, AT);
  return t;
}

describe("times shown to people use the configured time zone (B-11)", () => {
  it("B-11 the settings index, the Claude page, the Discord page and a person's history show the configured zone, not raw UTC text", async () => {
    const t = await world();
    const admin = t.as("admin");
    const person = insertPerson(t.db, { email: "p@example.org", displayName: "Pat" }, AT);
    record(t.db, { actorId: 1, subjectId: person.id, kind: "role.changed", detail: { from: "team", to: "board" } }, AT);
    const shown = "2026-12-05 18:00 (Asia/Tokyo)";
    for (const path of ["/settings", "/settings/claude", "/settings/discord", `/people/${person.id}`]) {
      const html = await (await admin.get(path)).text();
      expect(html, path).toContain(shown);
      expect(html, path).not.toContain(AT);
    }
  });
});
