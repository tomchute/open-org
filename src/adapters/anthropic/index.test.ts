import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAUDE_PROVIDERS } from "../../ports/claude.js";
import { createAnthropicPort } from "./index.js";

const KEY = "sk-ant-TEST-0000";
const MODEL = "model-example-0";

interface Seen {
  authorization: string | undefined;
  xApiKey: string | undefined;
  body: string;
}

/** The credential as the SDK sent it, whichever header carried it. */
function credentialOf(h: http.IncomingHttpHeaders): string | undefined {
  const x = h["x-api-key"];
  if (typeof x === "string") return x;
  const a = h.authorization;
  return typeof a === "string" ? a.replace(/^Bearer /, "") : undefined;
}

let server: http.Server;
let baseURL: string;
let seen: Seen[];
let behaviour: "200" | "401" | "403" | "429" | "529" | "500" | "404" | "close" | "hang";

beforeEach(async () => {
  seen = [];
  behaviour = "200";
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen.push({ authorization: req.headers.authorization, xApiKey: req.headers["x-api-key"] as string | undefined, body: Buffer.concat(chunks).toString("utf8") });
      if (behaviour === "close") return req.socket.destroy();
      if (behaviour === "hang") return;
      const status = Number(behaviour);
      res.writeHead(status, { "content-type": "application/json" });
      if (status === 200) {
        res.end(
          JSON.stringify({
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: MODEL,
            content: [{ type: "text", text: "H" }],
            stop_reason: "max_tokens",
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
        );
      } else {
        res.end(JSON.stringify({ type: "error", error: { type: "x", message: `echo ${credentialOf(req.headers) ?? ""}` } }));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

describe("anthropic adapter", () => {
  it("AC-5.2 the call carries exactly the configured key and makes one request", async () => {
    const r = await createAnthropicPort({ baseURL }).testKey({ apiKey: KEY, model: MODEL });
    expect(r).toEqual({ ok: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.authorization).toBe(`Bearer ${KEY}`);
  });

  it("A-10 the key goes as the installed SDK 1.17 sends an apiKey: Authorization Bearer and no x-api-key. An SDK upgrade that changes this fails here", async () => {
    await createAnthropicPort({ baseURL }).testKey({ apiKey: KEY, model: MODEL });
    expect(seen[0]!.authorization).toBe(`Bearer ${KEY}`);
    expect(seen[0]!.xApiKey).toBeUndefined();
  });

  it("A-10 an ANTHROPIC_AUTH_TOKEN or ANTHROPIC_API_KEY in the environment never replaces the key passed in", async () => {
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "env-auth-token-must-not-be-used");
    vi.stubEnv("ANTHROPIC_API_KEY", "env-api-key-must-not-be-used");
    await createAnthropicPort({ baseURL }).testKey({ apiKey: KEY, model: MODEL });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.stringify(seen[0])).not.toContain("must-not-be-used");
  });

  it("A-10 without a baseURL option the request goes to api.anthropic.com even when ANTHROPIC_BASE_URL points elsewhere", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", baseURL);
    const urls: string[] = [];
    vi.stubGlobal("fetch", (input: unknown) => {
      urls.push(input instanceof Request ? input.url : String(input));
      return Promise.reject(new TypeError("fetch failed"));
    });
    const r = await createAnthropicPort().testKey({ apiKey: KEY, model: MODEL });
    expect(r).toEqual({ ok: false, reason: "unreachable" });
    expect(seen).toHaveLength(0);
    expect(urls).toHaveLength(1);
    expect(new URL(urls[0]!).origin).toBe("https://api.anthropic.com");
  });

  it("AC-5.8 the request body names exactly the model passed in", async () => {
    await createAnthropicPort({ baseURL }).testKey({ apiKey: KEY, model: "some-other-model-9" });
    const body = JSON.parse(seen[0]!.body) as Record<string, unknown>;
    expect(body.model).toBe("some-other-model-9");
    expect(body.max_tokens).toBe(1);
    expect(body).not.toHaveProperty("temperature");
  });

  it("AC-5.4 401 and 403 map to invalid_key, 429 to rate_limited, 529 to overloaded, a closed socket to unreachable", async () => {
    const port = createAnthropicPort({ baseURL });
    const run = async (b: typeof behaviour) => {
      behaviour = b;
      seen = [];
      const r = await port.testKey({ apiKey: KEY, model: MODEL });
      expect(seen).toHaveLength(1); // no retries
      return r;
    };
    expect(await run("401")).toEqual({ ok: false, reason: "invalid_key" });
    expect(await run("403")).toEqual({ ok: false, reason: "invalid_key" });
    expect(await run("429")).toEqual({ ok: false, reason: "rate_limited" });
    expect(await run("529")).toEqual({ ok: false, reason: "overloaded" });
    expect(await run("500")).toEqual({ ok: false, reason: "overloaded" });
    expect(await run("404")).toEqual({ ok: false, reason: "unknown" });
    expect(await run("close")).toEqual({ ok: false, reason: "unreachable" });
  });

  it("a timeout maps to unreachable", async () => {
    behaviour = "hang";
    const r = await createAnthropicPort({ baseURL, timeoutMs: 100 }).testKey({ apiKey: KEY, model: MODEL });
    expect(r).toEqual({ ok: false, reason: "unreachable" });
  });

  it("no returned reason contains the key", async () => {
    for (const b of ["401", "403", "429", "529", "404", "close"] as const) {
      behaviour = b;
      const r = await createAnthropicPort({ baseURL }).testKey({ apiKey: KEY, model: MODEL });
      expect(JSON.stringify(r)).not.toContain(KEY);
      expect(JSON.stringify(r)).not.toContain(MODEL);
    }
  });

  it("AC-5.7 CLAUDE_PROVIDERS lists exactly one provider and the adapter has no provider option", () => {
    expect([...CLAUDE_PROVIDERS]).toEqual(["anthropic"]);
    // createAnthropicPort's options type has only baseURL and timeoutMs; extra keys are a type error.
    // @ts-expect-error no provider option exists
    createAnthropicPort({ provider: "other" });
  });
});
