import type { ModuleContext } from "../../web/module.js";
import { requireRole } from "../../web/middleware/roles.js";
import { flash } from "../../web/respond.js";
import { CsrfField } from "../../web/views/csrf-field.js";
import { Layout } from "../../web/views/layout.js";
import { ROLES, type Actor, type Role } from "../../web/types.js";
import { REGISTRY_MESSAGES } from "./api-routes.js";
import { recent, type HistoryEntry } from "./history.js";
import { listTools, type ToolDef } from "./known-tools.js";
import { listLinks, type Link } from "./linked-accounts.js";
import { getTimeZone } from "../settings/settings.js";
import { formatTime } from "../../web/time.js";
import { getPerson, listPeople, type Person } from "./people.js";

const ROLE_LABEL: Record<Role, string> = { admin: "Admin", board: "Board member", team: "Team member" };

function ToolCard(props: { tool: ToolDef; link: Link | undefined; actor: Actor }) {
  const { tool, link, actor } = props;
  return (
    <section class="card">
      <h3>{tool.label}</h3>
      {link ? <p>{`Linked as ${link.username} (${link.externalId})`}</p> : <p>Not linked</p>}
      {tool.id === "discord" ? (
        link ? (
          <form method="post" action="/me/links/discord/delete">
            <CsrfField token={actor.csrfToken} />
            <button type="submit">Remove</button>
          </form>
        ) : (
          <form method="post" action="/link/discord/start">
            <CsrfField token={actor.csrfToken} />
            <button type="submit">Link Discord</button>
          </form>
        )
      ) : (
        <p>An Admin manages this link.</p>
      )}
    </section>
  );
}

function MePage(props: { person: Person; links: Link[]; actor: Actor; notice: string | undefined }) {
  const { person, links, actor, notice } = props;
  return (
    <Layout title="My record" actor={actor} {...(notice ? { notice } : {})}>
      <dl>
        <dt>Name</dt>
        <dd>{person.displayName}</dd>
        <dt>Email</dt>
        <dd>{person.email}</dd>
        <dt>Role</dt>
        <dd>{ROLE_LABEL[person.role]}</dd>
      </dl>
      <h2>Linked accounts</h2>
      {listTools().map((tool) => (
        <ToolCard tool={tool} link={links.find((l) => l.tool === tool.id)} actor={actor} />
      ))}
    </Layout>
  );
}

