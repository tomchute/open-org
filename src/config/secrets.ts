export const SECRET_NAMES = [
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_SERVICE_ACCOUNT_KEY",
  "DISCORD_BOT_TOKEN",
  "DISCORD_CLIENT_SECRET",
  "ANTHROPIC_API_KEY",
  "OPEN_ORG_SESSION_SECRET",
] as const;

export type SecretName = (typeof SECRET_NAMES)[number];

export type Env = Record<string, string | undefined>;
export type ReadFile = (path: string, encoding: "utf8") => string;

export type SecretResult =
  | { ok: true; value: string | undefined }
  | { ok: false; reason: string };

/**
 * Reads a secret from `NAME`, or from the file named by `NAME_FILE`.
 * `NAME` wins when both are set. An unreadable file is reported by variable
 * name only: neither the path's contents nor the error text is returned.
 */
export function readSecret(env: Env, name: string, readFile: ReadFile): SecretResult {
  const direct = env[name];
  if (direct !== undefined && direct !== "") return { ok: true, value: direct };
  const filePath = env[`${name}_FILE`];
  if (filePath === undefined || filePath === "") return { ok: true, value: undefined };
  try {
    const value = readFile(filePath, "utf8").trim();
    return { ok: true, value: value === "" ? undefined : value };
  } catch {
    return { ok: false, reason: `${name}_FILE could not be read` };
  }
}
