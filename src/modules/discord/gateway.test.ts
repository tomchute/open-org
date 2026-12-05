import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import { SENTINELS } from "../../../test/helpers/config.js";
import { createDiscordModule } from "./index.js";
import { getDiscordStatus } from "./status.js";

const settle = () => new Promise<void>((r) => setImmediate(r));

describe("discord bot start-up (A-4)", () => {
  it("starting the app connects the bot once, and stopping the app disconnects it", async () => {
    const t = await buildTestApp({ modules: [createDiscordModule()] });
    expect(t.fakes.discord.starts).toBe(0); // registering routes connects nothing
    await t.app.start();
    await settle();
    expect(t.fakes.discord.starts).toBe(1);
    expect(getDiscordStatus(t.db).state).toBe("not_set_up"); // a good start writes no problem row
    await t.app.stop();
    expect(t.fakes.discord.stops).toBe(1);
  });

  it("a failed login does not stop the app starting: it is logged and shown in the Discord status row in plain words", async () => {
    const expected = {
      invalid_token: "Discord rejected the bot token",
      unreachable: "Cannot reach Discord from this server",
      unknown: "Open Org could not connect the bot to Discord; use Check now to try again",
    } as const;
    for (const reason of ["invalid_token", "unreachable", "unknown"] as const) {
      const t = await buildTestApp({ modules: [createDiscordModule()] });
      t.fakes.discord.setGateway({ ok: false, reason });
      await expect(t.app.start()).resolves.toBeUndefined();
      await settle();
      expect(getDiscordStatus(t.db)).toMatchObject({ state: "problem", message: expected[reason] });
      expect(t.logLines.join("\n")).toContain("discord bot could not connect");
      expect(t.logLines.join("\n")).not.toContain(SENTINELS.discordBotToken);
      await t.app.stop();
    }
  });

  it("a port that throws on start is contained too", async () => {
    const t = await buildTestApp({ modules: [createDiscordModule()] });
    t.fakes.discord.start = () => Promise.reject(new Error(`boom ${SENTINELS.discordBotToken}`));
    await expect(t.app.start()).resolves.toBeUndefined();
    await settle();
    expect(getDiscordStatus(t.db).state).toBe("problem");
    expect(t.logLines.join("\n")).not.toContain(SENTINELS.discordBotToken);
  });
});
