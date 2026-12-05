import { createHash } from "node:crypto";
import type { GoogleSignInPort, IdClaims } from "../../src/ports/google-signin.js";
import { SignInError } from "../../src/ports/index.js";

type AuthorizeArgs = Parameters<GoogleSignInPort["authorizeUrl"]>[0];
type ExchangeArgs = Parameters<GoogleSignInPort["exchangeCode"]>[0];

export class FakeGoogleSignIn implements GoogleSignInPort {
  readonly calls: { method: "authorizeUrl" | "exchangeCode"; args: unknown[] }[] = [];
  /** The scopes of every authorizeUrl call, in order. */
  readonly scopes: string[][] = [];
  private claimsByCode = new Map<string, IdClaims>();
  /** Google's codes are single-use: a second exchange of the same code fails. */
  private usedCodes = new Set<string>();
  private lastNonce: string | undefined;
  /** The nonce each authorisation was started with, by its PKCE challenge, as Google binds them. */
  private nonceByChallenge = new Map<string, string>();
  /** The challenge each exchange's verifier hashes to (S256), in call order; undefined when it matches none started. */
  readonly verifiedChallenges: (string | undefined)[] = [];
  private nonceOverride: string | null | undefined;

  authorizeUrl(p: AuthorizeArgs): string {
    this.calls.push({ method: "authorizeUrl", args: [p] });
    this.scopes.push([...p.scopes]);
    this.lastNonce = p.nonce;
    this.nonceByChallenge.set(p.codeChallenge, p.nonce);
    const q = new URLSearchParams({
      state: p.state,
      nonce: p.nonce,
      scope: p.scopes.join(" "),
      code_challenge: p.codeChallenge,
      redirect_uri: p.redirectUri,
    });
    return `https://accounts.example.test/authorize?${q.toString()}`;
  }

  /** Map a code to the claims exchangeCode returns. Unknown codes throw SignInError. */
  setClaims(code: string, claims: IdClaims): void {
    this.claimsByCode.set(code, claims);
  }

  /** A string replaces the echoed nonce, null removes it, undefined restores the echo. */
  setNonceOverride(nonce: string | null | undefined): void {
    this.nonceOverride = nonce;
  }

  exchangeCode(p: ExchangeArgs): Promise<IdClaims> {
    this.calls.push({ method: "exchangeCode", args: [p] });
    const claims = this.claimsByCode.get(p.code);
    if (!claims || this.usedCodes.has(p.code)) return Promise.reject(new SignInError("invalid_code"));
    this.usedCodes.add(p.code);
    const out: IdClaims = { ...claims };
    // PKCE as Google does it: the verifier must hash (S256) to the challenge of an authorisation that was started.
    const challenge = createHash("sha256").update(p.codeVerifier).digest("base64url");
    const bound = this.nonceByChallenge.has(challenge) ? challenge : undefined;
    this.verifiedChallenges.push(bound);
    const echoed = bound === undefined ? this.lastNonce : this.nonceByChallenge.get(bound);
    const nonce = this.nonceOverride === undefined ? (echoed ?? claims.nonce) : this.nonceOverride;
    if (nonce === null || nonce === undefined) delete out.nonce;
    else out.nonce = nonce;
    return Promise.resolve(out);
  }
}
