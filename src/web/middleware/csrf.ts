import { createHash, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import type { Config } from "../../config/index.js";
import type { PublicPaths } from "./auth-gate.js";
import type { AppEnv } from "../types.js";

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function sameString(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Applies to POST, PUT, PATCH and DELETE. Origin (or, without it, Sec-Fetch-Site) is checked on every such
 * request, public routes included; the per-session token (form field `_csrf` or header `x-csrf-token`) on
 * every non-public one. A failure is 403 before any handler runs.
 */
export function csrf(config: Pick<Config, "baseUrl">, publicPaths: PublicPaths): MiddlewareHandler<AppEnv> {
  const origin = new URL(config.baseUrl).origin;
  const deny = (c: Parameters<MiddlewareHandler<AppEnv>>[0]) => c.json({ error: "forbidden" }, 403);
  return async (c, next) => {
    if (!UNSAFE.has(c.req.method)) return next();
    const given = c.req.header("origin");
    if (given !== undefined) {
      if (given !== origin) return deny(c);
    } else if (c.req.header("sec-fetch-site") === "cross-site") {
      return deny(c);
    }
    if (publicPaths.has(c.req.method, c.req.path)) return next();
    const actor = c.get("actor");
    if (!actor) return deny(c);
    let token = c.req.header("x-csrf-token");
    if (token === undefined) {
      const type = c.req.header("content-type") ?? "";
      if (type.startsWith("application/x-www-form-urlencoded") || type.startsWith("multipart/form-data")) {
        try {
          const body = await c.req.parseBody();
          const field = body["_csrf"];
          if (typeof field === "string") token = field;
        } catch {
          return deny(c);
        }
      }
    }
    if (token === undefined || actor.csrfToken === "" || !sameString(token, actor.csrfToken)) return deny(c);
    return next();
  };
}
