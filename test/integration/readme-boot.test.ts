import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { captureSink, createLogger } from "../../src/log.js";
import { run, type RunResult } from "../../src/main.js";
import type { GatewayClientLike } from "../../src/adapters/discord/index.js";
import { makeFakes } from "../fakes/index.js";

const root = path.resolve(import.meta.dirname, "..", "..");
const dirs: string[] = [];
const running: RunResult[] = [];

afterEach(async () => {
  for (const r of running.splice(0)) if (r.exitCode === 0) await r.stop();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** The simple NAME=value lines of an environment file; comments and blank lines are skipped. */
function parseEnvFile(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    const eq = line.indexOf("=");
    env[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return env;
}

const PLACEHOLDER_KEY = JSON.stringify({ type: "service_account", client_email: "open-org@example-project.iam.example.test", private_key: "placeholder" });

async function extractor(): Promise<{ extractInstallCommands(markdown: string): string[] }> {
  return (await import(pathToFileURL(path.join(root, "scripts", "extract-readme-install.mjs")).href)) as {
    extractInstallCommands(markdown: string): string[];
  };
}

describe("the install environment template", () => {
  it("AC-1.1 the environment template from the README boots the service: healthz 200, signed-out / redirects 302 to /login, /login returns 200 with a Sign in with Google control", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-boot-"));
    dirs.push(dir);
    const env = parseEnvFile(fs.readFileSync(path.join(root, ".env.example"), "utf8"));

    // Any secret the template gives as a file path gets a placeholder file.
    for (const [name, value] of Object.entries(env)) {
      if (!name.endsWith("_FILE")) continue;
      const file = path.join(dir, name.toLowerCase());
      fs.writeFileSync(file, name.startsWith("GOOGLE_SERVICE_ACCOUNT_KEY") ? PLACEHOLDER_KEY : `placeholder-${value.length}`);
      env[name] = file;
    }
    env["OPEN_ORG_DATA_DIR"] = path.join(dir, "data");

    const out: string[] = [];
    const err: string[] = [];
    const result = await run(env, { out: (l) => out.push(l), err: (l) => err.push(l) }, { ports: makeFakes().ports, listen: false, log: createLogger({ redact: [], sink: captureSink() }) });
    running.push(result);
    expect(err).toEqual([]);
    if (result.exitCode !== 0) throw new Error("the template did not start");

    const base = new URL(env["OPEN_ORG_BASE_URL"] as string).origin;
    const health = await result.app.fetch(new Request(`${base}/healthz`));
    expect(health.status).toBe(200);

    const home = await result.app.fetch(new Request(`${base}/`));
    expect(home.status).toBe(302);
    expect(home.headers.get("location")).toBe("/login");

    const login = await result.app.fetch(new Request(`${base}/login`));
    expect(login.status).toBe(200);
    expect(await login.text()).toContain("Sign in with Google");
  });
});

describe("the real adapter wiring of main.ts", () => {
  it("B-5 start-up with the real adapter factories, built from the environment template, completes; the first sync fails cleanly offline; the sign-in redirect and bot login carry the configured values", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-wiring-"));
    dirs.push(dir);
    const env = parseEnvFile(fs.readFileSync(path.join(root, ".env.example"), "utf8"));
    for (const [name] of Object.entries(env)) {
      if (!name.endsWith("_FILE")) continue;
      const file = path.join(dir, name.toLowerCase());
      fs.writeFileSync(file, name.startsWith("GOOGLE_SERVICE_ACCOUNT_KEY") ? PLACEHOLDER_KEY : "placeholder-secret-value-0123456789abcdef");
      env[name] = file;
    }
    env["OPEN_ORG_DATA_DIR"] = path.join(dir, "data");

    // Everything that would leave the machine is replaced: no call can reach Google, Discord or Anthropic.
    const logins: string[] = [];
    const client: GatewayClientLike = {
      login: (token) => {
        logins.push(token);
        return Promise.resolve("ok");
      },
      destroy: () => undefined,
    };
    const refused = (): never => {
      throw new Error("no network in this test");
    };
    const out: string[] = [];
    const err: string[] = [];
    // No `ports` option: this is the branch the container runs.
    const result = await run(env, { out: (l) => out.push(l), err: (l) => err.push(l) }, {
      listen: false,
      log: createLogger({ redact: [], sink: captureSink() }),
      adapters: {
        googleDirectory: { jwt: { getAccessToken: () => Promise.reject(new Error("offline")) }, fetch: refused as unknown as typeof fetch },
        googleSignIn: { certs: () => Promise.reject(new Error("offline")) },
        discord: { createClient: () => client, fetch: refused as unknown as typeof fetch },
      },
    });
    running.push(result);
    expect(err).toEqual([]);
    if (result.exitCode !== 0) throw new Error("did not start");

    const base = new URL(env["OPEN_ORG_BASE_URL"] as string).origin;
    expect((await result.app.fetch(new Request(`${base}/healthz`))).status).toBe(200);
    const login = await result.app.fetch(new Request(`${base}/login`));
    expect(login.status).toBe(200);

    // The sign-in port was built with this install's client ID.
    const start = await result.app.fetch(new Request(`${base}/auth/google/start`));
    expect(start.status).toBe(302);
    const to = new URL(start.headers.get("location") as string);
    expect(to.origin).toBe("https://accounts.google.com");
    expect(to.searchParams.get("client_id")).toBe(env["GOOGLE_CLIENT_ID"]);
    expect(to.searchParams.get("redirect_uri")).toBe(`${base}/auth/google/callback`);

    // The start-up sync ran through the real directory adapter and failed cleanly; the app is still up.
    const job = async () => result.app.db.prepare("SELECT last_status, last_message FROM job_runs WHERE job = 'directory-sync'").get() as { last_status: string; last_message: string } | undefined;
    for (let i = 0; i < 100 && (await job())?.last_status !== "failed"; i++) await new Promise((r) => setTimeout(r, 20));
    expect(await job()).toEqual({ last_status: "failed", last_message: "Google returned an unexpected answer." });

    // The Discord adapter was built with the bot token from the environment and logged in once at start-up.
    for (let i = 0; i < 100 && logins.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(logins).toEqual([env["DISCORD_BOT_TOKEN"]]);
    expect((await result.app.fetch(new Request(`${base}/healthz`))).status).toBe(200);
  });
});

describe("the install command extractor", () => {
  it("the install command extractor returns only commands inside the Install section", async () => {
    const { extractInstallCommands } = await extractor();
    const markdown = [
      "# Title",
      "```bash",
      "echo before-install",
      "```",
      "## Install",
      "Intro text.",
      "### Step one",
      "```bash",
      "# a comment",
      "docker build -t open-org .",
      "",
      "cp .env.example .env",
      "```",
      "```sh",
      "echo not-run-by-the-smoke-script",
      "```",
      "```text",
      "echo plain-text",
      "```",
      "### Step two",
      "```bash",
      "docker run open-org",
      "```",
      "## Backup and restore",
      "```bash",
      "echo after-install",
      "```",
    ].join("\n");
    expect(extractInstallCommands(markdown)).toEqual(["docker build -t open-org .", "cp .env.example .env", "docker run open-org"]);
  });

  it("on the real README it returns the commands that build and start the container", async () => {
    const { extractInstallCommands } = await extractor();
    const commands = extractInstallCommands(fs.readFileSync(path.join(root, "README.md"), "utf8"));
    expect(commands.length).toBeGreaterThan(0);
    expect(commands).toContain("docker build -t open-org .");
    expect(commands.some((c) => c.startsWith("docker run ") && c.includes("--env-file .env") && c.includes("-v open-org-data:/data"))).toBe(true);
    // The commands that need a real file or secret are not in the scripted list.
    expect(commands.some((c) => c.includes("service-account"))).toBe(false);
  });
});
