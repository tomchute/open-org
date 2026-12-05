import type { Panel } from "../../web/panels.js";
import { KIND_LABELS, listLinksGrouped } from "./links.js";

/** The Links panel: native links grouped by kind. A link never changes access to what it points at. */
export const linksPanel: Panel = {
  id: "links",
  title: "Links",
  roles: ["admin", "board", "team"],
  order: 20,
  render({ actor, db }) {
    const groups = listLinksGrouped(db);
    const manage =
      actor.role === "admin" ? (
        <p>
          <a href="/links">Manage links</a>
        </p>
      ) : null;
    if (groups.length === 0) {
      return actor.role === "admin" ? (
        <div>
          <p>
            No links yet. <a href="/links">Add the first link</a>
          </p>
        </div>
      ) : (
        <p>Your Admin has not added any links yet</p>
      );
    }
    return (
      <div>
        {groups.map((g) => (
          <div class="link-group">
            <h3>{KIND_LABELS[g.kind]}</h3>
            <ul>
              {g.links.map((l) => (
                <li>
                  <a href={l.url} target="_blank" rel="noopener noreferrer">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {manage}
      </div>
    );
  },
};
