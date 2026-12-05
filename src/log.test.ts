import { describe, expect, it } from "vitest";
import { captureSink, createLogger } from "./log.js";

describe("logger", () => {
  it("AC-4.9 the logger replaces every secret value, in messages, fields and error text, with [redacted]", () => {
    const sink = captureSink();
    const log = createLogger({ redact: ["sk-ant-TEST-0000", "bot-token-1001"], sink });
    log.error("failed with sk-ant-TEST-0000", {
      nested: { token: "bot-token-1001", list: ["x sk-ant-TEST-0000 y"] },
      err: new Error("bad bot-token-1001"),
    });
    log.info("plain", { n: 1 });
    expect(sink.lines).toHaveLength(2);
    const first = sink.lines[0]!;
    expect(first).not.toContain("sk-ant-TEST-0000");
    expect(first).not.toContain("bot-token-1001");
    expect(first).toContain("[redacted]");
    const parsed = JSON.parse(first);
    expect(parsed.level).toBe("error");
    expect(parsed.msg).toBe("failed with [redacted]");
    expect(parsed.fields.nested.list[0]).toBe("x [redacted] y");
    expect(parsed.fields.err.message).toBe("bad [redacted]");
    expect(typeof parsed.time).toBe("string");
  });

  it("writes one JSON line with level, time, msg and fields", () => {
    const sink = captureSink();
    const log = createLogger({ redact: [], sink, now: () => new Date("2026-01-01T00:00:00Z") });
    log.warn("hello", { a: 1 });
    expect(JSON.parse(sink.lines[0]!)).toEqual({
      level: "warn",
      time: "2026-01-01T00:00:00.000Z",
      msg: "hello",
      fields: { a: 1 },
    });
  });

  it("ignores empty redact values", () => {
    const sink = captureSink();
    createLogger({ redact: [""], sink }).info("keep me");
    expect(JSON.parse(sink.lines[0]!).msg).toBe("keep me");
  });
});
