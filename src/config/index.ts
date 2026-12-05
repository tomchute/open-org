import fs from "node:fs";
import { readSecret, type Env, type ReadFile } from "./secrets.js";

export { SECRET_NAMES, readSecret } from "./secrets.js";

export interface Config {
  baseUrl: string;
  port: number;
  dataDir: string;
  syncIntervalMinutes: number;
  workspaceDomain: string;
  firstAdminEmail: string;
  google: {
    clientId: string;
    clientSecret: string;
    serviceAccountKey: { client_email: string; private_key: string; [k: string]: unknown };
    delegatedAdminEmail: string;
  };
  discord: { botToken: string; clientId: string; clientSecret: string };
  anthropic: { apiKey?: string; model?: string };
  sessionSecret: string;
}

export type LoadConfigResult =
  | { ok: true; config: Config }
  | { ok: false; missing: string[]; invalid: { name: string; reason: string }[] };

/** Node turns a timer delay above 2^31-1 ms (about 24.8 days) into 1 ms, so the upper bound must stay far below it. */
export const MIN_SYNC_INTERVAL_MINUTES = 5;
export const MAX_SYNC_INTERVAL_MINUTES = 1440;

const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const EMAIL_RE = /^[^\s@/]+@([^\s@/]+)$/;

export function loadConfig(
  env: Env = process.env,
  readFile: ReadFile = fs.readFileSync as unknown as ReadFile,
): LoadConfigResult {
  const missing: string[] = [];
  const invalid: { name: string; reason: string }[] = [];

  const plain = (name: string): string | undefined => {
    const v = env[name];
    return v === undefined || v.trim() === "" ? undefined : v.trim();
  };
  const required = (name: string): string | undefined => {
    const v = plain(name);
    if (v === undefined) missing.push(name);
    return v;
  };
  const secret = (name: string, isRequired: boolean): string | undefined => {
    const r = readSecret(env, name, readFile);
    if (!r.ok) {
      invalid.push({ name, reason: r.reason });
      return undefined;
    }
    if (r.value === undefined && isRequired) missing.push(name);
    return r.value;
  };
  const bad = (name: string, reason: string): undefined => {
    invalid.push({ name, reason });
    return undefined;
  };
  const integer = (name: string, def: number, min: number, max: number): number | undefined => {
    const raw = plain(name);
    if (raw === undefined) return def;
    if (!/^\d+$/.test(raw)) return bad(name, "must be a whole number");
    const n = Number(raw);
    if (n < min || n > max) return bad(name, `must be between ${min} and ${max}`);
    return n;
  };

  // Base URL
  let baseUrl: string | undefined;
  const baseRaw = required("OPEN_ORG_BASE_URL");
  if (baseRaw !== undefined) {
    try {
      const u = new URL(baseRaw);
      const localHttp = u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
      if (u.protocol !== "https:" && !localHttp) bad("OPEN_ORG_BASE_URL", "must use https (http only for localhost)");
      else if (u.pathname !== "/" || u.search !== "" || u.hash !== "") bad("OPEN_ORG_BASE_URL", "must not have a path");
      else baseUrl = u.origin;
    } catch {
      bad("OPEN_ORG_BASE_URL", "is not a valid URL");
    }
  }

  // Domain
  let workspaceDomain: string | undefined;
  const domainRaw = required("OPEN_ORG_WORKSPACE_DOMAIN");
  if (domainRaw !== undefined) {
    if (DOMAIN_RE.test(domainRaw)) workspaceDomain = domainRaw;
    else bad("OPEN_ORG_WORKSPACE_DOMAIN", "must be a lower-case domain name with no scheme, path or @");
  }

  // First admin
  let firstAdminEmail: string | undefined;
  const adminRaw = required("OPEN_ORG_FIRST_ADMIN_EMAIL");
  if (adminRaw !== undefined) {
    const m = EMAIL_RE.exec(adminRaw);
    if (!m) bad("OPEN_ORG_FIRST_ADMIN_EMAIL", "must be an email address");
    else if (workspaceDomain !== undefined && m[1]!.toLowerCase() !== workspaceDomain)
      bad("OPEN_ORG_FIRST_ADMIN_EMAIL", "must be in the Workspace domain");
    else firstAdminEmail = adminRaw.toLowerCase();
  }

  const clientId = required("GOOGLE_CLIENT_ID");
  const googleClientSecret = secret("GOOGLE_CLIENT_SECRET", true);

  // Service account key
  let serviceAccountKey: Config["google"]["serviceAccountKey"] | undefined;
  const keyRaw = secret("GOOGLE_SERVICE_ACCOUNT_KEY", true);
  if (keyRaw !== undefined) {
    try {
      const parsed: unknown = JSON.parse(keyRaw);
      const o = parsed as Record<string, unknown> | null;
      if (o && typeof o === "object" && typeof o.client_email === "string" && typeof o.private_key === "string") {
        serviceAccountKey = o as Config["google"]["serviceAccountKey"];
      } else bad("GOOGLE_SERVICE_ACCOUNT_KEY", "must be JSON with client_email and private_key");
    } catch {
      bad("GOOGLE_SERVICE_ACCOUNT_KEY", "must be valid JSON");
    }
  }

  let delegatedAdminEmail: string | undefined;
  const delegatedRaw = required("GOOGLE_DELEGATED_ADMIN_EMAIL");
  if (delegatedRaw !== undefined) {
    if (EMAIL_RE.test(delegatedRaw)) delegatedAdminEmail = delegatedRaw.toLowerCase();
    else bad("GOOGLE_DELEGATED_ADMIN_EMAIL", "must be an email address");
  }

  const botToken = secret("DISCORD_BOT_TOKEN", true);
  const discordClientId = required("DISCORD_CLIENT_ID");
  const discordClientSecret = secret("DISCORD_CLIENT_SECRET", true);
  const sessionSecret = secret("OPEN_ORG_SESSION_SECRET", true);

  const apiKey = secret("ANTHROPIC_API_KEY", false);
  const model = plain("OPEN_ORG_CLAUDE_MODEL"); // no default (D-20)
  const dataDir = plain("OPEN_ORG_DATA_DIR") ?? "/data";
  const port = integer("OPEN_ORG_PORT", 3000, 1, 65535);
  const syncIntervalMinutes = integer("OPEN_ORG_SYNC_INTERVAL_MINUTES", 60, MIN_SYNC_INTERVAL_MINUTES, MAX_SYNC_INTERVAL_MINUTES);

  if (
    missing.length > 0 ||
    invalid.length > 0 ||
    baseUrl === undefined ||
    workspaceDomain === undefined ||
    firstAdminEmail === undefined ||
    clientId === undefined ||
    googleClientSecret === undefined ||
    serviceAccountKey === undefined ||
    delegatedAdminEmail === undefined ||
    botToken === undefined ||
    discordClientId === undefined ||
    discordClientSecret === undefined ||
    sessionSecret === undefined ||
    port === undefined ||
    syncIntervalMinutes === undefined
  ) {
    return { ok: false, missing, invalid };
  }

  return {
    ok: true,
    config: {
      baseUrl,
      port,
      dataDir,
      syncIntervalMinutes,
      workspaceDomain,
      firstAdminEmail,
      google: { clientId, clientSecret: googleClientSecret, serviceAccountKey, delegatedAdminEmail },
      discord: { botToken, clientId: discordClientId, clientSecret: discordClientSecret },
      anthropic: { apiKey, model },
      sessionSecret,
    },
  };
}

/** Every secret value in a loaded config, for redaction. */
export function secretValues(config: Config): string[] {
  const values = [
    config.google.clientSecret,
    JSON.stringify(config.google.serviceAccountKey),
    config.google.serviceAccountKey.private_key,
    config.discord.botToken,
    config.discord.clientSecret,
    config.anthropic.apiKey,
    config.sessionSecret,
  ];
  return values.filter((v): v is string => typeof v === "string" && v !== "");
}
