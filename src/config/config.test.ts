import { describe, expect, it } from "vitest";
import { loadConfig, placeholderVariables, secretValues } from "./index.js";
import { SECRET_NAMES } from "./secrets.js";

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
];

const KEY_JSON = JSON.stringify({ client_email: "svc@example.org", private_key: "SENTINEL-PRIVATE-KEY" });

function goodEnv(): Record<string, string> {
  return {
    OPEN_ORG_BASE_URL: "https://open-org.example.org",
    OPEN_ORG_WORKSPACE_DOMAIN: "example.org",
    OPEN_ORG_FIRST_ADMIN_EMAIL: "Admin@Example.org",
    GOOGLE_CLIENT_ID: "client-1001",
    GOOGLE_CLIENT_SECRET: "SENTINEL-GOOGLE-SECRET",
    GOOGLE_SERVICE_ACCOUNT_KEY: KEY_JSON,
    GOOGLE_DELEGATED_ADMIN_EMAIL: "admin@example.org",
    DISCORD_BOT_TOKEN: "SENTINEL-BOT-TOKEN",
    DISCORD_CLIENT_ID: "1001",
    DISCORD_CLIENT_SECRET: "SENTINEL-DISCORD-SECRET",
    OPEN_ORG_SESSION_SECRET: "SENTINEL-SESSION-SECRET-0123456789",
  };
}

const noFiles = () => {
  throw new Error("no files");
};

