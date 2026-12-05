import { describe, expect, it } from "vitest";
import { SENTINELS } from "../../../test/helpers/config.js";
import { DirectoryError } from "../../ports/index.js";
import { createGoogleDirectoryPort, DIRECTORY_SCOPES, type JwtLike, type JwtOptions } from "./directory.js";

const KEY = JSON.stringify({ client_email: "svc@project-example.iam.example.test", private_key: SENTINELS.privateKey });
const ADMIN = "directory.admin@example.org";
const TOKEN = "ya29.SENTINEL-access-token";

const goodJwt: JwtLike = { getAccessToken: () => Promise.resolve({ token: TOKEN }) };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function port(fetchImpl: typeof fetch, extra: { jwt?: JwtLike; pageSize?: number } = {}) {
  return createGoogleDirectoryPort({
    serviceAccountKey: KEY,
    delegatedAdminEmail: ADMIN,
    jwt: extra.jwt ?? goodJwt,
    fetch: fetchImpl,
    ...(extra.pageSize === undefined ? {} : { pageSize: extra.pageSize }),
  });
}

async function failure(p: Promise<unknown>): Promise<DirectoryError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(DirectoryError);
    return e as DirectoryError;
  }
  throw new Error("expected a failure");
}

describe("google directory adapter", () => {
  it("AC-3.10 the JWT client is built with exactly one scope, directory read-only, and the subject is the configured delegated admin email", async () => {
    const seen: JwtOptions[] = [];
    const p = createGoogleDirectoryPort({
      serviceAccountKey: KEY,
      delegatedAdminEmail: ADMIN,
      createJwt: (o) => {
        seen.push(o);
        return goodJwt;
      },
      fetch: () => Promise.resolve(jsonResponse({ users: [] })),
    });
    await p.listUsersPage({});
    expect(DIRECTORY_SCOPES).toEqual(["https://www.googleapis.com/auth/admin.directory.user.readonly"]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.scopes).toEqual(["https://www.googleapis.com/auth/admin.directory.user.readonly"]);
    expect(seen[0]?.subject).toBe(ADMIN);
    expect(seen[0]?.email).toBe("svc@project-example.iam.example.test");
  });

  it("a response of two pages is returned page by page with the next token, user IDs kept as strings", async () => {
    const urls: URL[] = [];
    const headers: (string | null)[] = [];
    const fetchImpl: typeof fetch = (input, init) => {
      const url = new URL(String(input));
      urls.push(url);
      headers.push(new Headers(init?.headers).get("authorization"));
      return Promise.resolve(
        url.searchParams.get("pageToken") === null
          ? jsonResponse({ users: [{ id: "100000000000000000001", primaryEmail: "a@example.org", name: { fullName: "A One" } }], nextPageToken: "tok2" })
          : jsonResponse({ users: [{ id: 12345, primaryEmail: "b@example.org", name: { fullName: "B Two" }, suspended: true }] }),
      );
    };
    const p = port(fetchImpl);
    const first = await p.listUsersPage({});
    expect(first.nextPageToken).toBe("tok2");
    expect(first.users[0]?.id).toBe("100000000000000000001");
    const second = await p.listUsersPage({ pageToken: "tok2" });
    expect(second.nextPageToken).toBeUndefined();
    expect(second.users).toEqual([{ id: "12345", primaryEmail: "b@example.org", fullName: "B Two", suspended: true, archived: false }]);
    expect(urls[0]?.origin + urls[0]?.pathname).toBe("https://admin.googleapis.com/admin/directory/v1/users");
    expect(urls[0]?.searchParams.get("customer")).toBe("my_customer");
    expect(urls[0]?.searchParams.get("maxResults")).toBe("500");
    expect(urls[1]?.searchParams.get("pageToken")).toBe("tok2");
    expect(headers[0]).toBe(`Bearer ${TOKEN}`);
  });

  it("401 and 403 and an invalid_grant token failure throw an auth DirectoryError; a refused connection throws unreachable; other statuses throw unknown", async () => {
    for (const status of [401, 403]) {
      const err = await failure(port(() => Promise.resolve(jsonResponse({ error: "x" }, status))).listUsersPage({}));
      expect(err.kind).toBe("auth");
    }
    const grant: JwtLike = {
      getAccessToken: () => Promise.reject(Object.assign(new Error("invalid_grant: Not a valid email"), { response: { data: { error: "invalid_grant" } } })),
    };
    expect((await failure(port(() => Promise.resolve(jsonResponse({})), { jwt: grant }).listUsersPage({}))).kind).toBe("auth");
    const unauth: JwtLike = { getAccessToken: () => Promise.reject(new Error("unauthorized_client")) };
    expect((await failure(port(() => Promise.resolve(jsonResponse({})), { jwt: unauth }).listUsersPage({}))).kind).toBe("auth");

    const refused = () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }));
    expect((await failure(port(refused).listUsersPage({}))).kind).toBe("unreachable");
    const tokenRefused: JwtLike = { getAccessToken: () => Promise.reject(Object.assign(new Error("connect"), { code: "ECONNREFUSED" })) };
    expect((await failure(port(() => Promise.resolve(jsonResponse({})), { jwt: tokenRefused }).listUsersPage({}))).kind).toBe("unreachable");

    for (const status of [400, 404, 429, 500, 503]) {
      expect((await failure(port(() => Promise.resolve(jsonResponse({}, status))).listUsersPage({}))).kind).toBe("unknown");
    }
    expect((await failure(port(() => Promise.resolve(new Response("not json", { status: 200 }))).listUsersPage({}))).kind).toBe("unknown");
    expect((await failure(port(() => Promise.resolve(jsonResponse({ users: [{ id: "1" }] }))).listUsersPage({}))).kind).toBe("unknown");
  });

  it("no thrown message contains the private key, the client email or a token", async () => {
    const leaky: JwtLike = {
      getAccessToken: () => Promise.reject(new Error(`boom ${SENTINELS.privateKey} svc@project-example.iam.example.test ${TOKEN}`)),
    };
    const cases: Promise<unknown>[] = [
      port(() => Promise.resolve(jsonResponse({ detail: `${TOKEN} ${SENTINELS.privateKey}` }, 403))).listUsersPage({}),
      port(() => Promise.resolve(jsonResponse({ detail: TOKEN }, 500))).listUsersPage({}),
      port(() => Promise.reject(new Error(`${TOKEN} ${KEY}`))).listUsersPage({}),
      port(() => Promise.resolve(jsonResponse({})), { jwt: leaky }).listUsersPage({}),
      createGoogleDirectoryPort({ serviceAccountKey: `{"private_key": "${SENTINELS.privateKey}"`, delegatedAdminEmail: ADMIN }).listUsersPage({}),
    ];
    for (const c of cases) {
      const err = await failure(c);
      for (const secret of [SENTINELS.privateKey, "SENTINEL-service-account-key-0002", "svc@project-example.iam.example.test", TOKEN]) {
        expect(err.message).not.toContain(secret);
        expect(String(err.stack)).not.toContain("SENTINEL-service-account-key-0002");
      }
    }
  });

  it("a missing suspended or archived field is read as false", async () => {
    const p = port(() => Promise.resolve(jsonResponse({ users: [{ id: "7", primaryEmail: "c@example.org", name: { fullName: "C" } }, { id: "8", primaryEmail: "d@example.org", archived: true }] })));
    const { users } = await p.listUsersPage({});
    expect(users[0]).toMatchObject({ suspended: false, archived: false });
    expect(users[1]).toMatchObject({ suspended: false, archived: true, fullName: "d@example.org" });
  });
});
