import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { captureSink, createLogger } from "../../src/log.js";
import { run, type RunResult } from "../../src/main.js";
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
