import type { DiscordPort, DmFailure, GatewayStart } from "../../src/ports/discord.js";

type Connection = Awaited<ReturnType<DiscordPort["checkConnection"]>>;

export class FakeDiscord implements DiscordPort {
  readonly calls: { method: string; args: unknown[] }[] = [];
  /** Every direct message sent successfully or not, in order. */
  readonly directMessages: { userId: string; text: string }[] = [];
  private identities = new Map<string, { id: string; username: string }>();
  private members = new Map<string, Set<string>>();
  private botGuilds = new Set<string>();
  private connection: Connection = { ok: true };
  private dmFailure: DmFailure | undefined;

  private gateway: GatewayStart = { ok: true };
  /** How many times the bot was started and stopped (kept out of `calls`, which records what a request caused). */
  starts = 0;
  stops = 0;

  setGateway(result: GatewayStart): void {
    this.gateway = result;
  }

  start(): Promise<GatewayStart> {
    this.starts++;
    return Promise.resolve(this.gateway);
  }

  stop(): Promise<void> {
    this.stops++;
    return Promise.resolve();
  }

  setIdentity(code: string, identity: { id: string; username: string }): void {
    this.identities.set(code, { ...identity });
  }
  setMembers(guildId: string, ids: string[]): void {
    this.members.set(guildId, new Set(ids));
  }
  setBotGuilds(ids: string[]): void {
    this.botGuilds = new Set(ids);
  }
  setConnection(result: Connection): void {
    this.connection = result;
  }
  failDmWith(reason: DmFailure | undefined): void {
    this.dmFailure = reason;
  }

  authorizeUrl(p: { state: string; redirectUri: string }): string {
    this.calls.push({ method: "authorizeUrl", args: [p] });
    const q = new URLSearchParams({ state: p.state, scope: "identify", redirect_uri: p.redirectUri });
    return `https://discord.example.test/oauth2/authorize?${q.toString()}`;
  }

  exchangeIdentity(p: { code: string; redirectUri: string }): Promise<{ id: string; username: string }> {
    this.calls.push({ method: "exchangeIdentity", args: [p] });
    const identity = this.identities.get(p.code);
    return identity ? Promise.resolve({ ...identity }) : Promise.reject(new Error("unknown code"));
  }

  isGuildMember(guildId: string, userId: string): Promise<boolean> {
    this.calls.push({ method: "isGuildMember", args: [guildId, userId] });
    return Promise.resolve(this.members.get(guildId)?.has(userId) ?? false);
  }

  botInGuild(guildId: string): Promise<boolean> {
    this.calls.push({ method: "botInGuild", args: [guildId] });
    return Promise.resolve(this.botGuilds.has(guildId));
  }

  checkConnection(guildId?: string): Promise<Connection> {
    this.calls.push({ method: "checkConnection", args: [guildId] });
    return Promise.resolve(this.connection);
  }

  sendDirectMessage(userId: string, text: string): Promise<{ ok: true } | { ok: false; reason: DmFailure }> {
    this.calls.push({ method: "sendDirectMessage", args: [userId, text] });
    this.directMessages.push({ userId, text });
    return Promise.resolve(this.dmFailure ? { ok: false, reason: this.dmFailure } : { ok: true });
  }
}
