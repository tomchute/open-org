export type ClaudeFailure = "invalid_key" | "rate_limited" | "overloaded" | "unreachable" | "unknown";

/** One provider, by decision D-10. */
export const CLAUDE_PROVIDERS = ["anthropic"] as const;

export interface ClaudePort {
  testKey(p: { apiKey: string; model: string }): Promise<{ ok: true } | { ok: false; reason: ClaudeFailure }>;
}
