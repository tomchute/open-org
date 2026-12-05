import {
  OAuth2Client,
  type Certificates,
  type GenerateAuthUrlOpts,
  type GetTokenOptions,
  type LoginTicket,
} from "google-auth-library";
import type { GoogleSignInPort, IdClaims } from "../../ports/google-signin.js";
import { SignInError, type SignInErrorKind } from "../../ports/index.js";

/** The parts of `OAuth2Client` this adapter uses, so tests can inject a client that never touches the network. */
export interface OAuth2ClientLike {
  generateAuthUrl(opts: GenerateAuthUrlOpts): string;
  getToken(opts: GetTokenOptions): Promise<{ tokens: { id_token?: string | null } }>;
  verifySignedJwtWithCertsAsync(
    jwt: string,
    certs: Certificates,
    requiredAudience?: string | string[],
    issuers?: string[],
  ): Promise<Pick<LoginTicket, "getPayload">>;
  getFederatedSignonCertsAsync?(): Promise<{ certs: Certificates }>;
}

export interface GoogleSignInOptions {
  clientId: string;
  clientSecret: string;
  client?: OAuth2ClientLike;
  /** Google's signing certificates by key ID. Default: fetched (and cached) by the library. */
  certs?: () => Promise<Certificates>;
}

export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

// Fixed texts: the library's own messages can contain the token itself.
const MESSAGES: Record<SignInErrorKind, string> = {
  invalid_token: "The Google sign-in response could not be verified.",
  invalid_code: "The Google sign-in code was not accepted.",
  unreachable: "Google could not be reached.",
  unknown: "Google sign-in failed.",
};

function fail(kind: SignInErrorKind): SignInError {
  return new SignInError(kind, MESSAGES[kind]);
}

function exchangeFailure(err: unknown): SignInError {
  const e = err as { response?: { status?: number }; status?: number | string; code?: string | number } | null;
  const status = Number(e?.response?.status ?? e?.status);
  if (status === 400 || status === 401 || status === 403) return fail("invalid_code");
  if (Number.isFinite(status) && status > 0) return fail("unknown");
  if (typeof e?.code === "string" && /^(E[A-Z]+|UND_ERR.*)$/.test(e.code)) return fail("unreachable");
  return fail("unknown");
}

/**
 * The real sign-in port. `authorizeUrl` asks for exactly the scopes it is given, with PKCE and a nonce, and
 * never for offline access. `exchangeCode` trades the code, then verifies the ID token's signature, issuer,
 * audience and expiry before returning its claims. The access token is discarded unread.
 */
export function createGoogleSignInPort(opts: GoogleSignInOptions): GoogleSignInPort {
  const client: OAuth2ClientLike = opts.client ?? new OAuth2Client({ clientId: opts.clientId, clientSecret: opts.clientSecret });
  const certs =
    opts.certs ??
    (async () => {
      if (!client.getFederatedSignonCertsAsync) throw new Error("no certificate source");
      return (await client.getFederatedSignonCertsAsync()).certs;
    });

  return {
    authorizeUrl(p) {
      return client.generateAuthUrl({
        response_type: "code",
        client_id: opts.clientId,
        redirect_uri: p.redirectUri,
        scope: [...p.scopes],
        state: p.state,
        nonce: p.nonce,
        code_challenge: p.codeChallenge,
        code_challenge_method: "S256" as GenerateAuthUrlOpts["code_challenge_method"],
      });
    },

    async exchangeCode(p): Promise<IdClaims> {
      let idToken: string | null | undefined;
      try {
        const { tokens } = await client.getToken({ code: p.code, codeVerifier: p.codeVerifier, redirect_uri: p.redirectUri });
        idToken = tokens.id_token;
      } catch (err) {
        throw exchangeFailure(err);
      }
      if (typeof idToken !== "string" || idToken === "") throw fail("invalid_token");

      let payload: Awaited<ReturnType<LoginTicket["getPayload"]>>;
      try {
        const keys = await certs();
        const ticket = await client.verifySignedJwtWithCertsAsync(idToken, keys, opts.clientId, GOOGLE_ISSUERS);
        payload = ticket.getPayload();
      } catch {
        throw fail("invalid_token");
      }
      if (!payload || typeof payload.sub !== "string" || payload.sub === "" || typeof payload.email !== "string") {
        throw fail("invalid_token");
      }
      return {
        sub: payload.sub,
        email: payload.email,
        email_verified: payload.email_verified === true,
        ...(typeof payload.hd === "string" ? { hd: payload.hd } : {}),
        ...(typeof payload.name === "string" ? { name: payload.name } : {}),
        ...(typeof payload.nonce === "string" ? { nonce: payload.nonce } : {}),
      };
    },
  };
}
