import type { Config } from "../../config/index.js";
import type { Db } from "../../db/connection.js";
import type { Logger } from "../../log.js";
import type { ClaudeFailure } from "../../ports/claude.js";
import type { Clock } from "../../ports/clock.js";
import type { Ports } from "../../ports/index.js";

export interface ClaudeStatus {
  state: "connected" | "not_set_up" | "problem";
  message: string;
  checkedAt: string | null;
}

export const CLAUDE_MESSAGES = {
  noKey: "Not connected: no key set for this install",
  noModel: "Not connected: no model set",
  connected: "Connected",
  notChecked: "Not checked yet",
  failures: {
    invalid_key: "Claude rejected this key. The key is probably wrong or revoked.",
    rate_limited: "Claude is busy, try again",
    overloaded: "Claude is unavailable",
    unreachable: "Cannot reach Claude from this server",
    unknown: "Claude returned an unexpected answer",
  } satisfies Record<ClaudeFailure, string>,
} as const;

const KIND = "claude";

function store(db: Db, status: ClaudeStatus): void {
  db.prepare(
    `INSERT INTO status_checks (kind, state, reason, checked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(kind) DO UPDATE SET state = excluded.state, reason = excluded.reason, checked_at = excluded.checked_at`,
  ).run(KIND, status.state, status.message, status.checkedAt);
}

/**
 * The only call path to Anthropic. Makes no call when the key or the model is missing. The key is read from
 * `config` and passed to the port; it is never stored, logged or returned.
 */
export async function runClaudeCheck(deps: {
  config: Config;
  db: Db;
  ports: Pick<Ports, "claude">;
  clock: Clock;
  log?: Logger;
}): Promise<ClaudeStatus> {
  const { config, db, ports, clock, log } = deps;
  const { apiKey, model } = config.anthropic;
  let status: ClaudeStatus;
  const at = (): string => clock.now().toISOString();
  if (apiKey === undefined || apiKey === "") {
    status = { state: "not_set_up", message: CLAUDE_MESSAGES.noKey, checkedAt: at() };
  } else if (model === undefined || model === "") {
    status = { state: "not_set_up", message: CLAUDE_MESSAGES.noModel, checkedAt: at() };
  } else {
    const result = await ports.claude.testKey({ apiKey, model });
    status = result.ok
      ? { state: "connected", message: CLAUDE_MESSAGES.connected, checkedAt: at() }
      : { state: "problem", message: CLAUDE_MESSAGES.failures[result.reason], checkedAt: at() };
  }
  store(db, status);
  log?.info("claude check", { state: status.state });
  return status;
}

/** The last stored check; never calls Claude. */
export function getClaudeStatus(db: Db): ClaudeStatus {
  const row = db.prepare("SELECT state, reason, checked_at FROM status_checks WHERE kind = ?").get(KIND) as
    | { state: ClaudeStatus["state"]; reason: string | null; checked_at: string }
    | undefined;
  if (!row) return { state: "not_set_up", message: CLAUDE_MESSAGES.notChecked, checkedAt: null };
  return { state: row.state, message: row.reason ?? "", checkedAt: row.checked_at };
}
