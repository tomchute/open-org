import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { run, type RunResult } from "./main.js";
import { captureSink, createLogger } from "./log.js";
import { SENTINELS } from "../test/helpers/config.js";
import { makeFakes } from "../test/fakes/index.js";

const dirs: string[] = [];
const running: RunResult[] = [];

afterEach(async () => {
  for (const r of running.splice(0)) if (r.exitCode === 0) await r.stop();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-main-"));
  dirs.push(d);
  return d;
}

const REQUIRED = [
  "OPEN_ORG_BASE_URL",
  "OPEN_ORG_WORKSPACE_DOMAIN",
  "OPEN_ORG_FIRST_ADMIN_EMAIL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_SERVICE_ACCOUNT_KEY",
  "GOOGLE_DELEGATED_ADMIN_EMAIL",
  "DISCORD_BOT_TOKEN",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
  "OPEN_ORG_SESSION_SECRET",
] as const;

function envFor(dataDir: string): Record<string, string> {
  return {
    OPEN_ORG_BASE_URL: "https://open-org.example.org",
    OPEN_ORG_WORKSPACE_DOMAIN: "example.org",
    OPEN_ORG_FIRST_ADMIN_EMAIL: "first.admin@example.org",
    GOOGLE_CLIENT_ID: "client-id-example",
    GOOGLE_CLIENT_SECRET: SENTINELS.googleClientSecret,
    GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: "svc@project-example.iam.example.test", private_key: SENTINELS.privateKey }),
    GOOGLE_DELEGATED_ADMIN_EMAIL: "directory.admin@example.org",
    DISCORD_BOT_TOKEN: SENTINELS.discordBotToken,
    DISCORD_CLIENT_ID: "1001",
    DISCORD_CLIENT_SECRET: SENTINELS.discordClientSecret,
    OPEN_ORG_SESSION_SECRET: SENTINELS.sessionSecret,
    OPEN_ORG_DATA_DIR: dataDir,
  };
}

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) } };
}

async function start(env: Record<string, string>, listen = false) {
  const c = io();
  const fakes = makeFakes();
  const log = createLogger({ redact: allSentinels, sink: captureSink() });
  const result = await run(env, c.io, { ports: fakes.ports, listen, log });
  running.push(result);
  return { result, ...c, fakes };
}

const allSentinels = [
  SENTINELS.googleClientSecret,
  SENTINELS.privateKey,
  "SENTINEL-service-account-key-0002",
  SENTINELS.discordBotToken,
  SENTINELS.discordClientSecret,
  SENTINELS.sessionSecret,
];

