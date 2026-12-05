import type { Config } from "../../src/config/index.js";

/** Sentinel secrets so tests can prove none of them is ever logged or returned. */
export const SENTINELS = {
  googleClientSecret: "SENTINEL-google-client-secret-0001",
  privateKey: "-----BEGIN PRIVATE KEY-----\nSENTINEL-service-account-key-0002\n-----END PRIVATE KEY-----\n",
  discordBotToken: "SENTINEL-discord-bot-token-0003",
  discordClientSecret: "SENTINEL-discord-client-secret-0004",
  anthropicApiKey: "sk-ant-TEST-0000",
  sessionSecret: "SENTINEL-session-secret-0005-0123456789",
} as const;

/** A complete Config with example.org values. Override any top-level field. */
export function exampleConfig(overrides: Partial<Config> = {}): Config {
  return {
    baseUrl: "http://localhost:3000",
    port: 3000,
    dataDir: "/tmp/open-org-test",
    syncIntervalMinutes: 60,
    workspaceDomain: "example.org",
    firstAdminEmail: "first.admin@example.org",
    google: {
      clientId: "client-id-example.apps.example.test",
      clientSecret: SENTINELS.googleClientSecret,
      serviceAccountKey: {
        client_email: "open-org@project-example.iam.example.test",
        private_key: SENTINELS.privateKey,
      },
      delegatedAdminEmail: "directory.admin@example.org",
    },
    discord: { botToken: SENTINELS.discordBotToken, clientId: "1001", clientSecret: SENTINELS.discordClientSecret },
    anthropic: { apiKey: SENTINELS.anthropicApiKey, model: "model-example-0" },
    sessionSecret: SENTINELS.sessionSecret,
    ...overrides,
  };
}
