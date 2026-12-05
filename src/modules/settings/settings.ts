import type { Db } from "../../db/connection.js";

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const DEFAULT_WORKING_DAYS: readonly string[] = WEEKDAYS.slice(0, 5);
export const DEFAULT_TIME_ZONE = "UTC";

const KEY_TIME_ZONE = "time_zone";
const KEY_WORKING_DAYS = "working_days";
const KEY_DISCORD_SERVER = "discord_server_id";

export function getSetting(db: Db, key: string): string | undefined {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value;
}

export function setSetting(db: Db, key: string, value: string, now: Date): void {
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, value, now.toISOString());
}

/**
 * The canonical IANA spelling of a time zone name, or undefined when the text is not one. The text is trimmed
 * first. `Intl.DateTimeFormat` alone also accepts offsets such as `+05:00` and abbreviations such as `EST`, which
 * are not zone names, so the result must be `UTC` or a name the runtime lists as a time zone (B-12).
 */
export function canonicalTimeZone(v: string): string | undefined {
  if (typeof v !== "string" || v.trim() === "") return undefined;
  const typed = v.trim();
  // A name is `Area/Place`, or UTC. Abbreviations such as EST or GMT are aliases the runtime resolves silently.
  if (typed.toUpperCase() !== "UTC" && !typed.includes("/")) return undefined;
  let resolved: string;
  try {
    resolved = new Intl.DateTimeFormat("en-GB", { timeZone: typed }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
  if (resolved === "UTC" || Intl.supportedValuesOf("timeZone").includes(resolved)) return resolved;
  return undefined;
}

/** A reason when the value is not a usable time zone name, otherwise undefined. */
export function validateTimeZone(v: string): string | undefined {
  if (typeof v !== "string" || v.trim() === "") return "Enter a time zone name such as Europe/London.";
  if (canonicalTimeZone(v) === undefined) return "That is not a time zone name this server knows. Use a name such as Europe/London.";
  return undefined;
}

/** A reason when the list is not a non-empty set of weekday names without duplicates, otherwise undefined. */
export function validateWorkingDays(v: string[]): string | undefined {
  if (!Array.isArray(v) || v.length === 0) return "Choose at least one working day.";
  const seen = new Set<string>();
  for (const day of v) {
    if (typeof day !== "string" || !(WEEKDAYS as readonly string[]).includes(day)) return "Working days must be Monday to Sunday.";
    if (seen.has(day)) return "Each working day can be chosen once.";
    seen.add(day);
  }
  return undefined;
}

export function getTimeZone(db: Db): string {
  return getSetting(db, KEY_TIME_ZONE) ?? DEFAULT_TIME_ZONE;
}

export function getWorkingDays(db: Db): string[] {
  const raw = getSetting(db, KEY_WORKING_DAYS);
  if (raw === undefined || raw === "") return [...DEFAULT_WORKING_DAYS];
  return raw.split(",");
}

export function getDiscordServerId(db: Db): string | undefined {
  const v = getSetting(db, KEY_DISCORD_SERVER);
  return v === undefined || v === "" ? undefined : v;
}

export function setDiscordServerId(db: Db, id: string, now: Date): void {
  setSetting(db, KEY_DISCORD_SERVER, id, now);
}

/** Validates both values together and saves them only if both pass. Working days are stored in week order. */
export function saveGeneralSettings(
  db: Db,
  input: { timeZone: string; workingDays: string[] },
  now: Date,
): { ok: true } | { ok: false; errors: { timeZone?: string; workingDays?: string } } {
  const timeZone = validateTimeZone(input.timeZone);
  const workingDays = validateWorkingDays(input.workingDays);
  if (timeZone !== undefined || workingDays !== undefined) {
    return {
      ok: false,
      errors: {
        ...(timeZone === undefined ? {} : { timeZone }),
        ...(workingDays === undefined ? {} : { workingDays }),
      },
    };
  }
  const ordered = WEEKDAYS.filter((d) => input.workingDays.includes(d));
  db.transaction(() => {
    setSetting(db, KEY_TIME_ZONE, canonicalTimeZone(input.timeZone) as string, now);
    setSetting(db, KEY_WORKING_DAYS, ordered.join(","), now);
  })();
  return { ok: true };
}
