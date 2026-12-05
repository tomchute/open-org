import Anthropic, { APIConnectionError, APIError } from "@anthropic-ai/sdk";
import type { ClaudeFailure, ClaudePort } from "../../ports/claude.js";

const ANTHROPIC_API_ORIGIN = "https://api.anthropic.com";

export interface AnthropicPortOptions {
  /** Override the API origin (tests point this at a loopback server). */
  baseURL?: string;
  /** Request timeout in milliseconds. Default 15 seconds. */
  timeoutMs?: number;
}

/** Maps an SDK failure to a fixed reason. The SDK's message is never passed on: it could echo request details. */
export function classifyFailure(err: unknown): ClaudeFailure {
  if (err instanceof APIConnectionError) return "unreachable"; // includes timeouts
  if (err instanceof APIError) {
    const status = err.status;
    if (status === 401 || status === 403) return "invalid_key";
    if (status === 429) return "rate_limited";
    if (status !== undefined && (status === 529 || status >= 500)) return "overloaded";
  }
  return "unknown";
}

/** The real Claude port. One provider only (D-10); the model comes from the caller, never from here (D-20). */
export function createAnthropicPort(opts: AnthropicPortOptions = {}): ClaudePort {
  const timeout = opts.timeoutMs ?? 15_000;
  return {
    async testKey({ apiKey, model }) {
      // A new client per call so the key is not retained. No retries: one press is one request.
      const client = new Anthropic({
        apiKey,
        maxRetries: 0,
        timeout,
        // Always explicit: left out, the SDK would read ANTHROPIC_BASE_URL and send the organisation's key to it (A-10).
        baseURL: opts.baseURL ?? ANTHROPIC_API_ORIGIN,
      });
      try {
        await client.messages.create({ model, max_tokens: 1, messages: [{ role: "user", content: "Hi" }] });
        return { ok: true };
      } catch (err) {
        return { ok: false, reason: classifyFailure(err) };
      }
    },
  };
}
