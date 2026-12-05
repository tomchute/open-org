import type { Clock } from "./clock.js";
import type { ClaudePort } from "./claude.js";
import type { DiscordPort } from "./discord.js";
import type { GoogleDirectoryPort } from "./google-directory.js";
import type { GoogleSignInPort } from "./google-signin.js";

export type { Clock } from "./clock.js";
export type { IdClaims, GoogleSignInPort } from "./google-signin.js";
export type { DirectoryUser, GoogleDirectoryPort } from "./google-directory.js";
export type { DmFailure, DiscordPort } from "./discord.js";
export { CLAUDE_PROVIDERS } from "./claude.js";
export type { ClaudeFailure, ClaudePort } from "./claude.js";

export interface Ports {
  googleSignIn: GoogleSignInPort;
  googleDirectory: GoogleDirectoryPort;
  discord: DiscordPort;
  claude: ClaudePort;
  clock: Clock;
}

export type SignInErrorKind = "invalid_token" | "invalid_code" | "unreachable" | "unknown";

/** Thrown by GoogleSignInPort.exchangeCode. The message never contains a token. */
export class SignInError extends Error {
  readonly kind: SignInErrorKind;
  constructor(kind: SignInErrorKind, message?: string) {
    super(message ?? kind);
    this.name = "SignInError";
    this.kind = kind;
  }
}

export type DirectoryErrorKind = "auth" | "unreachable" | "unknown";

/** Thrown by GoogleDirectoryPort.listUsersPage. */
export class DirectoryError extends Error {
  readonly kind: DirectoryErrorKind;
  constructor(kind: DirectoryErrorKind, message?: string) {
    super(message ?? kind);
    this.name = "DirectoryError";
    this.kind = kind;
  }
}
