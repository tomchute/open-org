import type { Panel } from "../../web/panels.js";
import { CsrfField } from "../../web/views/csrf-field.js";
import { buildStatus, formatTime, statusTimeZone, type Line } from "./status.js";

function lineText(l: Line): string {
  if (l.state === "connected") return "Connected";
  if (l.state === "not_set_up") return "Not set up";
  return `Problem: ${l.message}`;
}

function StatusLine(props: { name: string; line: Line; tz: string }) {
  const { name, line, tz } = props;
  return (
    <li class={`status-line status-${line.state}`}>
      <strong>{name}</strong>: {lineText(line)}
      {line.state === "not_set_up" && line.message ? <span class="muted"> ({line.message})</span> : null}
      {line.checkedAt ? <span class="muted"> (checked {formatTime(line.checkedAt, tz)})</span> : null}
    </li>
  );
}

/** The Status panel (Admin only). It shows stored facts and makes no call to Google, Discord or Claude. */
export const statusPanel: Panel = {
  id: "status",
  title: "Status",
  roles: ["admin"],
  order: 10,
  render({ actor, db, config, clock }) {
    const s = buildStatus({ db, config, clock });
    const tz = statusTimeZone(db);
    const last = s.lastSync;
    return (
      <div>
        <ul class="status-lines">
          <StatusLine name="Google" line={s.google} tz={tz} />
          <StatusLine name="Discord" line={s.discord} tz={tz} />
          <StatusLine name="Claude" line={s.claude} tz={tz} />
        </ul>
        <p>
          Last directory sync: {last.lastSuccessAt ? formatTime(last.lastSuccessAt, tz) : "never"}
        </p>
        {last.lastAttempt && !last.lastAttempt.ok ? (
          <p class="panel-error">
            Last attempt failed at {formatTime(last.lastAttempt.at, tz)}: {last.lastAttempt.reason}
          </p>
        ) : null}
        <p>
          {s.discordLinked.linked} of {s.discordLinked.active} people have linked Discord
        </p>
        <form method="post" action="/status/check">
          <CsrfField token={actor.csrfToken} />
          <button type="submit">Check now</button>
        </form>
      </div>
    );
  },
};
