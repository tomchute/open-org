import type { Db } from "../../db/connection.js";
import type { Clock } from "../../ports/clock.js";
import type { Ports } from "../../ports/index.js";
import { getDiscordServerId } from "../settings/settings.js";

export interface DiscordStatus {
  state: "connected" | "not_set_up" | "problem";
  message: string;
  checkedAt: string | null;
}

export const DISCORD_STATUS_MESSAGES = {
  notSet: "No Discord server set",
  connected: "Connected",
  notChecked: "Not checked yet",
  invalid_token: "Discord rejected the bot token",
  guild_unreachable: "The bot cannot reach the configured server; check it has been added",
  unreachable: "Cannot reach Discord from this server",
  gateway_unknown: "Open Org could not connect the bot to Discord; use Check now to try again",
} as const;

const KIND = "discord";

function store(db: Db, status: DiscordStatus & { checkedAt: string }): void {
  db.prepare(
    `INSERT INTO status_checks (kind, state, reason, checked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(kind) DO UPDATE SET state = excluded.state, reason = excluded.reason, checked_at = excluded.checked_at`,
  ).run(KIND, status.state, status.message, status.checkedAt);
}

/** Checks the bot and the configured server, stores the result in `status_checks` and returns it. One attempt. */
export async function checkDiscord(deps: {
  db: Db;
  ports: Pick<Ports, "discord">;
  clock: Clock;
}): Promise<DiscordStatus & { checkedAt: string }> {
  const { db, ports, clock } = deps;
  const checkedAt = clock.now().toISOString();
  const serverId = getDiscordServerId(db);
  let status: DiscordStatus & { checkedAt: string };
  if (serverId === undefined) {
    status = { state: "not_set_up", message: DISCORD_STATUS_MESSAGES.notSet, checkedAt };
  } else {
    let result: Awaited<ReturnType<Ports["discord"]["checkConnection"]>>;
    try {
      result = await ports.discord.checkConnection(serverId);
    } catch {
      result = { ok: false, reason: "unreachable" };
    }
    status = result.ok
      ? { state: "connected", message: DISCORD_STATUS_MESSAGES.connected, checkedAt }
      : { state: "problem", message: DISCORD_STATUS_MESSAGES[result.reason], checkedAt };
  }
  store(db, status);
  return status;
}

/** The last stored check; never calls Discord. */
export function getDiscordStatus(db: Db): DiscordStatus {
  const row = db.prepare("SELECT state, reason, checked_at FROM status_checks WHERE kind = ?").get(KIND) as
    | { state: DiscordStatus["state"]; reason: string | null; checked_at: string }
    | undefined;
  if (!row) return { state: "not_set_up", message: DISCORD_STATUS_MESSAGES.notChecked, checkedAt: null };
  return { state: row.state, message: row.reason ?? "", checkedAt: row.checked_at };
}

/**
 * Records that the bot could not connect at start-up, with a plain reason, in the same row "Check now" writes.
 * A later successful check replaces it.
 */
export function recordGatewayFailure(deps: { db: Db; clock: Clock }, reason: "invalid_token" | "unreachable" | "unknown"): void {
  const message = reason === "unknown" ? DISCORD_STATUS_MESSAGES.gateway_unknown : DISCORD_STATUS_MESSAGES[reason];
  store(deps.db, { state: "problem", message, checkedAt: deps.clock.now().toISOString() });
}
