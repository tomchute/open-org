import type { MiddlewareHandler } from "hono";
import type { Config } from "../../config/index.js";
import type { AppEnv } from "../types.js";

export const CONTENT_SECURITY_POLICY = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export function securityHeaders(config: Pick<Config, "baseUrl">): MiddlewareHandler<AppEnv> {
  const https = new URL(config.baseUrl).protocol === "https:";
  return async (c, next) => {
    await next();
    c.res.headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    c.res.headers.set("X-Content-Type-Options", "nosniff");
    c.res.headers.set("Referrer-Policy", "same-origin");
    if (!c.req.path.startsWith("/static/")) c.res.headers.set("Cache-Control", "no-store");
    if (https) c.res.headers.set("Strict-Transport-Security", "max-age=31536000");
  };
}
