import type { Db } from "../../db/connection.js";
import type { Logger } from "../../log.js";
import type { Clock } from "../../ports/clock.js";
import type { DmFailure } from "../../ports/discord.js";
import type { Ports } from "../../ports/index.js";
import { listLinks } from "../registry/linked-accounts.js";
import { getPerson } from "../registry/people.js";

export type SendOutcome = { ok: true } | { ok: false; reason: DmFailure | "no_link" | "inactive" };

export interface MessagingDeps {
  db: Db;
  ports: Pick<Ports, "discord">;
  clock: Clock;
  log?: Logger;
}

export const TEST_MESSAGE_TEXT = "Open Org test message: this is a test, nothing is needed from you.";

/**
 * The only way any module messages a person. Refuses an inactive person and a person with no Discord link before
 * any port call. One attempt, no retry, no queue. Records one activity row per call with the fixed `kind` and the
 * outcome only, never the text. `opts.actorId` is the person who asked for the message (an Admin for a test).
 */
export async function sendToPerson(
  deps: MessagingDeps,
  personId: number,
  text: string,
  kind: string,
  opts: { actorId?: number } = {},
): Promise<SendOutcome> {
  const { db, ports, clock, log } = deps;
  const person = getPerson(db, personId);
  const record = (outcome: SendOutcome): SendOutcome => {
    const detail: Record<string, unknown> = { kind, ok: outcome.ok };
    if (!outcome.ok) detail["reason"] = outcome.reason;
    db.prepare("INSERT INTO activity_log (at, actor_id, subject_id, kind, detail) VALUES (?, ?, ?, 'discord.message', ?)").run(
      clock.now().toISOString(),
      opts.actorId ?? null,
      person ? personId : null,
      JSON.stringify(detail),
    );
    log?.info("discord message", { kind, ok: outcome.ok, ...(outcome.ok ? {} : { reason: outcome.reason }) });
    return outcome;
  };

  if (!person || !person.active) return record({ ok: false, reason: "inactive" });
  const link = listLinks(db, personId).find((l) => l.tool === "discord");
  if (!link) return record({ ok: false, reason: "no_link" });
  let result: Awaited<ReturnType<Ports["discord"]["sendDirectMessage"]>>;
  try {
    result = await ports.discord.sendDirectMessage(link.externalId, text);
  } catch {
    result = { ok: false, reason: "unknown" };
  }
  return record(result.ok ? { ok: true } : { ok: false, reason: result.reason });
}
