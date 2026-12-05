import { describe, expect, it } from "vitest";
import { secretValues } from "../../config/index.js";
import { captureSink, createLogger } from "../../log.js";
import { makeFakes } from "../../../test/fakes/index.js";
import { exampleConfig, SENTINELS } from "../../../test/helpers/config.js";
import { makeTestDb } from "../../../test/helpers/db.js";
import type { ClaudeFailure } from "../../ports/claude.js";
import { getClaudeStatus, runClaudeCheck } from "./claude.js";

function setup(anthropic: { apiKey?: string; model?: string }) {
  const config = exampleConfig({ anthropic });
  const fakes = makeFakes({ now: "2026-12-05T09:00:00Z" });
  const db = makeTestDb();
  const sink = captureSink();
  const log = createLogger({ redact: secretValues(config), sink, now: () => fakes.clock.now() });
  const run = () => runClaudeCheck({ config, db, ports: fakes.ports, clock: fakes.clock, log });
  return { config, fakes, db, sink, run };
}

describe("claude check", () => {
  it("AC-5.1 with no key the status is Not connected: no key set for this install and the fake records no call", async () => {
    const s = setup({ model: "model-example-0" });
    const r = await s.run();
    expect(r).toMatchObject({ state: "not_set_up", message: "Not connected: no key set for this install" });
    expect(s.fakes.claude.calls).toEqual([]);
  });

  it("AC-5.1 with a key and no model the status says no model set and the fake records no call", async () => {
    const s = setup({ apiKey: SENTINELS.anthropicApiKey });
    const r = await s.run();
    expect(r).toMatchObject({ state: "not_set_up", message: "Not connected: no model set" });
    expect(s.fakes.claude.calls).toEqual([]);
  });

  it("AC-5.2 with key sk-ant-TEST-0000 and a model the fake receives one call with that key and that model and the status is Connected", async () => {
    const s = setup({ apiKey: "sk-ant-TEST-0000", model: "model-example-0" });
    const r = await s.run();
    expect(r).toMatchObject({ state: "connected", message: "Connected" });
    expect(s.fakes.claude.calls).toEqual([{ method: "testKey", args: [{ apiKey: "sk-ant-TEST-0000", model: "model-example-0" }] }]);
  });

  it("AC-5.4 each fake failure produces its own message and none reads as an invalid key except invalid_key", async () => {
    const reasons: ClaudeFailure[] = ["invalid_key", "rate_limited", "overloaded", "unreachable", "unknown"];
    const messages = new Map<ClaudeFailure, string>();
    for (const reason of reasons) {
      const s = setup({ apiKey: SENTINELS.anthropicApiKey, model: "model-example-0" });
      s.fakes.claude.respondWith({ ok: false, reason });
      const r = await s.run();
      expect(r.state).toBe("problem");
      messages.set(reason, r.message);
    }
    expect(new Set(messages.values()).size).toBe(5);
    expect(messages.get("rate_limited")).toBe("Claude is busy, try again");
    expect(messages.get("overloaded")).toBe("Claude is unavailable");
    expect(messages.get("unreachable")).toBe("Cannot reach Claude from this server");
    expect(messages.get("unknown")).toBe("Claude returned an unexpected answer");
    for (const [reason, message] of messages) {
      if (reason !== "invalid_key") expect(message).not.toMatch(/key|rejected|revoked/i);
    }
    expect(messages.get("invalid_key")).toMatch(/rejected this key/);
  });

  it("AC-5.8 the model passed to the port is exactly the configured value", async () => {
    const s = setup({ apiKey: SENTINELS.anthropicApiKey, model: "  odd-Model_ID.7  " });
    await s.run();
    expect((s.fakes.claude.calls[0]!.args[0] as { model: string }).model).toBe("  odd-Model_ID.7  ");
  });

  it("AC-5.2 the sentinel key never appears in the stored status row, the returned status or the captured log lines", async () => {
    for (const reason of [undefined, "invalid_key", "unknown"] as const) {
      const s = setup({ apiKey: SENTINELS.anthropicApiKey, model: "model-example-0" });
      if (reason) s.fakes.claude.respondWith({ ok: false, reason });
      const r = await s.run();
      const rows = JSON.stringify(s.db.prepare("SELECT * FROM status_checks").all());
      expect(JSON.stringify(r)).not.toContain(SENTINELS.anthropicApiKey);
      expect(rows).not.toContain(SENTINELS.anthropicApiKey);
      expect(s.sink.lines.join("\n")).not.toContain(SENTINELS.anthropicApiKey);
    }
  });

  it("AC-8.3 the three Claude states (connected, not_set_up, problem) are each stored in status_checks with the check time", async () => {
    const cases: { cfg: { apiKey?: string; model?: string }; fail?: ClaudeFailure; state: string }[] = [
      { cfg: { apiKey: SENTINELS.anthropicApiKey, model: "m" }, state: "connected" },
      { cfg: {}, state: "not_set_up" },
      { cfg: { apiKey: SENTINELS.anthropicApiKey, model: "m" }, fail: "overloaded", state: "problem" },
    ];
    for (const c of cases) {
      const s = setup(c.cfg);
      expect(getClaudeStatus(s.db)).toEqual({ state: "not_set_up", message: "Not checked yet", checkedAt: null });
      if (c.fail) s.fakes.claude.respondWith({ ok: false, reason: c.fail });
      await s.run();
      const row = s.db.prepare("SELECT kind, state, checked_at FROM status_checks").get();
      expect(row).toEqual({ kind: "claude", state: c.state, checked_at: "2026-12-05T09:00:00.000Z" });
      expect(getClaudeStatus(s.db).state).toBe(c.state);
      expect(getClaudeStatus(s.db).checkedAt).toBe("2026-12-05T09:00:00.000Z");
    }
  });
});
