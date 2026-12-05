import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../../../test/helpers/app.js";
import {
  attemptSignIn,
  LOGIN_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  setCookies,
  signIn,
  signInAsRole,
  startSignIn,
} from "../../../test/helpers/sign-in.js";
import registry from "../registry/index.js";
import { getPerson, insertPerson, listPeople, setActive } from "../registry/people.js";
import auth from "./index.js";
import { sealLoginCookie } from "./login-cookie.js";

const T0 = "2026-01-01T00:00:00.000Z";
const JSON_ACCEPT = { accept: "application/json" };

async function app(opts: { seed?: boolean } = {}): Promise<TestApp> {
  const t = await buildTestApp({ realAuth: true, modules: [auth, registry], now: T0 });
  if (opts.seed !== false) {
    insertPerson(t.db, { email: "ada@example.org", displayName: "Ada Secretname", role: "admin", googleId: "dir-1" }, T0);
    insertPerson(t.db, { email: "tam@example.org", displayName: "Tam", role: "team", googleId: "dir-3" }, T0);
  }
  return t;
}

const sessionSet = (res: Response) => SESSION_COOKIE_NAME in setCookies(res) || res.headers.getSetCookie().some((l) => l.startsWith(`${SESSION_COOKIE_NAME}=`) && !/max-age=0/i.test(l));