function PeoplePage(props: { people: { person: Person; discord: boolean }[]; actor: Actor; notice: string | undefined }) {
  const { people, actor, notice } = props;
  return (
    <Layout title="People" actor={actor} {...(notice ? { notice } : {})}>
      <form method="post" action="/sync/run">
        <CsrfField token={actor.csrfToken} />
        <button type="submit">Sync now</button>
      </form>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Role</th>
            <th>Status</th>
            <th>Discord linked</th>
          </tr>
        </thead>
        <tbody>
          {people.map(({ person, discord }) => (
            <tr>
              <td>
                <a href={`/people/${person.id}`}>{person.displayName}</a>
              </td>
              <td>{ROLE_LABEL[person.role]}</td>
              <td>{person.active ? "Active" : "Inactive"}</td>
              <td>{discord ? "Yes" : "No"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Layout>
  );
}

function detailText(detail: Record<string, unknown>): string {
  return Object.entries(detail)
    .filter(([, v]) => typeof v === "string" || typeof v === "number")
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(", ");
}

function PersonPage(props: { person: Person; links: Link[]; history: HistoryEntry[]; actor: Actor; notice: string | undefined; timeZone: string }) {
  const { person, links, history, actor, notice, timeZone } = props;
  const base = `/people/${person.id}`;
  return (
    <Layout title={person.displayName} actor={actor} {...(notice ? { notice } : {})}>
      <dl>
        <dt>Email</dt>
        <dd>{person.email}</dd>
        <dt>Directory ID</dt>
        <dd>{person.googleId ?? "Not yet synced"}</dd>
        <dt>Status</dt>
        <dd>{person.active ? "Active" : `Inactive${person.inactiveReason ? ` (${person.inactiveReason})` : ""}`}</dd>
        <dt>Role</dt>
        <dd>{ROLE_LABEL[person.role]}</dd>
      </dl>
      <form method="post" action={`${base}/role`}>
        <CsrfField token={actor.csrfToken} />
        <label for="role">Role</label>
        <select id="role" name="role">
          {ROLES.map((r) =>
            r === person.role ? (
              <option value={r} selected>
                {ROLE_LABEL[r]}
              </option>
            ) : (
              <option value={r}>{ROLE_LABEL[r]}</option>
            ),
          )}
        </select>
        <button type="submit">Change role</button>
      </form>
      <h2>Linked accounts</h2>
      {listTools().map((tool) => {
        const link = links.find((l) => l.tool === tool.id);
        return (
          <section class="card">
            <h3>{tool.label}</h3>
            {link ? (
              <p>{`${link.username} (${link.externalId}), ${link.verified ? "verified" : "not verified"}${person.active ? "" : ", inactive"}`}</p>
            ) : (
              <p>Not linked</p>
            )}
            {tool.adminEditable ? (
              <form method="post" action={`${base}/links/${tool.id}`}>
                <CsrfField token={actor.csrfToken} />
                <label for={`u-${tool.id}`}>Username</label>
                <input id={`u-${tool.id}`} name="username" type="text" maxlength={100} required value={link?.username ?? ""} />
                <label for={`i-${tool.id}`}>ID</label>
                <input id={`i-${tool.id}`} name="externalId" type="text" maxlength={64} required value={link?.externalId ?? ""} />
                <button type="submit">{link ? "Change" : "Add"}</button>
              </form>
            ) : null}
            {link ? (
              <form method="post" action={`${base}/links/${tool.id}/delete`}>
                <CsrfField token={actor.csrfToken} />
                <button type="submit">Remove</button>
              </form>
            ) : null}
          </section>
        );
      })}
      <h2>History</h2>
      {history.length === 0 ? (
        <p>No changes recorded.</p>
      ) : (
        <ul>
          {history.map((h) => (
            <li>{`${formatTime(h.at, timeZone)} ${h.kind} by ${h.actorName ?? "the system"} ${detailText(h.detail)}`.trim()}</li>
          ))}
        </ul>
      )}
    </Layout>
  );
}

export function registerPages(ctx: ModuleContext): void {
  const { app, db } = ctx;
  const admin = requireRole("admin");
  const anyone = requireRole("admin", "board", "team");

  app.get("/me", anyone, (c) => {
    const actor = c.get("actor") as Actor;
    const person = getPerson(db, actor.personId);
    if (!person) return c.text("Not found.", 404);
    return c.html(<MePage person={person} links={listLinks(db, person.id)} actor={actor} notice={flash(c, REGISTRY_MESSAGES)} />);
  });

  app.get("/people", admin, (c) => {
    const actor = c.get("actor") as Actor;
    const people = listPeople(db).map((person) => ({ person, discord: listLinks(db, person.id).some((l) => l.tool === "discord") }));
    return c.html(<PeoplePage people={people} actor={actor} notice={flash(c, REGISTRY_MESSAGES)} />);
  });

  app.get("/people/:id", admin, (c) => {
    const actor = c.get("actor") as Actor;
    const raw = c.req.param("id");
    const person = /^[0-9]{1,9}$/.test(raw) ? getPerson(db, Number(raw)) : undefined;
    if (!person) return c.text("Not found.", 404);
    return c.html(
      <PersonPage person={person} links={listLinks(db, person.id)} history={recent(db, person.id, 20)} actor={actor} notice={flash(c, REGISTRY_MESSAGES)} timeZone={getTimeZone(db)} />,
    );
  });
}
