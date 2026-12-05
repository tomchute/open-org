import type { Context } from "hono";
import { isApiPath } from "./middleware/auth-gate.js";

export interface RespondOptions {
  /** Status for the JSON answer. Default 200. */
  status?: number;
  /** Body for the JSON answer. */
  json: unknown;
  /** Same-site path for the browser redirect (303). Must start with a single "/". */
  redirectTo: string;
  /** A short message code appended as `?msg=<code>`; shown only if the page maps it with `flash`. */
  msg?: string;
}

function wantsJson(c: Context): boolean {
  return isApiPath(c.req.path) || (c.req.header("accept") ?? "").includes("application/json");
}

/** JSON for /api paths and clients that ask for it; otherwise a 303 redirect with an optional message code. */
export function respond(c: Context, opts: RespondOptions): Response {
  if (wantsJson(c)) return c.json(opts.json as never, (opts.status ?? 200) as never);
  if (!opts.redirectTo.startsWith("/") || opts.redirectTo.startsWith("//") || opts.redirectTo.includes("\\")) {
    throw new Error("respond: redirectTo must be a path on this site");
  }
  const url = new URL(opts.redirectTo, "http://placeholder.invalid");
  if (opts.msg !== undefined) url.searchParams.set("msg", opts.msg);
  return c.redirect(url.pathname + url.search + url.hash, 303);
}

/**
 * Reads `?msg=` against a fixed map of code to text. An unknown code gives undefined, so nothing from the
 * query string is ever reflected into a page.
 */
export function flash(c: Context, map: Record<string, string>): string | undefined {
  const code = c.req.query("msg");
  if (code === undefined || !Object.hasOwn(map, code)) return undefined;
  return map[code];
}
