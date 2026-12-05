import { createSign, generateKeyPairSync } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { describe, expect, it } from "vitest";
import { SignInError } from "../../ports/index.js";
import { createGoogleSignInPort, type OAuth2ClientLike } from "./signin.js";

const CLIENT_ID = "client-id-example.apps.example.test";
const REDIRECT = "http://localhost:3000/auth/google/callback";
const KID = "key-1";

const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicPem = pair.publicKey.export({ type: "spki", format: "pem" }) as string;

const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

function sign(payload: Record<string, unknown>, opts: { key?: typeof pair.privateKey; kid?: string } = {}): string {
  const head = b64({ alg: "RS256", typ: "JWT", kid: opts.kid ?? KID });
  const body = b64(payload);
  const sig = createSign("RSA-SHA256")
    .update(`${head}.${body}`)
    .sign(opts.key ?? pair.privateKey)
    .toString("base64url");
  return `${head}.${body}.${sig}`;
}

function claimsAt(over: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    sub: "sub-123",
    email: "user@example.org",
    email_verified: true,
    hd: "example.org",
    name: "User Example",
    nonce: "nonce-1",
    iat: now - 10,
    exp: now + 3600,
    ...over,
  };
}

/** A real OAuth2Client does the verifying; only getToken is replaced so nothing touches the network. */
function harness(idToken: string | undefined | (() => never)) {
  const real = new OAuth2Client({ clientId: CLIENT_ID, clientSecret: "secret-not-used" });
  const getTokenCalls: unknown[] = [];
  const client: OAuth2ClientLike = {
    generateAuthUrl: (o) => real.generateAuthUrl(o),
    getToken: (o) => {
      getTokenCalls.push(o);
      if (typeof idToken === "function") return Promise.reject(idToken);
      return Promise.resolve({ tokens: { ...(idToken === undefined ? {} : { id_token: idToken }), access_token: "ACCESS-TOKEN-VALUE" } });
    },
    verifySignedJwtWithCertsAsync: (...a) => real.verifySignedJwtWithCertsAsync(...a),
  };
  const port = createGoogleSignInPort({
    clientId: CLIENT_ID,
    clientSecret: "secret-not-used",
    client,
    certs: () => Promise.resolve({ [KID]: publicPem }),
  });
  return { port, getTokenCalls };
}

const exchange = (port: ReturnType<typeof harness>["port"]) => port.exchangeCode({ code: "c", codeVerifier: "v", redirectUri: REDIRECT });

