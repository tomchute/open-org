import { describe, expect, it } from "vitest";
import { makeFakes } from "../../../test/fakes/index.js";
import { makeTestDb } from "../../../test/helpers/db.js";
import { setDiscordServerId } from "../settings/settings.js";
import { checkDiscord, getDiscordStatus } from "./status.js";

const T0 = "2026-12-05T09:00:00.000Z";

function setup(serverId?: string) {
  const db = makeTestDb();
  const fakes = makeFakes({ now: T0 });
  if (serverId) setDiscordServerId(db, serverId, new Date(T0));
  return { db, fakes, run: () => checkDiscord({ db, ports: fakes.ports, clock: fakes.clock }) };
}

describe("discord status", () => {
  it("AC-8.3 checkDiscord stores connected, not_set_up (no server) and each problem reason, with the check time", async () => {
    const none = setup();
    expect(await none.run()).toEqual({ state: "not_set_up", message: "No Discord server set", checkedAt: T0 });
    expect(none.fakes.discord.calls).toEqual([]);
    expect(getDiscordStatus(none.db)).toEqual({ state: "not_set_up", message: "No Discord server set", checkedAt: T0 });

    const ok = setup("9");
    expect(await ok.run()).toEqual({ state: "connected", message: "Connected", checkedAt: T0 });
    expect(ok.fakes.discord.calls).toEqual([{ method: "checkConnection", args: ["9"] }]);
    expect(getDiscordStatus(ok.db)).toEqual({ state: "connected", message: "Connected", checkedAt: T0 });

    const expected = {
      invalid_token: "Discord rejected the bot token",
      guild_unreachable: "The bot cannot reach the configured server; check it has been added",
      unreachable: "Cannot reach Discord from this server",
    } as const;
    for (const reason of ["invalid_token", "guild_unreachable", "unreachable"] as const) {
      const s = setup("9");
      s.fakes.discord.setConnection({ ok: false, reason });
      expect(await s.run()).toEqual({ state: "problem", message: expected[reason], checkedAt: T0 });
      expect(getDiscordStatus(s.db)).toEqual({ state: "problem", message: expected[reason], checkedAt: T0 });
    }
  });

  it("getDiscordStatus makes no port call", () => {
    const s = setup("9");
    expect(getDiscordStatus(s.db)).toEqual({ state: "not_set_up", message: "Not checked yet", checkedAt: null });
    expect(s.fakes.discord.calls).toEqual([]);
  });
});