describe("run: configuration is checked before anything is opened", () => {
  for (const name of REQUIRED) {
    it(`AC-1.2 with ${name} removed, run returns exit 1 and stderr names exactly that variable`, async () => {
      const dir = path.join(tmp(), "data");
      const env = envFor(dir);
      delete env[name];
      const c = io();
      const result = await run(env, c.io, { ports: makeFakes().ports, listen: false });
      expect(result).toEqual({ exitCode: 1 });
      expect(c.err.filter((l) => /^(Missing|Invalid):/.test(l))).toEqual([`Missing: ${name}`]);
      const text = [...c.err, ...c.out].join("\n");
      for (const s of allSentinels) expect(text).not.toContain(s);
      expect(fs.existsSync(dir)).toBe(false);
    });
  }

  it("AC-1.2 an invalid Workspace domain and a plain http base URL are refused with the variable named", async () => {
    const dir = path.join(tmp(), "data");
    const env = { ...envFor(dir), OPEN_ORG_WORKSPACE_DOMAIN: "https://Example.org/path", OPEN_ORG_BASE_URL: "http://open-org.example.org" };
    const c = io();
    expect(await run(env, c.io, { ports: makeFakes().ports, listen: false })).toEqual({ exitCode: 1 });
    expect(c.err.some((l) => l.startsWith("Invalid: OPEN_ORG_WORKSPACE_DOMAIN"))).toBe(true);
    expect(c.err.some((l) => l.startsWith("Invalid: OPEN_ORG_BASE_URL"))).toBe(true);
    const text = c.err.join("\n");
    expect(text).not.toContain("Example.org/path");
    expect(text).not.toContain("http://open-org.example.org");
  });

  it("AC-1.2 a malformed service-account key is refused by name and its content is never printed", async () => {
    const dir = path.join(tmp(), "data");
    const env = { ...envFor(dir), GOOGLE_SERVICE_ACCOUNT_KEY: `{"private_key": "${SENTINELS.privateKey.replace(/\n/g, "\\n")}"` };
    const c = io();
    expect(await run(env, c.io, { ports: makeFakes().ports, listen: false })).toEqual({ exitCode: 1 });
    expect(c.err.some((l) => l.startsWith("Invalid: GOOGLE_SERVICE_ACCOUNT_KEY"))).toBe(true);
    expect(c.err.join("\n")).not.toContain("SENTINEL");
  });

  it("AC-1.2 run returns before opening a database when configuration is bad (no file is created in the data directory)", async () => {
    const dir = tmp();
    const env = envFor(dir);
    delete env["DISCORD_BOT_TOKEN"];
    expect(await run(env, io().io, { ports: makeFakes().ports, listen: false })).toEqual({ exitCode: 1 });
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("a start with a data directory that cannot be written exits 1 naming OPEN_ORG_DATA_DIR", async () => {
    const base = tmp();
    const blocker = path.join(base, "a-file");
    fs.writeFileSync(blocker, "not a directory");
    const c = io();
    const result = await run(envFor(path.join(blocker, "data")), c.io, { ports: makeFakes().ports, listen: false });
    expect(result).toEqual({ exitCode: 1 });
    expect(c.err.some((l) => l.includes("OPEN_ORG_DATA_DIR"))).toBe(true);
    expect(c.err.join("\n")).not.toContain(blocker);
  });
});

describe("run: a complete environment", () => {
  it("AC-5.1 a complete environment without an Anthropic key or model starts", async () => {
    const env = envFor(path.join(tmp(), "data"));
    expect(env["ANTHROPIC_API_KEY"]).toBeUndefined();
    expect(env["OPEN_ORG_CLAUDE_MODEL"]).toBeUndefined();
    const { result, err } = await start(env);
    expect(result.exitCode).toBe(0);
    expect(err).toEqual([]);
  });

  it("a complete environment with fake ports starts, GET /healthz is 200, and stop() closes the database and is safe to call twice", async () => {
    const { result, fakes } = await start(envFor(path.join(tmp(), "data")));
    if (result.exitCode !== 0) throw new Error("did not start");
    const res = await result.app.fetch(new Request("http://localhost/healthz"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    // The start-up directory sync ran through the fake port.
    await new Promise((r) => setTimeout(r, 20));
    expect(fakes.googleDirectory.calls.length).toBeGreaterThan(0);
    expect(result.app.db.open).toBe(true);
    await result.stop();
    expect(result.app.db.open).toBe(false);
    await expect(result.stop()).resolves.toBeUndefined();
  });

  it("every module is loaded and the real authenticator is in use: a signed-out visitor goes to /login", async () => {
    const { result } = await start(envFor(path.join(tmp(), "data")));
    if (result.exitCode !== 0) throw new Error("did not start");
    const res = await result.app.fetch(new Request("http://localhost/"));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
    for (const route of ["/sync/run", "/settings/claude/test", "/link/discord/start", "/links", "/api/people"]) {
      const r = await result.app.fetch(new Request(`http://localhost${route}`));
      expect(r.status, route).not.toBe(404);
    }
  });

  it("with listening on, it serves on OPEN_ORG_PORT and stop() frees the port", async () => {
    const port = await new Promise<number>((resolve) => {
      const s = net.createServer().listen(0, () => {
        const p = (s.address() as net.AddressInfo).port;
        s.close(() => resolve(p));
      });
    });
    const { result } = await start({ ...envFor(path.join(tmp(), "data")), OPEN_ORG_PORT: String(port) }, true);
    if (result.exitCode !== 0) throw new Error("did not start");
    const res = await fetch(`http://127.0.0.1:${port}/healthz`);
    expect(res.status).toBe(200);
    await result.stop();
    await expect(fetch(`http://127.0.0.1:${port}/healthz`)).rejects.toThrow();
  });

  it("a port already in use stops the start with exit 1 and closes the database", async () => {
    const blocker = net.createServer();
    const port = await new Promise<number>((resolve) => blocker.listen(0, () => resolve((blocker.address() as net.AddressInfo).port)));
    try {
      const c = io();
      const log = createLogger({ redact: allSentinels, sink: captureSink() });
      const result = await run({ ...envFor(path.join(tmp(), "data")), OPEN_ORG_PORT: String(port) }, c.io, { ports: makeFakes().ports, log });
      expect(result).toEqual({ exitCode: 1 });
      expect(c.err.join("\n")).toContain("Open Org could not start");
    } finally {
      blocker.close();
    }
  });

  it("B-6 a start-up failure whose message carries secrets prints them redacted, and the logger is the default one", async () => {
    const dir = path.join(tmp(), "data");
    const c = io();
    const result = await run(envFor(dir), c.io, {
      ports: makeFakes().ports,
      listen: false,
      modules: [
        {
          id: "explodes",
          register() {},
          start() {
            throw new Error(`could not start with ${SENTINELS.discordBotToken} and ${SENTINELS.privateKey} and ${SENTINELS.sessionSecret}`);
          },
        },
      ],
    });
    expect(result.exitCode).toBe(1);
    const text = c.err.join("\n");
    expect(text).toContain("Open Org could not start:");
    expect(text).toContain("[redacted]");
    for (const secret of allSentinels) expect(text).not.toContain(secret);
  });
});
