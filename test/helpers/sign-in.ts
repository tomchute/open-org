import { insertPerson, findByEmail } from "../../src/modules/registry/people.js";
import type { Actor, Role } from "../../src/web/types.js";
import type { RequestOptions, TestApp, TestClient } from "./app.js";

export const SESSION_COOKIE_NAME = "__Host-oo_session";
export const LOGIN_COOKIE_NAME = "__Host-oo_login";

export interface SignInOptions {
  email: string;
  /** The ID-token subject. Default: derived from the email. */
  sub?: string;
  name?: string;
  /** Hosted-domain claim. Default: the app's Workspace domain. `null` leaves it out. */
  hd?: string | null;
  email_verified?: boolean;
  /** Cookie header to send with the callback (for example an old session, to test fixation). */
  cookie?: string;
}

export interface StartedSignIn {
  response: Response;
  /** The `state` the app put in the redirect to Google. */
  state: string;
  /** `name=value` of the login cookie, ready for a Cookie header. */
  loginCookie: string;
}

/** Every `name=value` pair set by a response, last write wins; a deletion (Max-Age=0) removes the pair. */
export function setCookies(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of res.headers.getSetCookie()) {
    const [pair = "", ...attrs] = line.split(";").map((s) => s.trim());
    const eq = pair.indexOf("=");
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const gone = attrs.some((a) => /^max-age=0$/i.test(a)) || value === "";
    if (gone) delete out[name];
    else out[name] = value;
  }
  return out;
}

/** GET /auth/google/start and read what a browser would hold afterwards. */
export async function startSignIn(t: TestApp): Promise<StartedSignIn> {
  const response = await t.anonymous.get("/auth/google/start");
  const location = response.headers.get("location");
  if (response.status !== 302 || !location) throw new Error(`sign-in start answered ${response.status}`);
  const state = new URL(location).searchParams.get("state");
  const login = setCookies(response)[LOGIN_COOKIE_NAME];
  if (!state || !login) throw new Error("sign-in start gave no state or login cookie");
  return { response, state, loginCookie: `${LOGIN_COOKIE_NAME}=${login}` };
}

/** Starts a sign-in, registers claims on the fake and calls the callback. Returns the callback response. */
export async function attemptSignIn(t: TestApp, o: SignInOptions): Promise<{ response: Response; code: string; started: StartedSignIn }> {
  const started = await startSignIn(t);
  const code = `code-${started.state.slice(0, 12)}`;
  t.fakes.googleSignIn.setClaims(code, {
    sub: o.sub ?? `sub-${o.email}`,
    email: o.email,
    email_verified: o.email_verified ?? true,
    ...(o.hd === null ? {} : { hd: o.hd ?? t.config.workspaceDomain }),
    ...(o.name === undefined ? {} : { name: o.name }),
  });
  const cookie = [started.loginCookie, o.cookie].filter(Boolean).join("; ");
  const response = await t.anonymous.get(`/auth/google/callback?state=${encodeURIComponent(started.state)}&code=${encodeURIComponent(code)}`, {
    headers: { cookie },
  });
  return { response, code, started };
}

export interface SignedInClient extends TestClient {
  /** `name=value` of the session cookie. */
  readonly sessionCookie: string;
  readonly csrfToken: string;
  /** The callback response that created the session. */
  readonly callbackResponse: Response;
}

function clientFor(t: TestApp, sessionCookie: string, csrfToken: string, actor: Actor | undefined, callbackResponse: Response): SignedInClient {
  const origin = new URL(t.config.baseUrl).origin;
  const request: TestClient["request"] = (path, init = {}) => {
    const { raw, ...rest } = init;
    const method = (rest.method ?? "GET").toUpperCase();
    const headers = new Headers(rest.headers);
    headers.set("cookie", sessionCookie);
    if (!raw && !["GET", "HEAD", "OPTIONS"].includes(method)) {
      if (!headers.has("origin")) headers.set("origin", origin);
      if (!headers.has("x-csrf-token")) headers.set("x-csrf-token", csrfToken);
    }
    return t.app.fetch(new Request(origin + path, { ...rest, method, headers }));
  };
  const send = (method: string) => (path: string, body?: Record<string, unknown>, o: RequestOptions = {}) => {
    const headers: Record<string, string> = { ...o.headers };
    let encoded: string | undefined;
    if (body !== undefined) {
      if (o.format === "json") {
        headers["content-type"] = "application/json";
        encoded = JSON.stringify(body);
      } else {
        headers["content-type"] = "application/x-www-form-urlencoded";
        const fields: Record<string, string> = {};
        for (const [k, v] of Object.entries(body)) fields[k] = String(v);
        if (!o.raw && !("_csrf" in fields)) fields["_csrf"] = csrfToken;
        encoded = new URLSearchParams(fields).toString();
      }
    }
    return request(path, { method, headers, ...(encoded === undefined ? {} : { body: encoded }), raw: o.raw === true });
  };
  return {
    actor,
    sessionCookie,
    csrfToken,
    callbackResponse,
    request,
    get: (path, o = {}) => request(path, { method: "GET", headers: o.headers ?? {} }),
    post: send("POST"),
    put: send("PUT"),
    patch: send("PATCH"),
    delete: (path, o = {}) => request(path, { method: "DELETE", headers: o.headers ?? {}, raw: o.raw === true }),
  };
}

/** Finds the CSRF token in the first signed-in page that has a form (the layout's Sign out form). */
async function readCsrfToken(client: Pick<TestClient, "get">): Promise<string> {
  for (const path of ["/", "/me", "/help", "/people"]) {
    const res = await client.get(path);
    if (res.status !== 200) continue;
    const m = /name="_csrf"\s+value="([^"]+)"/.exec(await res.text());
    if (m?.[1]) return m[1];
  }
  throw new Error("no signed-in page with a CSRF field was found");
}

/**
 * Drives the real flow against the fake Google port: start, claims for a code, callback. Returns a client
 * that holds the session cookie and CSRF token. Throws when the sign-in is not accepted.
 */
export async function signIn(t: TestApp, o: SignInOptions): Promise<SignedInClient> {
  const { response } = await attemptSignIn(t, o);
  const session = setCookies(response)[SESSION_COOKIE_NAME];
  if (response.status !== 302 || !session) throw new Error(`sign-in was refused with ${response.status}`);
  const sessionCookie = `${SESSION_COOKIE_NAME}=${session}`;
  const probe = clientFor(t, sessionCookie, "", undefined, response);
  const csrfToken = await readCsrfToken(probe);
  const person = findByEmail(t.db, o.email, { activeOnly: true });
  const actor: Actor | undefined = person
    ? { personId: person.id, role: person.role, email: person.email, displayName: person.displayName, csrfToken }
    : undefined;
  return clientFor(t, sessionCookie, csrfToken, actor, response);
}

/** Signs in as a person with `role`, creating them through the registry service when they are missing. */
export async function signInAsRole(t: TestApp, role: Role): Promise<SignedInClient> {
  const email = `${role}.person@example.org`;
  let person = findByEmail(t.db, email, { activeOnly: true });
  if (!person) {
    person = insertPerson(t.db, { email, displayName: `${role} person`, role }, t.clock.now().toISOString());
  } else if (person.role !== role) {
    t.db.prepare("UPDATE people SET role = ? WHERE id = ?").run(role, person.id);
  }
  return signIn(t, { email, name: person.displayName });
}
