import type { Db } from "../../db/connection.js";

export type HistoryKind =
  | "role.changed"
  | "link.added"
  | "link.changed"
  | "link.removed"
  | "person.activated"
  | "person.deactivated"
  | "admin.granted"
  | "discord.message";

export interface HistoryEntry {
  id: number;
  at: string;
  actorId: number | null;
  actorName: string | null;
  subjectId: number | null;
  kind: string;
  detail: Record<string, unknown>;
}

export interface HistoryInput {
  actorId?: number | undefined;
  subjectId?: number | undefined;
  kind: HistoryKind;
  /** Never put a secret in here. */
  detail?: Record<string, unknown>;
}

/** Appends one row to the activity log. */
export function record(db: Db, input: HistoryInput, now: string): void {
  db.prepare("INSERT INTO activity_log (at, actor_id, subject_id, kind, detail) VALUES (?, ?, ?, ?, ?)").run(
    now,
    input.actorId ?? null,
    input.subjectId ?? null,
    input.kind,
    JSON.stringify(input.detail ?? {}),
  );
}

interface Row {
  id: number;
  at: string;
  actor_id: number | null;
  actor_name: string | null;
  subject_id: number | null;
  kind: string;
  detail: string;
}

/** The newest entries about one person, newest first. */
export function recent(db: Db, subjectId: number, limit = 20): HistoryEntry[] {
  const rows = db
    .prepare(
      `SELECT a.id, a.at, a.actor_id, p.display_name AS actor_name, a.subject_id, a.kind, a.detail
         FROM activity_log a LEFT JOIN people p ON p.id = a.actor_id
        WHERE a.subject_id = ? ORDER BY a.id DESC LIMIT ?`,
    )
    .all(subjectId, limit) as Row[];
  return rows.map((r) => {
    let detail: Record<string, unknown>;
    try {
      detail = JSON.parse(r.detail) as Record<string, unknown>;
    } catch {
      detail = {};
    }
    return { id: r.id, at: r.at, actorId: r.actor_id, actorName: r.actor_name, subjectId: r.subject_id, kind: r.kind, detail };
  });
}
