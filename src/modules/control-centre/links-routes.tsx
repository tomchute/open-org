import type { Context, Hono } from "hono";
import type { Clock } from "../../ports/clock.js";
import type { Db } from "../../db/connection.js";
import { requireRole } from "../../web/middleware/roles.js";
import { flash, respond } from "../../web/respond.js";
import type { AppEnv } from "../../web/types.js";
import { CsrfField } from "../../web/views/csrf-field.js";
import { Layout } from "../../web/views/layout.js";
import {
  KIND_LABELS,
  LINK_KINDS,
  LinkLimitError,
  MAX_LABEL,
  MAX_LINKS,
  MAX_URL,
  countLinks,
  createLink,
  deleteLink,
  listLinksGrouped,
  updateLink,
  validateLink,
  type LinkKind,
} from "./links.js";

const MESSAGES: Record<string, string> = {
  added: "Link added.",
  saved: "Link saved.",
  removed: "Link removed.",
  notfound: "That link no longer exists.",
  limit: `You can keep at most ${MAX_LINKS} links. Remove one before adding another.`,
};

function KindSelect(props: { selected?: LinkKind }) {
  return (
    <select name="kind" required>
      {LINK_KINDS.map((k) => (
        <option value={k} selected={k === props.selected}>
          {KIND_LABELS[k]}
        </option>
      ))}
    </select>
  );
}

function LinkFields(props: { label?: string; url?: string; kind?: LinkKind; suffix: string }) {
  const { label, url, kind, suffix } = props;
  return (
    <>
      <label for={`label-${suffix}`}>Label</label>
      <input id={`label-${suffix}`} name="label" maxlength={MAX_LABEL} required value={label ?? ""} />
      <label for={`url-${suffix}`}>Web address (https)</label>
      <input id={`url-${suffix}`} name="url" type="url" maxlength={MAX_URL} required value={url ?? ""} />
      <KindSelect {...(kind ? { selected: kind } : {})} />
    </>
  );
}

/** Admin-only link management. Messages are fixed codes; a refused value shows its reason and saves nothing. */
export function registerLinkRoutes(deps: { app: Hono<AppEnv>; db: Db; clock: Clock }): void {
  const { app, db, clock } = deps;

  function page(c: Context<AppEnv>, reason?: string, draft?: { label: string; url: string; kind: string }) {
    const actor = c.get("actor");
    if (!actor) return c.text("Please sign in.", 401);
    const groups = listLinksGrouped(db);
    const draftKind = (LINK_KINDS as readonly string[]).includes(draft?.kind ?? "") ? (draft?.kind as LinkKind) : undefined;
    const notice = flash(c, MESSAGES);
    return c.html(
      <Layout title="Links" actor={actor} {...(notice ? { notice } : {})}>
        {reason ? (
          <p class="notice error" role="alert">
            {reason}
          </p>
        ) : null}
        <p>
          {countLinks(db)} of {MAX_LINKS} links used. Links open in a new tab and never change who can open what they point at.
        </p>
        <h2>Add a link</h2>
        <form method="post" action="/links">
          <CsrfField token={actor.csrfToken} />
          <LinkFields suffix="new" label={draft?.label ?? ""} url={draft?.url ?? ""} {...(draftKind ? { kind: draftKind } : {})} />
          <button type="submit">Add link</button>
        </form>
        <h2>Existing links</h2>
        {groups.length === 0 ? <p>No links yet.</p> : null}
        {groups.map((g) => (
          <div>
            <h3>{KIND_LABELS[g.kind]}</h3>
            {g.links.map((l) => (
              <div class="link-row">
                <form method="post" action={`/links/${l.id}`}>
                  <CsrfField token={actor.csrfToken} />
                  <LinkFields suffix={String(l.id)} label={l.label} url={l.url} kind={g.kind} />
                  <button type="submit">Save</button>
                </form>
                <form method="post" action={`/links/${l.id}/delete`}>
                  <CsrfField token={actor.csrfToken} />
                  <button type="submit">Remove</button>
                </form>
              </div>
            ))}
          </div>
        ))}
      </Layout>,
      reason ? 422 : 200,
    );
  }

  async function readForm(c: Context<AppEnv>) {
    const body = (await c.req.parseBody()) as Record<string, unknown>;
    const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
    return { label: str("label"), url: str("url"), kind: str("kind") };
  }

  function parseId(raw: string | undefined): number | undefined {
    return raw !== undefined && /^[1-9][0-9]{0,9}$/.test(raw) ? Number(raw) : undefined;
  }

  app.get("/links", requireRole("admin"), (c) => page(c));

  app.post("/links", requireRole("admin"), async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.text("Please sign in.", 401);
    const form = await readForm(c);
    const v = validateLink(form);
    if (!v.ok) return respondRefused(c, v.reason, form);
    try {
      const id = createLink(db, actor.personId, v.value, clock.now());
      return respond(c, { status: 201, json: { ok: true, id }, redirectTo: "/links", msg: "added" });
    } catch (e) {
      if (e instanceof LinkLimitError) {
        return respond(c, { status: 422, json: { ok: false, error: e.message }, redirectTo: "/links", msg: "limit" });
      }
      throw e;
    }
  });

  function respondRefused(c: Context<AppEnv>, reason: string, form: { label: string; url: string; kind: string }) {
    const wantsJson = c.req.path.startsWith("/api") || (c.req.header("accept") ?? "").includes("application/json");
    if (wantsJson) return c.json({ ok: false, error: reason }, 422);
    return page(c, reason, form);
  }

  app.post("/links/:id", requireRole("admin"), async (c) => {
    const id = parseId(c.req.param("id"));
    const form = await readForm(c);
    const v = validateLink(form);
    if (!v.ok) return respondRefused(c, v.reason, form);
    if (id === undefined || !updateLink(db, id, v.value, clock.now())) {
      return respond(c, { status: 404, json: { ok: false, error: "not found" }, redirectTo: "/links", msg: "notfound" });
    }
    return respond(c, { json: { ok: true }, redirectTo: "/links", msg: "saved" });
  });

  app.post("/links/:id/delete", requireRole("admin"), (c) => {
    const id = parseId(c.req.param("id"));
    if (id === undefined || !deleteLink(db, id)) {
      return respond(c, { status: 404, json: { ok: false, error: "not found" }, redirectTo: "/links", msg: "notfound" });
    }
    return respond(c, { json: { ok: true }, redirectTo: "/links", msg: "removed" });
  });
}
