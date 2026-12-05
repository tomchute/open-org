import type { Context } from "hono";
import type { Config } from "../../config/index.js";
import type { Db } from "../../db/connection.js";
import type { Clock } from "../../ports/clock.js";
import type { Ports } from "../../ports/index.js";
import type { Logger } from "../../log.js";
import { requireRole } from "../../web/middleware/roles.js";
import type { ModuleContext } from "../../web/module.js";
import { flash, respond } from "../../web/respond.js";
import { CsrfField } from "../../web/views/csrf-field.js";
import { Layout } from "../../web/views/layout.js";
import type { Actor, AppEnv } from "../../web/types.js";
import { getClaudeStatus, runClaudeCheck } from "./claude.js";
import { formatTime } from "../../web/time.js";
import { lastResults, secretStatuses } from "./secrets-status.js";
import { getTimeZone, getWorkingDays, saveGeneralSettings, WEEKDAYS } from "./settings.js";

const MESSAGES = { saved: "Settings saved.", tested: "Connection test finished." };

type Errors = { timeZone?: string; workingDays?: string };

function actorOf(c: Context<AppEnv>): Actor {
  return c.get("actor") as Actor;
}

function IndexPage(props: { actor: Actor; config: Config; db: Db; notice?: string }) {
  const { actor, config, db, notice } = props;
  const last = lastResults(db, getTimeZone(db));
  const tests: Record<string, { action: string; service: "google" | "discord" | "claude"; button?: string }> = {
    GOOGLE_SERVICE_ACCOUNT_KEY: { action: "/sync/run", service: "google", button: "Sync now (tests the key)" },
    DISCORD_BOT_TOKEN: { action: "/settings/discord/check", service: "discord" },
    ANTHROPIC_API_KEY: { action: "/settings/claude/test", service: "claude" },
  };
  return (
    <Layout title="Settings" actor={actor} {...(notice === undefined ? {} : { notice })}>
      <ul>
        <li>
          <a href="/settings/general">General (time zone and working days)</a>
        </li>
        <li>
          <a href="/settings/discord">Discord</a>
        </li>
        <li>
          <a href="/settings/claude">Claude</a>
        </li>
      </ul>
      <h2>This install</h2>
      <p class="muted">Set when the install was configured. These are not edited here.</p>
      <table>
        <tbody>
          <tr>
            <th scope="row">Workspace domain</th>
            <td>{config.workspaceDomain}</td>
          </tr>
          <tr>
            <th scope="row">Base URL</th>
            <td>{config.baseUrl}</td>
          </tr>
          <tr>
            <th scope="row">First Admin email</th>
            <td>{config.firstAdminEmail}</td>
          </tr>
        </tbody>
      </table>
      <h2>Secrets</h2>
      <p class="muted">Secrets come from the install environment. Only whether each one is set is shown.</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Secret</th>
            <th scope="col">Status</th>
            <th scope="col">Last result</th>
            <th scope="col">Test</th>
          </tr>
        </thead>
        <tbody>
          {secretStatuses(config).map((s) => {
            const t = tests[s.name];
            return (
              <tr>
                <td>{s.label}</td>
                <td>{s.present ? "Present" : "Missing"}</td>
                <td>{t ? last[t.service] : ""}</td>
                <td>
                  {t ? (
                    <form method="post" action={t.action}>
                      <CsrfField token={actor.csrfToken} />
                      <button type="submit">{t.button ?? "Test"}</button>
                    </form>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Layout>
  );
}

function GeneralPage(props: { actor: Actor; db: Db; errors?: Errors; values?: { timeZone: string; workingDays: string[] }; notice?: string }) {
  const { actor, db, errors = {}, notice } = props;
  const timeZone = props.values?.timeZone ?? getTimeZone(db);
  const days = props.values?.workingDays ?? getWorkingDays(db);
  return (
    <Layout title="General settings" actor={actor} {...(notice === undefined ? {} : { notice })}>
      <form method="post" action="/settings/general">
        <CsrfField token={actor.csrfToken} />
        <p>
          <label for="timeZone">Time zone</label>
          <br />
          <input id="timeZone" name="timeZone" type="text" value={timeZone} />
        </p>
        {errors.timeZone ? (
          <p class="notice" role="alert">
            {errors.timeZone}
          </p>
        ) : null}
        <fieldset>
          <legend>Working days</legend>
          {WEEKDAYS.map((d) => (
            <label>
              <input type="checkbox" name="workingDays" value={d} checked={days.includes(d)} /> {d}{" "}
            </label>
          ))}
        </fieldset>
        {errors.workingDays ? (
          <p class="notice" role="alert">
            {errors.workingDays}
          </p>
        ) : null}
        <p>
          <button type="submit">Save</button>
        </p>
      </form>
    </Layout>
  );
}

function ClaudePage(props: { actor: Actor; config: Config; db: Db; notice?: string }) {
  const { actor, config, db, notice } = props;
  const status = getClaudeStatus(db);
  const yes = (v: string | undefined): string => (v !== undefined && v !== "" ? "Yes" : "No");
  return (
    <Layout title="Claude" actor={actor} {...(notice === undefined ? {} : { notice })}>
      <p>
        <strong>{status.message}</strong>
      </p>
      <table>
        <tbody>
          <tr>
            <th scope="row">Key set for this install</th>
            <td>{yes(config.anthropic.apiKey)}</td>
          </tr>
          <tr>
            <th scope="row">Model set for this install</th>
            <td>{yes(config.anthropic.model)}</td>
          </tr>
          <tr>
            <th scope="row">Last checked</th>
            <td>{status.checkedAt === null ? "Not checked yet" : formatTime(status.checkedAt, getTimeZone(db))}</td>
          </tr>
        </tbody>
      </table>
      <p class="muted">The key and model are set in the install environment, not on this page.</p>
      <form method="post" action="/settings/claude/test">
        <CsrfField token={actor.csrfToken} />
        <button type="submit">Test connection</button>
      </form>
    </Layout>
  );
}

function asDays(v: unknown): string[] | undefined {
  if (v === undefined) return [];
  if (typeof v === "string") return [v];
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v as string[];
  return undefined;
}

export function mountSettingsRoutes(ctx: { app: ModuleContext["app"]; config: Config; db: Db; ports: Ports; clock: Clock; log: Logger }): void {
  const { app, config, db, ports, clock, log } = ctx;
  const admin = requireRole("admin");

  app.get("/settings", admin, (c) => c.html(<IndexPage actor={actorOf(c)} config={config} db={db} notice={flash(c, MESSAGES)} />));

  app.get("/settings/general", admin, (c) => c.html(<GeneralPage actor={actorOf(c)} db={db} notice={flash(c, MESSAGES)} />));

  app.post("/settings/general", admin, async (c) => {
    const body = await c.req.parseBody({ all: true });
    const timeZone = typeof body["timeZone"] === "string" ? body["timeZone"] : "";
    const workingDays = asDays(body["workingDays"]) ?? [];
    const result = saveGeneralSettings(db, { timeZone, workingDays }, clock.now());
    if (!result.ok) {
      return c.html(<GeneralPage actor={actorOf(c)} db={db} errors={result.errors} values={{ timeZone, workingDays }} />, 400);
    }
    return respond(c, { json: { ok: true }, redirectTo: "/settings/general", msg: "saved" });
  });

  app.get("/api/settings", admin, (c) => c.json({ timeZone: getTimeZone(db), workingDays: getWorkingDays(db) }));

  app.put("/api/settings", admin, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }
    const o = (body ?? {}) as Record<string, unknown>;
    const days = asDays(o["workingDays"]);
    if (typeof o["timeZone"] !== "string" || days === undefined || o["workingDays"] === undefined) {
      return c.json({ error: "invalid", errors: { message: "timeZone must be text and workingDays a list of weekday names" } }, 400);
    }
    const result = saveGeneralSettings(db, { timeZone: o["timeZone"], workingDays: days }, clock.now());
    if (!result.ok) return c.json({ error: "invalid", errors: result.errors }, 400);
    return c.json({ timeZone: getTimeZone(db), workingDays: getWorkingDays(db) });
  });

  app.get("/settings/claude", admin, (c) => c.html(<ClaudePage actor={actorOf(c)} config={config} db={db} notice={flash(c, MESSAGES)} />));

  app.post("/settings/claude/test", admin, async (c) => {
    // Any apiKey field in the request is ignored: the key comes from the install environment only.
    const status = await runClaudeCheck({ config, db, ports, clock, log });
    return respond(c, { json: { state: status.state, message: status.message, checkedAt: status.checkedAt }, redirectTo: "/settings/claude", msg: "tested" });
  });
}