describe("google sign-in adapter", () => {
  it("AC-2.9 the authorisation URL carries exactly the scopes passed in and no offline access", () => {
    const { port } = harness(undefined);
    const url = new URL(
      port.authorizeUrl({ state: "st", nonce: "no", codeChallenge: "ch", redirectUri: REDIRECT, scopes: ["openid", "email", "profile"] }),
    );
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const q = url.searchParams;
    expect(q.get("scope")).toBe("openid email profile");
    expect(q.get("response_type")).toBe("code");
    expect(q.get("client_id")).toBe(CLIENT_ID);
    expect(q.get("redirect_uri")).toBe(REDIRECT);
    expect(q.get("state")).toBe("st");
    expect(q.get("nonce")).toBe("no");
    expect(q.get("code_challenge")).toBe("ch");
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.has("access_type")).toBe(false);
    expect(q.has("hd")).toBe(false);
    expect(q.has("include_granted_scopes")).toBe(false);
    const narrow = new URL(port.authorizeUrl({ state: "s", nonce: "n", codeChallenge: "c", redirectUri: REDIRECT, scopes: ["openid"] }));
    expect(narrow.searchParams.get("scope")).toBe("openid");
  });

  it("a valid ID token yields the claims including nonce and hd", async () => {
    const { port, getTokenCalls } = harness(sign(claimsAt()));
    expect(await exchange(port)).toEqual({
      sub: "sub-123",
      email: "user@example.org",
      email_verified: true,
      hd: "example.org",
      name: "User Example",
      nonce: "nonce-1",
    });
    expect(getTokenCalls).toHaveLength(1);
  });

  it("claims that are absent stay absent, and email_verified is true only for the boolean true", async () => {
    const a = harness(sign(claimsAt({ hd: undefined, nonce: undefined, name: undefined, email_verified: "true" })));
    expect(await exchange(a.port)).toEqual({ sub: "sub-123", email: "user@example.org", email_verified: false });
  });

  it("wrong audience, wrong issuer, expired and tampered tokens each throw SignInError and the message contains no token text", async () => {
    const good = sign(claimsAt());
    const [h, , s] = good.split(".") as [string, string, string];
    const tampered = `${h}.${b64(claimsAt({ email: "boss@example.org" }))}.${s}`;
    const now = Math.floor(Date.now() / 1000);
    const cases: Record<string, string> = {
      "wrong audience": sign(claimsAt({ aud: "someone-else" })),
      "wrong issuer": sign(claimsAt({ iss: "https://evil.example" })),
      expired: sign(claimsAt({ iat: now - 7200, exp: now - 3600 })),
      tampered,
      "signed by another key": sign(claimsAt(), { key: other.privateKey }),
      "unknown key id": sign(claimsAt(), { kid: "nope" }),
      "not a token": "not.a.jwt",
      "alg none": `${b64({ alg: "none", kid: KID })}.${b64(claimsAt())}.`,
    };
    for (const [name, token] of Object.entries(cases)) {
      const { port } = harness(token);
      const err = await exchange(port).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(err, name).toBeInstanceOf(SignInError);
      expect((err as SignInError).kind, name).toBe("invalid_token");
      const text = `${(err as SignInError).message} ${String((err as SignInError).stack ?? "").split("\n")[0]}`;
      for (const piece of [...token.split("."), "user@example.org"]) {
        if (piece.length > 3) expect(text, name).not.toContain(piece);
      }
    }
  });

  it("a response with no ID token, or a token with no subject, is refused as invalid_token", async () => {
    await expect(exchange(harness(undefined).port)).rejects.toMatchObject({ kind: "invalid_token" });
    await expect(exchange(harness(sign(claimsAt({ sub: undefined }))).port)).rejects.toMatchObject({ kind: "invalid_token" });
    await expect(exchange(harness(sign(claimsAt({ email: undefined }))).port)).rejects.toMatchObject({ kind: "invalid_token" });
  });

  it("exchange failures map to fixed SignInError kinds and never carry the library text", async () => {
    const http = (status: number) => () => {
      throw Object.assign(new Error("secret detail code=abc123"), { response: { status } });
    };
    const net = () => {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
    };
    for (const [fn, kind] of [
      [http(400), "invalid_code"],
      [http(500), "unknown"],
      [net, "unreachable"],
    ] as const) {
      // Rejecting with the function itself is awkward; build the rejection explicitly.
      const real = new OAuth2Client({ clientId: CLIENT_ID });
      let thrown: unknown;
      try {
        fn();
      } catch (e) {
        thrown = e;
      }
      const port = createGoogleSignInPort({
        clientId: CLIENT_ID,
        clientSecret: "x",
        client: {
          generateAuthUrl: (o) => real.generateAuthUrl(o),
          getToken: () => Promise.reject(thrown),
          verifySignedJwtWithCertsAsync: (...a) => real.verifySignedJwtWithCertsAsync(...a),
        },
        certs: () => Promise.resolve({}),
      });
      const err = (await exchange(port).catch((e: unknown) => e)) as SignInError;
      expect(err).toBeInstanceOf(SignInError);
      expect(err.kind).toBe(kind);
      expect(err.message).not.toContain("abc123");
      expect(err.message).not.toContain("ENOTFOUND");
    }
  });

  it("the PKCE challenge in the URL is the S256 of the verifier used in the exchange", async () => {
    const { createHash } = await import("node:crypto");
    const verifier = "v".repeat(64);
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const { port, getTokenCalls } = harness(sign(claimsAt()));
    const url = new URL(port.authorizeUrl({ state: "s", nonce: "n", codeChallenge: challenge, redirectUri: REDIRECT, scopes: ["openid"] }));
    await port.exchangeCode({ code: "the-code", codeVerifier: verifier, redirectUri: REDIRECT });
    const sent = getTokenCalls[0] as { code: string; codeVerifier: string; redirect_uri: string };
    expect(sent).toMatchObject({ code: "the-code", codeVerifier: verifier, redirect_uri: REDIRECT });
    expect(url.searchParams.get("code_challenge")).toBe(createHash("sha256").update(sent.codeVerifier).digest("base64url"));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });
});
