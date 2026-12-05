export type Level = "info" | "warn" | "error";
export type Fields = Record<string, unknown>;

export interface Sink {
  write(level: Level, line: string): void;
}

export interface Logger {
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
}

const REDACTED = "[redacted]";

export const defaultSink: Sink = {
  write(level, line) {
    (level === "info" ? process.stdout : process.stderr).write(line + "\n");
  },
};

/** A sink for tests: `lines` collects every written line. */
export function captureSink(): Sink & { lines: string[] } {
  const lines: string[] = [];
  return {
    lines,
    write(_level, line) {
      lines.push(line);
    },
  };
}

/** Replaces every given secret value in a piece of text. Longest values first, so a secret that contains another goes whole. */
export function makeRedactor(values: string[]): (s: string) => string {
  // Longest first so a secret that contains another is replaced whole.
  const list = values.filter((v) => v !== "").sort((a, b) => b.length - a.length);
  return (s) => {
    let out = s;
    for (const v of list) out = out.split(v).join(REDACTED);
    return out;
  };
}

function clean(value: unknown, redact: (s: string) => string, seen: WeakSet<object>): unknown {
  if (typeof value === "string") return redact(value);
  if (value instanceof Error) {
    return {
      name: redact(value.name),
      message: redact(value.message),
      ...(value.stack ? { stack: redact(value.stack) } : {}),
    };
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return "[circular]";
    seen.add(value);
    return value.map((v) => clean(v, redact, seen));
  }
  if (value !== null && typeof value === "object") {
    if (seen.has(value)) return "[circular]";
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[redact(k)] = clean(v, redact, seen);
    return out;
  }
  if (typeof value === "bigint") return value.toString();
  return value;
}

export function createLogger(opts: { redact: string[]; sink?: Sink; now?: () => Date }): Logger {
  const redact = makeRedactor(opts.redact);
  const sink = opts.sink ?? defaultSink;
  const now = opts.now ?? (() => new Date());
  const emit = (level: Level, msg: string, fields?: Fields): void => {
    const entry = {
      level,
      time: now().toISOString(),
      msg: redact(msg),
      fields: clean(fields ?? {}, redact, new WeakSet()),
    };
    sink.write(level, redact(JSON.stringify(entry)));
  };
  return {
    info: (msg, fields) => emit("info", msg, fields),
    warn: (msg, fields) => emit("warn", msg, fields),
    error: (msg, fields) => emit("error", msg, fields),
  };
}
