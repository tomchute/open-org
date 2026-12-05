export type DmFailure = "dm_closed" | "missing_permission" | "invalid_token" | "unreachable" | "unknown";

export interface DiscordPort {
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
