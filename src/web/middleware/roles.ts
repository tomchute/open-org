import type { MiddlewareHandler } from "hono";
import type { AppEnv, Role } from "../types.js";
import { isApiPath } from "./auth-gate.js";

/** 401 if there is no actor, 403 if the actor's role is not listed. JSON under /api, plain text elsewhere. */
export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const actor = c.get("actor");
    const api = isApiPath(c.req.path);
    if (!actor) return api ? c.json({ error: "unauthenticated" }, 401) : c.text("Please sign in.", 401);
    if (!roles.includes(actor.role)) return api ? c.json({ error: "forbidden" }, 403) : c.text("You do not have access to this page.", 403);
    return next();
  };
}
