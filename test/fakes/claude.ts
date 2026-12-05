import type { ClaudeFailure, ClaudePort } from "../../src/ports/claude.js";

type Result = { ok: true } | { ok: false; reason: ClaudeFailure };

export class FakeClaude implements ClaudePort {
  readonly calls: { method: "testKey"; args: unknown[] }[] = [];
  private result: Result = { ok: true };

  respondWith(result: Result): void {
    this.result = result;
  }

  testKey(p: { apiKey: string; model: string }): Promise<Result> {
    this.calls.push({ method: "testKey", args: [{ apiKey: p.apiKey, model: p.model }] });
    return Promise.resolve(this.result);
  }
}