describe("sign-in routes", () => {
  it("AC-2.1 a verified in-domain active person is signed in, lands on /, and GET /api/me returns their record", async () => {
    const t = await app();
    const tam = await signIn(t, { email: "tam@example.org", sub: "tok-3", name: "Tam" });
    expect(tam.callbackResponse.status).toBe(302);
    expect(tam.callbackResponse.headers.get("location")).toBe("/");
    const me = await tam.get("/api/me");
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ email: "tam@example.org", googleId: "dir-3", role: "team" });
    expect(getPerson(t.db, 2)?.googleSub).toBe("tok-3");
  });

  it("AC-2.2 each outside address is refused with 403, no Set-Cookie for a session, and the body names the configured domain and nothing about registry contents", async () => {
    const t = await app();
    const outside = ["user@gmail.com", "user@example.org.evil.test", "user@sub.example.org"];
    for (const hd of ["example.org", null] as const) {
      for (const email of outside) {
        const { response } = await attemptSignIn(t, { email, hd });
        expect(response.status, email).toBe(403);
        expect(sessionSet(response), email).toBe(false);
        const body = await response.text();
        expect(body).toContain("example.org");
        for (const leak of ["Ada", "Secretname", "tam@example.org", "ada@example.org", "Tam"]) expect(body).not.toContain(leak);
      }
    }
    expect(listPeople(t.db)).toHaveLength(2);
  });

  it("AC-2.3 an unverified email, a matching hd with an outside email, and a verified in-domain email with no hd are each refused", async () => {
    const t = await app();
    for (const o of [
      { email: "tam@example.org", email_verified: false },
      { email: "user@gmail.com", hd: "example.org" },
      { email: "tam@example.org", hd: null },
      { email: "tam@example.org", hd: "other.example" },
    ]) {
      const { response } = await attemptSignIn(t, o);
      expect(response.status, JSON.stringify(o)).toBe(403);
      expect(sessionSet(response)).toBe(false);
    }
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
  });

  it("AC-2.4 a missing state, a replayed state, a state not issued here, a state that does not match the browser's login cookie, and a wrong nonce are each refused and set no session", async () => {
    const t = await app();
    t.fakes.googleSignIn.setClaims("c-1", { sub: "s", email: "tam@example.org", email_verified: true, hd: "example.org" });

    // missing state
    const a = await startSignIn(t);
    const missing = await t.anonymous.get("/auth/google/callback?code=c-1", { headers: { cookie: a.loginCookie } });
    expect(missing.status).toBe(403);
    // no login cookie at all
    const noCookie = await t.anonymous.get(`/auth/google/callback?state=${a.state}&code=c-1`);
    expect(noCookie.status).toBe(403);
    // not issued here: the cookie and the query agree, but the server never made it
    const forged = await t.anonymous.get("/auth/google/callback?state=forged-state&code=c-1", { headers: { cookie: `${LOGIN_COOKIE_NAME}=forged-state` } });
    expect(forged.status).toBe(403);
    // tampered: a valid cookie with one character of its body changed no longer matches its MAC
    const tamperedValue = a.loginCookie.slice(LOGIN_COOKIE_NAME.length + 1);
    const flipped = (tamperedValue[0] === "A" ? "B" : "A") + tamperedValue.slice(1);
    const tampered = await t.anonymous.get(`/auth/google/callback?state=${a.state}&code=c-1`, { headers: { cookie: `${LOGIN_COOKIE_NAME}=${flipped}` } });
    expect(tampered.status).toBe(403);
    // a cookie signed with another secret is refused
    const otherSecret = sealLoginCookie({ sessionSecret: "x".repeat(64) }, { state: a.state, nonce: "n", codeVerifier: "v", expiresAt: Date.parse(T0) + 60_000 });
    const foreign = await t.anonymous.get(`/auth/google/callback?state=${a.state}&code=c-1`, { headers: { cookie: `${LOGIN_COOKIE_NAME}=${otherSecret}` } });
    expect(foreign.status).toBe(403);
    // not matching the browser: state of attempt A with the cookie of attempt B
    const b = await startSignIn(t);
    const crossed = await t.anonymous.get(`/auth/google/callback?state=${a.state}&code=c-1`, { headers: { cookie: b.loginCookie } });
    expect(crossed.status).toBe(403);
    // replay: the first use works and clears the cookie, so the browser's second call carries none
    const first = await t.anonymous.get(`/auth/google/callback?state=${b.state}&code=c-1`, { headers: { cookie: b.loginCookie } });
    expect(first.status).toBe(302);
    expect(setCookies(first)[LOGIN_COOKIE_NAME]).toBeUndefined();
    expect(first.headers.getSetCookie().some((l) => l.startsWith(`${LOGIN_COOKIE_NAME}=`) && /max-age=0/i.test(l))).toBe(true);
    const replay = await t.anonymous.get(`/auth/google/callback?state=${b.state}&code=c-1`);
    expect(replay.status).toBe(403);
    expect(sessionSet(replay)).toBe(false);
    // even a copied cookie cannot reuse the code: Google's codes are single-use
    const copied = await t.anonymous.get(`/auth/google/callback?state=${b.state}&code=c-1`, { headers: { cookie: b.loginCookie } });
    expect(copied.status).toBe(403);
    expect(sessionSet(copied)).toBe(false);
    // a failed attempt clears the cookie too
    expect(crossed.headers.getSetCookie().some((l) => l.startsWith(`${LOGIN_COOKIE_NAME}=`) && /max-age=0/i.test(l))).toBe(true);
    // wrong nonce
    t.fakes.googleSignIn.setNonceOverride("not-the-nonce");
    const wrong = await attemptSignIn(t, { email: "tam@example.org" });
    expect(wrong.response.status).toBe(403);
    expect(sessionSet(wrong.response)).toBe(false);
    t.fakes.googleSignIn.setNonceOverride(null);
    expect((await attemptSignIn(t, { email: "tam@example.org" })).response.status).toBe(403);
    t.fakes.googleSignIn.setNonceOverride(undefined);
    // an expired attempt
    const old = await startSignIn(t);
    t.clock.advance(11 * 60_000);
    const late = await t.anonymous.get(`/auth/google/callback?state=${old.state}&code=c-1`, { headers: { cookie: old.loginCookie } });
    expect(late.status).toBe(403);
    // only the one good sign-in made a session
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 1 });
  });

  it("AC-2.4 a Google error or a missing code is refused", async () => {
    const t = await app();
    const s = await startSignIn(t);
    const denied = await t.anonymous.get(`/auth/google/callback?state=${s.state}&error=access_denied`, { headers: { cookie: s.loginCookie } });
    expect(denied.status).toBe(403);
    const s2 = await startSignIn(t);
    const unknownCode = await t.anonymous.get(`/auth/google/callback?state=${s2.state}&code=never-registered`, { headers: { cookie: s2.loginCookie } });
    expect(unknownCode.status).toBe(403);
    expect(sessionSet(unknownCode)).toBe(false);
  });

  it("AC-2.5 an inactive person with a valid Google response is refused", async () => {
    const t = await app();
    setActive(t.db, 2, false, "left", T0);
    const { response } = await attemptSignIn(t, { email: "tam@example.org" });
    expect(response.status).toBe(403);
    expect(sessionSet(response)).toBe(false);
    const body = await response.text();
    expect(body).not.toContain("left");
    expect(getPerson(t.db, 2)?.active).toBe(false);
  });

  it("AC-2.5 a signed-in person who is deactivated is signed out on the next request", async () => {
    const t = await app();
    const tam = await signIn(t, { email: "tam@example.org" });
    expect((await tam.get("/api/me")).status).toBe(200);
    setActive(t.db, 2, false, "left", T0);
    expect((await tam.get("/api/me")).status).toBe(401);
    expect((await tam.get("/me")).status).toBe(302);
  });

  it("AC-2.6 a new starter is told to ask an Admin to run a sync; the first-Admin email is let in", async () => {
    const t = await app();
    const { response } = await attemptSignIn(t, { email: "new.starter@example.org" });
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("Ask an Admin to run a sync");
    expect(sessionSet(response)).toBe(false);
    expect(listPeople(t.db)).toHaveLength(2);
    const admin = await signIn(t, { email: t.config.firstAdminEmail });
    expect(admin.callbackResponse.status).toBe(302);
  });

  it("AC-2.8 sign-out invalidates the old session cookie", async () => {
    const t = await app();
    const tam = await signIn(t, { email: "tam@example.org" });
    const out = await tam.post("/logout", {});
    expect(out.status).toBe(303);
    expect(out.headers.get("location")).toBe("/login");
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
    const replay = await t.anonymous.get("/api/me", { headers: { cookie: tam.sessionCookie } });
    expect(replay.status).toBe(401);
    const page = await t.anonymous.get("/me", { headers: { cookie: tam.sessionCookie } });
    expect(page.status).toBe(302);
    // sign-out needs a session and the CSRF token
    const noToken = await signIn(t, { email: "tam@example.org" });
    expect((await noToken.post("/logout", {}, { raw: true, headers: { origin: "http://localhost:3000" } })).status).toBe(403);
    expect((await t.anonymous.post("/logout", {})).status).toBe(401);
  });

  it("AC-2.9 the scopes the fake Google sign-in received are exactly openid, email and profile for an Admin, a Board member and a Team member", async () => {
    const t = await app();
    await signInAsRole(t, "admin");
    await signInAsRole(t, "board");
    await signInAsRole(t, "team");
    expect(t.fakes.googleSignIn.scopes).toHaveLength(3);
    for (const scopes of t.fakes.googleSignIn.scopes) expect(scopes).toEqual(["openid", "email", "profile"]);
    const call = t.fakes.googleSignIn.calls.find((c) => c.method === "authorizeUrl");
    expect((call?.args[0] as { redirectUri: string }).redirectUri).toBe("http://localhost:3000/auth/google/callback");
  });

  it("session cookie attributes: __Host- prefix, HttpOnly, Secure, SameSite Lax, Path /, no Domain", async () => {
    const t = await app();
    const started = await startSignIn(t);
    const loginLine = started.response.headers.getSetCookie().find((l) => l.startsWith("__Host-oo_login="))!;
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=600"]) expect(loginLine).toContain(part);
    expect(loginLine).not.toMatch(/domain=/i);

    const tam = await signIn(t, { email: "tam@example.org" });
    const line = tam.callbackResponse.headers.getSetCookie().find((l) => l.startsWith("__Host-oo_session="))!;
    expect(line).toBeDefined();
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) expect(line).toContain(part);
    expect(line).toMatch(/max-age=604800/i);
    expect(line).not.toMatch(/domain=/i);
    // the login cookie is cleared once the callback has run
    expect(tam.callbackResponse.headers.getSetCookie().some((l) => l.startsWith("__Host-oo_login=") && /max-age=0/i.test(l))).toBe(true);
  });

  it("a new session ID is issued at every sign-in and the old one is ended (no fixation)", async () => {
    const t = await app();
    const first = await signIn(t, { email: "tam@example.org" });
    const { response } = await attemptSignIn(t, { email: "tam@example.org", cookie: first.sessionCookie });
    const second = setCookies(response)[SESSION_COOKIE_NAME];
    expect(second).toBeDefined();
    expect(`${SESSION_COOKIE_NAME}=${second}`).not.toBe(first.sessionCookie);
    expect((await t.anonymous.get("/api/me", { headers: { cookie: first.sessionCookie } })).status).toBe(401);
    // A session cookie the browser carried in is never adopted: a fixed value is not accepted as a session.
    const fixed = `${SESSION_COOKIE_NAME}=${"A".repeat(43)}`;
    const attempt = await attemptSignIn(t, { email: "tam@example.org", cookie: fixed });
    expect(setCookies(attempt.response)[SESSION_COOKIE_NAME]).not.toBe("A".repeat(43));
  });

  it("no next, redirect or return parameter is honoured: every sign-in lands on /", async () => {
    const t = await app();
    const evil = ["//evil.example", "https://evil.example", "/\\evil.example", "\\\\evil.example", "%2F%2Fevil.example", "%5Cevil.example", "https:%2F%2Fevil.example"];
    for (const v of evil) {
      for (const key of ["next", "redirect", "return_to", "url", "returnUrl"]) {
        const started = await t.anonymous.get(`/auth/google/start?${key}=${v}`);
        const location = new URL(started.headers.get("location")!);
        expect(location.searchParams.get("redirect_uri")).toBe("http://localhost:3000/auth/google/callback");
        expect(location.search).not.toContain("evil");
        expect(setCookies(started)[LOGIN_COOKIE_NAME]).toBeDefined();
        const login = await t.anonymous.get(`/login?${key}=${v}`);
        expect((await login.text()).includes("evil")).toBe(false);
      }
      const s = await startSignIn(t);
      t.fakes.googleSignIn.setClaims(`c-${v}`, { sub: "s-tam", email: "tam@example.org", email_verified: true, hd: "example.org" });
      const res = await t.anonymous.get(`/auth/google/callback?state=${s.state}&code=c-${encodeURIComponent(v)}&next=${v}&redirect=${v}&return_to=${v}`, {
        headers: { cookie: s.loginCookie },
      });
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/");
    }
  });

  it("AC-6.1 the first-Admin email signs in on an empty registry and becomes Admin", async () => {
    const t = await app({ seed: false });
    const other = await attemptSignIn(t, { email: "other@example.org" });
    expect(other.response.status).toBe(403);
    const fay = await signIn(t, { email: "first.admin@example.org", sub: "tok-first", name: "Fay" });
    const me = (await (await fay.get("/api/me")).json()) as Record<string, unknown>;
    expect(me).toMatchObject({ email: "first.admin@example.org", role: "admin", googleId: null });
    expect((await fay.get("/api/people", { headers: JSON_ACCEPT })).status).toBe(200);
  });

  it("AC-6.4 with the first-Admin person inactive and no active Admin the sign-in page shows the recovery notice, and start-up grants Admin back when that person is active", async () => {
    const t = await app({ seed: false });
    const boss = insertPerson(t.db, { email: "first.admin@example.org", displayName: "First", role: "admin" }, T0);
    setActive(t.db, boss.id, false, "left", T0);
    const page = await (await t.anonymous.get("/login")).text();
    expect(page).toContain("No active admin; see the README recovery section");
    expect((await attemptSignIn(t, { email: "first.admin@example.org" })).response.status).toBe(403);

    // A healthy install shows no notice.
    const ok = await app();
    expect(await (await ok.anonymous.get("/login")).text()).not.toContain("No active admin");

    // Active first admin who is no longer Admin; nobody else is.
    const t2 = await app({ seed: false });
    const first = insertPerson(t2.db, { email: "first.admin@example.org", displayName: "First", role: "team" }, T0);
    await t2.app.start();
    expect(getPerson(t2.db, first.id)?.role).toBe("admin");
    expect(t2.logLines.some((l) => l.includes("first admin restored"))).toBe(true);
  });

  it("AC-6.2 an Admin changes a Board member's role and the person's next request carries the new role without a new sign-in", async () => {
    const t = await app();
    insertPerson(t.db, { email: "bo@example.org", displayName: "Bo", role: "board" }, T0);
    const admin = await signIn(t, { email: "ada@example.org" });
    const bo = await signIn(t, { email: "bo@example.org" });
    const boId = listPeople(t.db).find((p) => p.email === "bo@example.org")!.id;
    expect((await bo.get("/api/me")).status).toBe(200);
    expect(((await (await bo.get("/api/me")).json()) as { role: string }).role).toBe("board");
    expect((await bo.get("/api/people")).status).toBe(403);
    expect((await admin.post(`/people/${boId}/role`, { role: "admin" }, { headers: JSON_ACCEPT })).status).toBe(200);
    expect(((await (await bo.get("/api/me")).json()) as { role: string }).role).toBe("admin");
    expect((await bo.get("/api/people")).status).toBe(200);
    await admin.post(`/people/${boId}/role`, { role: "team" }, { headers: JSON_ACCEPT });
    expect((await bo.get("/api/people")).status).toBe(403);
  });

  it("AC-1.1 a signed-out GET / redirects 302 to /login and /login returns 200 containing Sign in with Google", async () => {
    const t = await app();
    const root = await t.anonymous.get("/");
    expect(root.status).toBe(302);
    expect(root.headers.get("location")).toBe("/login");
    const login = await t.anonymous.get("/login");
    expect(login.status).toBe(200);
    const body = await login.text();
    expect(body).toContain("Sign in with Google");
    expect(body).toContain('href="/auth/google/start"');
    // unknown message codes are never reflected
    expect(await (await t.anonymous.get("/login?msg=<script>alert(1)</script>")).text()).not.toContain("alert(1)");
    expect(await (await t.anonymous.get("/login?msg=domain")).text()).toContain("Google Workspace");
    expect((await t.anonymous.get("/api/me")).status).toBe(401);
  });

  it("no log line and no response contains the ID token or a cookie value", async () => {
    const t = await app();
    const bodies: string[] = [];
    const attempt = await attemptSignIn(t, { email: "tam@example.org", name: "Tam" });
    bodies.push(await attempt.response.text());
    const tam = await signIn(t, { email: "tam@example.org" });
    const sessionValue = tam.sessionCookie.split("=")[1]!;
    for (const path of ["/me", "/api/me", "/login"]) bodies.push(await (await tam.get(path)).text());
    const bad = await attemptSignIn(t, { email: "user@gmail.com" });
    bodies.push(await bad.response.text());
    for (const secret of [sessionValue, attempt.started.loginCookie.split("=")[1]!, bad.started.loginCookie.split("=")[1]!]) {
      expect(t.logLines.join("\n")).not.toContain(secret);
      for (const b of bodies) expect(b).not.toContain(secret);
    }
    const logs = t.logLines.join("\n");
    expect(logs).toContain("sign-in refused");
    expect(logs).not.toContain("user@gmail.com");
    expect(logs).not.toContain("tam@example.org");
    expect(logs).not.toContain(t.config.sessionSecret);
    for (const l of t.logLines) expect(l).not.toContain("code-");
  });

  it("S-1 2,000 anonymous sign-in starts add no database rows and do not stop a real sign-in", async () => {
    const t = await app();
    const rows = () => t.db.prepare("SELECT COUNT(*) AS n FROM oauth_attempts").get();
    for (let i = 0; i < 2000; i++) expect((await t.anonymous.get("/auth/google/start")).status).toBe(302);
    expect(rows()).toEqual({ n: 0 });
    const real = await attemptSignIn(t, { email: "tam@example.org" });
    expect(real.response.status).toBe(302);
    expect(sessionSet(real.response)).toBe(true);
    expect(rows()).toEqual({ n: 0 });
  });

  it("S-1 the login cookie is HttpOnly, Secure, SameSite=Lax, Path=/, lasts 10 minutes and never shows the verifier in a log", async () => {
    const t = await app();
    const started = await startSignIn(t);
    const line = started.response.headers.getSetCookie().find((l) => l.startsWith(`${LOGIN_COOKIE_NAME}=`))!;
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/Secure/i);
    expect(line).toMatch(/SameSite=Lax/i);
    expect(line).toMatch(/Path=\//);
    expect(line).toMatch(/Max-Age=600/i);
    expect(line).not.toMatch(/Domain=/i);
    const challenge = t.fakes.googleSignIn.calls.find((c) => c.method === "authorizeUrl")!.args[0] as { codeChallenge: string };
    const payload = JSON.parse(Buffer.from(started.loginCookie.split("=")[1]!.split(".")[0]!, "base64url").toString("utf8")) as { v: string };
    expect(createHash("sha256").update(payload.v).digest("base64url")).toBe(challenge.codeChallenge);
    await attemptSignIn(t, { email: "tam@example.org" });
    await t.anonymous.get("/auth/google/callback?state=x&code=y", { headers: { cookie: started.loginCookie } });
    expect(t.logLines.join("\n")).not.toContain(payload.v);
  });

  it("A-11 the verifier the callback sends hashes (S256) to the challenge the start step sent, and each sign-in gets the nonce of its own authorisation", async () => {
    const t = await app();
    const first = await startSignIn(t);
    const second = await startSignIn(t);
    const challenges = t.fakes.googleSignIn.calls.filter((c) => c.method === "authorizeUrl").map((c) => (c.args[0] as { codeChallenge: string; nonce: string }));
    expect(challenges).toHaveLength(2);
    expect(challenges[0]!.nonce).not.toBe(challenges[1]!.nonce);
    // Complete the FIRST sign-in after the second was started: it must still succeed with its own nonce.
    t.fakes.googleSignIn.setClaims("c1", { sub: "tok-3", email: "tam@example.org", email_verified: true, hd: "example.org" });
    const res = await t.anonymous.get(`/auth/google/callback?state=${encodeURIComponent(first.state)}&code=c1`, { headers: { cookie: first.loginCookie } });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    expect(t.fakes.googleSignIn.verifiedChallenges).toEqual([challenges[0]!.codeChallenge]);
    void second;
  });
});
