import { JWT } from "google-auth-library";
import type { DirectoryUser, GoogleDirectoryPort } from "../../ports/google-directory.js";
import { DirectoryError } from "../../ports/index.js";

/**
 * Real Google directory adapter: a service account with domain-wide delegation, impersonating one admin,
 * reading the Admin SDK Directory users list with `fetch`.
 *
 * UNVERIFIED against current Google documentation (owner live checklist, see the plan 07 summary). Every
 * assumption about the Directory API lives in this file so a wrong one is a one-file fix:
 *   - the scope string below is the only scope Phase 1 needs (D-02);
 *   - the endpoint, the query parameters (customer, maxResults, orderBy, projection, fields, pageToken);
 *   - the maximum page size of 500;
 *   - the response shape: `users[]` with `id`, `primaryEmail`, `name.fullName`, `suspended`, `archived`,
 *     and `nextPageToken`; a missing `suspended` or `archived` means false;
 *   - HTTP 401 and 403 mean "delegation or admin privilege refused";
 *   - token failures of kind `invalid_grant` or `unauthorized_client` mean the same.
 */
export const DIRECTORY_SCOPES = ["https://www.googleapis.com/auth/admin.directory.user.readonly"] as const;

const USERS_URL = "https://admin.googleapis.com/admin/directory/v1/users"; // unverified
const FIELDS = "users(id,primaryEmail,name/fullName,suspended,archived),nextPageToken"; // unverified
const MAX_PAGE_SIZE = 500; // unverified
const REQUEST_TIMEOUT_MS = 30_000;

/** The slice of google-auth-library's JWT this adapter uses. */
export interface JwtLike {
  getAccessToken(): Promise<{ token?: string | null | undefined } | string | null | undefined>;
}

export interface JwtOptions {
  email: string;
  key: string;
  scopes: string[];
  subject: string;
}

export interface GoogleDirectoryOptions {
  /** The service-account key JSON (text, or the already parsed object). Never logged or returned. */
  serviceAccountKey: string | { client_email: string; private_key: string };
  /** The admin the service account impersonates. */
  delegatedAdminEmail: string;
  /** Tests: a ready JWT client. */
  jwt?: JwtLike;
  /** Tests: builds the JWT client from the parsed key, so the scopes and subject can be asserted. */
  createJwt?: (o: JwtOptions) => JwtLike;
  fetch?: typeof fetch;
  pageSize?: number;
}

const MESSAGES = {
  auth: "Google refused the directory request.",
  unreachable: "Cannot reach Google from this server.",
  unknown: "Google returned an unexpected answer.",
  badKey: "The service account key is not valid.",
} as const;

function parseKey(raw: GoogleDirectoryOptions["serviceAccountKey"]): { email: string; key: string } {
  try {
    const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as { client_email?: unknown; private_key?: unknown };
    if (typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") throw new Error("shape");
    return { email: parsed.client_email, key: parsed.private_key };
  } catch {
    throw new DirectoryError("auth", MESSAGES.badKey);
  }
}

const NETWORK_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "ABORT_ERR"]);

/** Classifies a token failure without ever reading the message into the result. */
function classifyTokenFailure(err: unknown): DirectoryError {
  const e = err as { code?: unknown; message?: unknown; response?: { data?: { error?: unknown } }; cause?: { code?: unknown } } | null;
  const apiError = e?.response?.data?.error;
  const text = `${typeof apiError === "string" ? apiError : ""} ${typeof e?.message === "string" ? e.message : ""}`;
  if (/invalid_grant|unauthorized_client/.test(text)) return new DirectoryError("auth", MESSAGES.auth);
  const code = typeof e?.code === "string" ? e.code : typeof e?.cause?.code === "string" ? e.cause.code : "";
  if (NETWORK_CODES.has(code) || (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError"))) {
    return new DirectoryError("unreachable", MESSAGES.unreachable);
  }
  return new DirectoryError("unknown", MESSAGES.unknown);
}

function mapUser(raw: unknown): DirectoryUser {
  const u = raw as { id?: unknown; primaryEmail?: unknown; name?: { fullName?: unknown }; suspended?: unknown; archived?: unknown };
  if ((typeof u?.id !== "string" && typeof u?.id !== "number") || typeof u.primaryEmail !== "string" || u.primaryEmail === "") {
    throw new DirectoryError("unknown", MESSAGES.unknown);
  }
  const fullName = typeof u.name?.fullName === "string" && u.name.fullName.trim() !== "" ? u.name.fullName : u.primaryEmail;
  return {
    id: String(u.id),
    primaryEmail: u.primaryEmail,
    fullName,
    suspended: u.suspended === true,
    archived: u.archived === true,
  };
}

export function createGoogleDirectoryPort(opts: GoogleDirectoryOptions): GoogleDirectoryPort {
  const doFetch = opts.fetch ?? fetch;
  const pageSize = Math.min(Math.max(1, Math.floor(opts.pageSize ?? MAX_PAGE_SIZE)), MAX_PAGE_SIZE);
  let jwt: JwtLike | undefined = opts.jwt;

  function client(): JwtLike {
    if (jwt) return jwt;
    const { email, key } = parseKey(opts.serviceAccountKey);
    const o: JwtOptions = { email, key, scopes: [...DIRECTORY_SCOPES], subject: opts.delegatedAdminEmail };
    jwt = opts.createJwt ? opts.createJwt(o) : new JWT({ email: o.email, key: o.key, scopes: o.scopes, subject: o.subject });
    return jwt;
  }

  async function accessToken(): Promise<string> {
    let result: Awaited<ReturnType<JwtLike["getAccessToken"]>>;
    try {
      result = await client().getAccessToken();
    } catch (err) {
      if (err instanceof DirectoryError) throw err;
      throw classifyTokenFailure(err);
    }
    const token = typeof result === "string" ? result : result?.token;
    if (!token) throw new DirectoryError("auth", MESSAGES.auth);
    return token;
  }

  return {
    async listUsersPage({ pageToken }) {
      const token = await accessToken();
      const url = new URL(USERS_URL);
      url.searchParams.set("customer", "my_customer");
      url.searchParams.set("maxResults", String(pageSize));
      url.searchParams.set("orderBy", "email");
      url.searchParams.set("projection", "basic");
      url.searchParams.set("fields", FIELDS);
      if (pageToken !== undefined) url.searchParams.set("pageToken", pageToken);

      let res: Response;
      try {
        res = await doFetch(url, {
          method: "GET",
          headers: { authorization: `Bearer ${token}`, accept: "application/json" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch {
        throw new DirectoryError("unreachable", MESSAGES.unreachable);
      }
      if (res.status === 401 || res.status === 403) throw new DirectoryError("auth", MESSAGES.auth);
      if (!res.ok) throw new DirectoryError("unknown", MESSAGES.unknown);

      let body: { users?: unknown; nextPageToken?: unknown };
      try {
        body = (await res.json()) as typeof body;
      } catch {
        throw new DirectoryError("unknown", MESSAGES.unknown);
      }
      const rawUsers = body.users === undefined ? [] : body.users;
      if (!Array.isArray(rawUsers)) throw new DirectoryError("unknown", MESSAGES.unknown);
      const users = rawUsers.map(mapUser);
      return typeof body.nextPageToken === "string" && body.nextPageToken !== "" ? { users, nextPageToken: body.nextPageToken } : { users };
    },
  };
}