describe("loadConfig", () => {
  it("AC-1.2 names every missing required variable and no secret value", () => {
    const empty = loadConfig({}, noFiles);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect([...empty.missing].sort()).toEqual([...REQUIRED].sort());

    const env = goodEnv();
    delete env.DISCORD_CLIENT_ID;
    const partial = loadConfig(env, noFiles);
    expect(partial.ok).toBe(false);
    if (!partial.ok) expect(partial.missing).toEqual(["DISCORD_CLIENT_ID"]);
    const text = JSON.stringify(partial);
    for (const v of Object.values(env).filter((x) => x.startsWith("SENTINEL"))) expect(text).not.toContain(v);
    expect(text).not.toContain("SENTINEL");
  });

  it("AC-1.2 refuses an invalid domain and a non-https base URL", () => {
    const env = { ...goodEnv(), OPEN_ORG_WORKSPACE_DOMAIN: "https://example.org/x", OPEN_ORG_BASE_URL: "http://example.org" };
    const r = loadConfig(env, noFiles);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const names = r.invalid.map((i) => i.name);
      expect(names).toContain("OPEN_ORG_WORKSPACE_DOMAIN");
      expect(names).toContain("OPEN_ORG_BASE_URL");
    }
    const local = loadConfig({ ...goodEnv(), OPEN_ORG_BASE_URL: "http://localhost:3000" }, noFiles);
    expect(local.ok).toBe(true);
  });

  it("AC-1.2 refuses a first admin outside the domain, a bad service key and a short sync interval", () => {
    const r = loadConfig(
      {
        ...goodEnv(),
        OPEN_ORG_FIRST_ADMIN_EMAIL: "a@example.com",
        GOOGLE_SERVICE_ACCOUNT_KEY: "{\"client_email\":1}",
        OPEN_ORG_SYNC_INTERVAL_MINUTES: "0",
      },
      noFiles,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.invalid.map((i) => i.name).sort()).toEqual(
        ["GOOGLE_SERVICE_ACCOUNT_KEY", "OPEN_ORG_FIRST_ADMIN_EMAIL", "OPEN_ORG_SYNC_INTERVAL_MINUTES"].sort(),
      );
    }
  });

  it("A-5 / B-2 a sync interval outside 5 to 1440 minutes is refused by variable name, because Node turns a delay over 24.8 days into 1 ms", () => {
    for (const bad of ["0", "4", "1441", "36000", "50000", "9007199254740991", "abc", "1.5"]) {
      const r = loadConfig({ ...goodEnv(), OPEN_ORG_SYNC_INTERVAL_MINUTES: bad }, noFiles);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) {
        const found = r.invalid.find((i) => i.name === "OPEN_ORG_SYNC_INTERVAL_MINUTES");
        expect(found, bad).toBeDefined();
        if (/^\d+$/.test(bad)) expect(found?.reason).toBe("must be between 5 and 1440");
      }
    }
    for (const good of ["5", "60", "1440"]) {
      const r = loadConfig({ ...goodEnv(), OPEN_ORG_SYNC_INTERVAL_MINUTES: good }, noFiles);
      expect(r.ok, good).toBe(true);
      if (r.ok) expect(r.config.syncIntervalMinutes).toBe(Number(good));
    }
  });

  it("AC-1.2 reads a secret from its _FILE path", () => {
    const env = goodEnv() as Record<string, string | undefined>;
    delete env.DISCORD_BOT_TOKEN;
    env.DISCORD_BOT_TOKEN_FILE = "/run/secrets/bot";
    const r = loadConfig(env, (p) => (p === "/run/secrets/bot" ? "file-token-1001\n" : noFiles()));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.config.discord.botToken).toBe("file-token-1001");
  });

  it("AC-1.2 an unreadable _FILE path is reported by variable name only", () => {
    const env = goodEnv() as Record<string, string | undefined>;
    delete env.DISCORD_BOT_TOKEN;
    env.DISCORD_BOT_TOKEN_FILE = "/nope";
    const r = loadConfig(env, noFiles);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.invalid).toEqual([{ name: "DISCORD_BOT_TOKEN", reason: "DISCORD_BOT_TOKEN_FILE could not be read" }]);
  });

  it("AC-1.2 the variable wins when both it and the _FILE form are set", () => {
    const env = { ...goodEnv(), DISCORD_BOT_TOKEN_FILE: "/x" };
    const r = loadConfig(env, () => "other");
    expect(r.ok && r.config.discord.botToken).toBe("SENTINEL-BOT-TOKEN");
  });

  it("AC-5.2 supplies the Anthropic key as a variable and as a file", () => {
    const viaVar = loadConfig({ ...goodEnv(), ANTHROPIC_API_KEY: "sk-ant-TEST-0000" }, noFiles);
    expect(viaVar.ok && viaVar.config.anthropic.apiKey).toBe("sk-ant-TEST-0000");
    const viaFile = loadConfig({ ...goodEnv(), ANTHROPIC_API_KEY_FILE: "/k" }, () => "sk-ant-TEST-0000\n");
    expect(viaFile.ok && viaFile.config.anthropic.apiKey).toBe("sk-ant-TEST-0000");
    const none = loadConfig(goodEnv(), noFiles);
    expect(none.ok && none.config.anthropic.apiKey).toBeUndefined();
  });

  it("AC-5.8 loads no default model", () => {
    const unset = loadConfig(goodEnv(), noFiles);
    expect(unset.ok && unset.config.anthropic.model).toBeUndefined();
    const set = loadConfig({ ...goodEnv(), OPEN_ORG_CLAUDE_MODEL: "model-x" }, noFiles);
    expect(set.ok && set.config.anthropic.model).toBe("model-x");
  });

  it("applies defaults and lower-cases the domain and first admin", () => {
    const r = loadConfig(goodEnv(), noFiles);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.port).toBe(3000);
      expect(r.config.dataDir).toBe("/data");
      expect(r.config.syncIntervalMinutes).toBe(60);
      expect(r.config.firstAdminEmail).toBe("admin@example.org");
      expect(r.config.baseUrl).toBe("https://open-org.example.org");
    }
  });

  it("secretValues lists every secret and SECRET_NAMES has the six names", () => {
    expect(SECRET_NAMES).toHaveLength(6);
    const r = loadConfig({ ...goodEnv(), ANTHROPIC_API_KEY: "sk-ant-TEST-0000" }, noFiles);
    if (!r.ok) throw new Error("expected ok");
    const values = secretValues(r.config);
    for (const s of ["SENTINEL-GOOGLE-SECRET", "SENTINEL-BOT-TOKEN", "SENTINEL-DISCORD-SECRET", "SENTINEL-SESSION-SECRET-0123456789", "sk-ant-TEST-0000", "SENTINEL-PRIVATE-KEY"]) {
      expect(values).toContain(s);
    }
  });

  it("A-8 a session secret shorter than 32 characters is refused by variable name, without echoing it", () => {
    for (const short of ["x", "a-short-secret", "x".repeat(31)]) {
      const r = loadConfig({ ...goodEnv(), OPEN_ORG_SESSION_SECRET: short }, noFiles);
      expect(r.ok, short).toBe(false);
      if (!r.ok) {
        expect(r.invalid).toEqual([{ name: "OPEN_ORG_SESSION_SECRET", reason: "must be at least 32 characters (make one with: openssl rand -hex 32)" }]);
        expect(JSON.stringify(r)).not.toContain(short === "x" ? "xx" : short);
      }
    }
    expect(loadConfig({ ...goodEnv(), OPEN_ORG_SESSION_SECRET: "x".repeat(32) }, noFiles).ok).toBe(true);
  });

  it("A-8 secretValues also lists the forms a secret can take on the wire: the key's raw text, its JSON-escaped private key, the Basic-auth pairs and URL-encoded values", () => {
    const rawKey = '{ "client_email": "svc@example.org",\n  "private_key": "-----BEGIN PRIVATE KEY-----\\nSENTINEL-LINE\\n-----END PRIVATE KEY-----\\n" }';
    const r = loadConfig({ ...goodEnv(), GOOGLE_SERVICE_ACCOUNT_KEY: rawKey, GOOGLE_CLIENT_SECRET: "sec ret/1+2" }, noFiles);
    if (!r.ok) throw new Error("expected ok");
    const values = secretValues(r.config);
    expect(values).toContain(rawKey);
    expect(values).toContain("-----BEGIN PRIVATE KEY-----\\nSENTINEL-LINE\\n-----END PRIVATE KEY-----\\n");
    expect(values).toContain(Buffer.from("client-1001:sec ret/1+2").toString("base64"));
    expect(values).toContain(Buffer.from("1001:SENTINEL-DISCORD-SECRET").toString("base64"));
    expect(values).toContain(encodeURIComponent("sec ret/1+2"));
  });

  it("B-18 check-config style: values still holding the .env.example placeholder are found by variable name", () => {
    const env = { ...goodEnv(), DISCORD_BOT_TOKEN: "replace-with-the-bot-token", GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: "a@b.example", private_key: "replace-with-the-private-key" }) };
    expect(placeholderVariables(env).sort()).toEqual(["DISCORD_BOT_TOKEN", "GOOGLE_SERVICE_ACCOUNT_KEY"]);
    expect(placeholderVariables(goodEnv())).toEqual([]);
  });
});
