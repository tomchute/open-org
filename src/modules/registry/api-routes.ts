import type { Context } from "hono";
import type { ModuleContext } from "../../web/module.js";
import { requireRole } from "../../web/middleware/roles.js";
import { respond } from "../../web/respond.js";
import type { Actor, Role } from "../../web/types.js";
import { ROLES } from "../../web/types.js";
import type { AppEnv } from "../../web/types.js";
import { recent, type HistoryEntry } from "./history.js";
import { adminUpsertLink, findByExternalId, listLinks, removeLink } from "./linked-accounts.js";
import { getPerson, listPeople, RegistryError, setRole, type Person } from "./people.js";

type Ctx = Context<AppEnv>;

export interface PersonJson {
  id: number;
  googleId: string | null;
  googleSub: string | null;
  email: string;
  displayName: string;
  role: Role;
  active: boolean;
  links: { tool: string; username: string; externalId: string; verified: boolean; source: string; active: boolean }[];
  history?: HistoryEntry[];
}

export function personJson(ctx: ModuleContext, p: Person): PersonJson {
  return {
    id: p.id,
    googleId: p.googleId,
    googleSub: p.googleSub,
    email: p.email,
    displayName: p.displayName,
    role: p.role,
    active: p.active,
    links: listLinks(ctx.db, p.id).map((l) => ({
      tool: l.tool,
      username: l.username,
      externalId: l.externalId,
      verified: l.verified,
      source: l.source,
      active: p.active,
    })),
  };
}

/** Message codes shared with the pages (fixed map, never reflected from the request). */
export const REGISTRY_MESSAGES: Record<string, string> = {
  role_changed: "Role updated.",
  link_saved: "Link saved.",
  link_removed: "Link removed.",
  sync_ok: "The directory sync finished.",
  sync_failed: "The directory sync did not finish and nothing was changed. The reason is on the Status panel on Home.",
  last_admin: "There must always be at least one active Admin.",
  duplicate_external_id: "That ID is already linked to another person.",
  already_linked: "That account is already linked; remove it first.",
  discord_not_admin_editable: "The person must link their own Discord account.",
  unknown_tool: "That tool is not known.",
  not_found: "That record or link was not found.",
  invalid: "That value is not valid.",
  subject_mismatch: "That change is not allowed.",
};

const PLAIN: Record<string, string> = {
  last_admin: "There must always be at least one active Admin.",
  duplicate_external_id: "That ID is already linked to another person.",
  already_linked: "That account is already linked; remove it first.",
  discord_not_admin_editable: "The person must link their own Discord account themselves; an Admin can only remove it.",
  unknown_tool: "That tool is not known or cannot be edited by an Admin.",
  not_found: "Not found.",
  invalid: "That value is not valid.",
  subject_mismatch: "That change is not allowed.",
};

function actorOf(c: Ctx): Actor {
  return c.get("actor") as Actor;
}

function parseId(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^[0-9]{1,9}$/.test(raw)) return undefined;
  return Number(raw);
}

/** Reads a request body as a flat string map (JSON or form). Only named fields are ever used by callers. */
async function readBody(c: Ctx): Promise<Record<string, string>> {
  const type = c.req.header("content-type") ?? "";
  const out: Record<string, string> = {};
  try {
    if (type.includes("application/json")) {
      const body = (await c.req.json()) as unknown;
      if (body && typeof body === "object") {
        for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
          if (typeof v === "string") out[k] = v;
          else if (typeof v === "number") out[k] = String(v);
        }
      }
    } else {
      const body = await c.req.parseBody();
      for (const [k, v] of Object.entries(body)) if (typeof v === "string") out[k] = v;
    }
  } catch {
    return {};
  }
  return out;
}

function fail(c: Ctx, redirectTo: string, e: unknown): Response {
  if (e instanceof RegistryError) {
    return respond(c, { status: e.status, json: { error: e.code, message: PLAIN[e.code] ?? "Not allowed." }, redirectTo, msg: e.code });
  }
  throw e;
}

export function registerApiRoutes(ctx: ModuleContext): void {
  const { app, db, clock } = ctx;
  const admin = requireRole("admin");
  const anyone = requireRole("admin", "board", "team");
  const now = () => clock.now().toISOString();

  app.get("/api/me", anyone, (c) => {
    const person = getPerson(db, actorOf(c).personId);
    if (!person) return c.json({ error: "not_found" }, 404);
    return c.json(personJson(ctx, person));
  });

  app.get("/api/people", admin, (c) => c.json({ people: listPeople(db).map((p) => personJson(ctx, p)) }));

  app.get("/api/people/:id", admin, (c) => {
    const id = parseId(c.req.param("id"));
    const person = id === undefined ? undefined : getPerson(db, id);
    if (!person) return c.json({ error: "not_found" }, 404);
    return c.json({ ...personJson(ctx, person), history: recent(db, person.id, 20) });
  });

  app.get("/api/registry/lookup", admin, (c) => {
    const tool = c.req.query("tool");
    const id = c.req.query("id");
    if (!tool || !id) return c.json({ error: "invalid", message: "tool and id are required" }, 400);
    const found = findByExternalId(db, tool, id);
    if (!found) return c.json({ error: "not_found" }, 404);
    return c.json(personJson(ctx, found.person));
  });

  app.post("/people/:id/role", admin, async (c) => {
    const id = parseId(c.req.param("id"));
    const back = id === undefined ? "/people" : `/people/${id}`;
    const body = await readBody(c);
    const role = body["role"] as Role | undefined;
    try {
      if (id === undefined) throw new RegistryError("not_found");
      if (!role || !ROLES.includes(role)) throw new RegistryError("invalid", "Unknown role.");
      setRole(db, actorOf(c).personId, id, role, now());
    } catch (e) {
      return fail(c, back, e);
    }
    return respond(c, { json: { ok: true }, redirectTo: back, msg: "role_changed" });
  });

  app.post("/people/:id/links/:tool", admin, async (c) => {
    const id = parseId(c.req.param("id"));
    const back = id === undefined ? "/people" : `/people/${id}`;
    const body = await readBody(c);
    try {
      if (id === undefined) throw new RegistryError("not_found");
      adminUpsertLink(db, actorOf(c).personId, id, c.req.param("tool"), { username: body["username"] ?? "", externalId: body["externalId"] ?? "" }, now());
    } catch (e) {
      return fail(c, back, e);
    }
    return respond(c, { json: { ok: true }, redirectTo: back, msg: "link_saved" });
  });

  app.post("/people/:id/links/:tool/delete", admin, (c) => {
    const id = parseId(c.req.param("id"));
    const back = id === undefined ? "/people" : `/people/${id}`;
    try {
      if (id === undefined) throw new RegistryError("not_found");
      removeLink(db, actorOf(c).personId, id, c.req.param("tool"), now());
    } catch (e) {
      return fail(c, back, e);
    }
    return respond(c, { json: { ok: true }, redirectTo: back, msg: "link_removed" });
  });

  app.post("/me/links/discord/delete", anyone, (c) => {
    const actor = actorOf(c);
    try {
      removeLink(db, actor.personId, actor.personId, "discord", now());
    } catch (e) {
      return fail(c, "/me", e);
    }
    return respond(c, { json: { ok: true }, redirectTo: "/me", msg: "link_removed" });
  });
}
