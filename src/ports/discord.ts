export type DmFailure = "dm_closed" | "missing_permission" | "invalid_token" | "unreachable" | "unknown";

/** Why the bot could not connect to Discord's gateway at start-up. Plain reasons only; never the library's text. */
export type GatewayStart = { ok: true } | { ok: false; reason: "invalid_token" | "unreachable" | "unknown" };

export interface DiscordPort {
  /**
   * Connects the bot to Discord once, with the Guilds intent only, and keeps the connection. Discord is believed to
   * need this before a bot may send any message (A-4; unverified, see the adapter). Never throws: a failure is
   * returned. Safe to call again: it connects only if not already connected.
   */
  start(): Promise<GatewayStart>;
  /** Closes the connection. Safe to call when never started, and twice. */
  stop(): Promise<void>;
  /** Scope `identify` only. */
  authorizeUrl(p: { state: string; redirectUri: string }): string;
  exchangeIdentity(p: { code: string; redirectUri: string }): Promise<{ id: string; username: string }>;
  isGuildMember(guildId: string, userId: string): Promise<boolean>;
  botInGuild(guildId: string): Promise<boolean>;
  checkConnection(
    guildId?: string,
  ): Promise<{ ok: true } | { ok: false; reason: "invalid_token" | "guild_unreachable" | "unreachable" }>;
  sendDirectMessage(userId: string, text: string): Promise<{ ok: true } | { ok: false; reason: DmFailure }>;
}
