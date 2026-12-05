import type { Config } from "../../config/index.js";
import type { Db } from "../../db/connection.js";

export interface SecretStatus {
  name: string;
  label: string;
  present: boolean;
}

/** Presence only. A value is never returned from this module. */
export function secretStatuses(config: Config): SecretStatus[] {
  const has = (v: string | undefined): boolean => typeof v === "string" && v !== "";
  const keyJson = config.google.serviceAccountKey;
  return [
    { name: "GOOGLE_SERVICE_ACCOUNT_KEY", label: "Google service account key", present: has(keyJson.private_key) },
    { name: "DISCORD_BOT_TOKEN", label: "Discord bot token", present: has(config.discord.botToken) },
    { name: "DISCORD_CLIENT_SECRET", label: "Discord client secret", present: has(config.discord.clientSecret) },
    { name: "GOOGLE_CLIENT_SECRET", label: "Google client secret", present: has(config.google.clientSecret) },
    { name: "ANTHROPIC_API_KEY", label: "Claude (Anthropic) key", present: has(config.anthropic.apiKey) },
    { name: "OPEN_ORG_SESSION_SECRET", label: "Session secret", present: has(config.sessionSecret) },
  ];
}

export interface LastResult {
  service: "google" | "discord" | "claude";
  text: string;
}

/** The last stored result per service, from the database only. Never calls a service. */
export function lastResults(db: Db): Record<LastResult["service"], string> {
  const out = { google: "Not checked yet", discord: "Not checked yet", claude: "Not checked yet" };
  const job = db.prepare("SELECT last_attempt_at, last_status, last_message FROM job_runs WHERE job = 'directory-sync'").get() as
    | { last_attempt_at: string | null; last_status: string | null; last_message: string | null }
    | undefined;
  if (job?.last_attempt_at) {
    out.google = `${job.last_status === "ok" ? "Synced" : "Failed"} at ${job.last_attempt_at}${
      job.last_status === "ok" ? "" : job.last_message ? `: ${job.last_message}` : ""
    }`;
  }
  const checks = db.prepare("SELECT kind, state, reason, checked_at FROM status_checks WHERE kind IN ('discord', 'claude')").all() as {
    kind: "discord" | "claude";
    state: string;
    reason: string | null;
    checked_at: string;
  }[];
  for (const c of checks) out[c.kind] = `${c.reason ?? c.state} (${c.checked_at})`;
  return out;
}
