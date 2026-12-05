import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../db/connection.js";
import { makeTempDbFile, makeTestDb } from "../../../test/helpers/db.js";
import {
  getDiscordServerId,
  getTimeZone,
  getWorkingDays,
  saveGeneralSettings,
  setDiscordServerId,
  validateTimeZone,
  validateWorkingDays,
} from "./settings.js";

const now = new Date("2026-12-05T10:00:00Z");

describe("settings service", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
  });

  it("AC-6.5 Europe/London is accepted and Mars/Base is refused", () => {
    expect(validateTimeZone("Europe/London")).toBeUndefined();
    expect(validateTimeZone("Mars/Base")).toBeTypeOf("string");
    expect(validateTimeZone("")).toBeTypeOf("string");
    expect(validateTimeZone("   ")).toBeTypeOf("string");
    // B-12: Intl accepts offsets and abbreviations, which are not time zone names; they are refused.
    for (const bad of ["+05:00", "-0800", "EST", "GMT+1", "UTC+2"]) expect(validateTimeZone(bad), bad).toBeTypeOf("string");
    expect(validateTimeZone("UTC")).toBeUndefined();
    expect(validateTimeZone(" Europe/London ")).toBeUndefined(); // trimmed before it is checked
  });

  it("AC-6.5 working days must be a non-empty subset of Monday to Sunday, default Monday to Friday", () => {
    const db = makeTestDb();
    expect(getWorkingDays(db)).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);
    expect(getTimeZone(db)).toBe("UTC");
    expect(validateWorkingDays(["Monday", "Sunday"])).toBeUndefined();
    expect(validateWorkingDays([])).toBeTypeOf("string");
    expect(validateWorkingDays(["Funday"])).toBeTypeOf("string");
    expect(validateWorkingDays(["Monday", "Monday"])).toBeTypeOf("string");
    const bad = saveGeneralSettings(db, { timeZone: "Europe/London", workingDays: [] }, now);
    expect(bad.ok).toBe(false);
    expect(getTimeZone(db)).toBe("UTC");
  });

  it("AC-6.6 a saved time zone and working days survive closing and reopening the database file", () => {
    const t = makeTempDbFile();
    cleanups.push(t.cleanup);
    expect(saveGeneralSettings(t.db, { timeZone: "Europe/London", workingDays: ["Wednesday", "Monday"] }, now).ok).toBe(true);
    t.db.close();
    const reopened = openDatabase(t.path);
    expect(getTimeZone(reopened)).toBe("Europe/London");
    expect(getWorkingDays(reopened)).toEqual(["Monday", "Wednesday"]);
    reopened.close();
  });

  it("getDiscordServerId is undefined until set", () => {
    const db = makeTestDb();
    expect(getDiscordServerId(db)).toBeUndefined();
    setDiscordServerId(db, "123456", now);
    expect(getDiscordServerId(db)).toBe("123456");
  });

  it("B-12 a time zone is trimmed first and stored in its canonical spelling", () => {
    const t = { db: makeTestDb() };
    expect(saveGeneralSettings(t.db, { timeZone: "  europe/london ", workingDays: ["Monday"] }, now).ok).toBe(true);
    expect(getTimeZone(t.db)).toBe("Europe/London");
    expect(saveGeneralSettings(t.db, { timeZone: "+05:00", workingDays: ["Monday"] }, now).ok).toBe(false);
    expect(getTimeZone(t.db)).toBe("Europe/London");
  });
});
