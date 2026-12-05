import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types.js";

export interface PublicPaths {
  add(method: string, path: string): void;
  has(method: string, path: string): boolean;
}

/** Paths reachable signed out: `/healthz`, `/static/` and whatever a module registers. Deny by default. */
export function createPublicPaths(): PublicPaths {
  const registered = new Set<string>();
  const key = (method: string, path: string): string => `${method.toUpperCase()} ${path}`;
  return {
    add: (method, path) => void registered.add(key(method, path)),
    has(method, path) {
      if (path === "/healthz" || path.startsWith("/static/")) return true;
      const m = method.toUpperCase() === "HEAD" ? "GET" : method;
      return registered.has(key(m, path));
    },
  };
}

export function isApiPath(path: string): boolean {
  return path === "/api" || path.startsWith("/api/");
}

export function authGate(publicPaths: PublicPaths): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (publicPaths.has(c.req.method, c.req.path) || c.get("actor")) return next();
    const m = c.req.method;
    if ((m === "GET" || m === "HEAD") && !isApiPath(c.req.path)) return c.redirect("/login", 302);
    return c.json({ error: "unauthenticated" }, 401);
  };
}
