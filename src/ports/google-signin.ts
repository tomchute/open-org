export interface IdClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  hd?: string;
  name?: string;
  nonce?: string;
}

export interface GoogleSignInPort {
  authorizeUrl(p: { state: string; nonce: string; codeChallenge: string; redirectUri: string; scopes: string[] }): string;
  /** Verifies signature, issuer, audience and expiry. Throws SignInError. */
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<IdClaims>;
}
