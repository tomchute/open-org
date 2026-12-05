import type { Db } from "../../db/connection.js";
import type { Role } from "../../web/types.js";
import { record } from "./history.js";

export type RegistryErrorCode =
  | "last_admin"
  | "duplicate_external_id"
  | "already_linked"
  | "discord_not_admin_editable"
  | "unknown_tool"
  | "subject_mismatch"
  | "not_found"
  | "invalid";

const STATUS: Record<RegistryErrorCode, 400 | 403 | 404 | 409> = {
  last_admin: 409,
  duplicate_external_id: 409,
  already_linked: 409,
  discord_not_admin_editable: 409,
  unknown_tool: 400,
  subject_mismatch: 403,
  not_found: 404,
  invalid: 400,
};

export class RegistryError extends Error {
  readonly code: RegistryErrorCode;
  readonly status: 400 | 403 | 404 | 409;
  constructor(code: RegistryErrorCode, message?: string) {
    super(message ?? code);
    this.name = "RegistryError";
    this.code = code;
    this.status = STATUS[code];
  }
}

export interface Person {
  id: number;
  googleId: string | null;
  googleSub: string | null;
  email: string;
  displayName: string;
  role: Role;
  active: boolean;
  inactiveReason: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PersonRow {
  id: number;
  google_id: string | null;
  google_sub: string | null;
  email: string;
  display_name: string;
  role: Role;
  active: number;
  inactive_reason: string | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS =
  "id, google_id, google_sub, email, display_name, role, active, inactive_reason, created_at, updated_at";

function toPerson(r: PersonRow): Person {
  return {
    id: r.id,
    googleId: r.google_id,
    googleSub: r.google_sub,
    email: r.email,
    displayName: r.display_name,
    role: r.role,
    active: r.active === 1,
    inactiveReason: r.inactive_reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function getPerson(db: Db, id: number): Person | undefined {
  const row = db.prepare(`SELECT ${COLUMNS} FROM people WHERE id = ?`).get(id) as PersonRow | undefined;
  return row ? toPerson(row) : undefined;
}

/** Case-insensitive. If an inactive and an active record share the email, the active one wins. */
export function findByEmail(db: Db, email: string, opts: { activeOnly?: boolean } = {}): Person | undefined {
  const sql = `SELECT ${COLUMNS} FROM people WHERE email = ? ${opts.activeOnly ? "AND active = 1" : ""} ORDER BY active DESC, id DESC LIMIT 1`;
  const row = db.prepare(sql).get(email.trim()) as PersonRow | undefined;
  return row ? toPerson(row) : undefined;
}

export function findByDirectoryId(db: Db, googleId: string): Person | undefined {
  const row = db.prepare(`SELECT ${COLUMNS} FROM people WHERE google_id = ?`).get(String(googleId)) as PersonRow | undefined;
  return row ? toPerson(row) : undefined;
}

export function listPeople(db: Db): Person[] {
  const rows = db.prepare(`SELECT ${COLUMNS} FROM people ORDER BY display_name COLLATE NOCASE, id`).all() as PersonRow[];
  return rows.map(toPerson);
}

export function insertPerson(
  db: Db,
  input: { email: string; displayName: string; googleId?: string | null; googleSub?: string | null; role?: Role },
  now: string,
): Person {
  const email = input.email.trim();
  if (email === "" || input.displayName.trim() === "") throw new RegistryError("invalid", "Email and name are required.");
  const info = db
    .prepare(
      `INSERT INTO people (google_id, google_sub, email, display_name, role, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .run(
      input.googleId === undefined || input.googleId === null ? null : String(input.googleId),
      input.googleSub === undefined || input.googleSub === null ? null : String(input.googleSub),
      email,
      input.displayName,
      input.role ?? "team",
      now,
      now,
    );
  return getPerson(db, Number(info.lastInsertRowid)) as Person;
}

/**
 * Writes nothing, not even updated_at, when the email and display name already match. Returns whether it wrote.
 * A real change of address also clears the stored sign-in subject and the person's sessions (A-3).
 */
export function updateDirectoryFields(db: Db, id: number, fields: { email: string; displayName: string }, now: string): boolean {
  const current = getPerson(db, id);
  if (!current) throw new RegistryError("not_found");
  const email = fields.email.trim();
  if (current.email === email && current.displayName === fields.displayName) return false;
  const emailChanged = current.email.toLowerCase() !== email.toLowerCase();
  db.prepare("UPDATE people SET email = ?, display_name = ?, updated_at = ? WHERE id = ?").run(email, fields.displayName, now, id);
  if (emailChanged && current.googleSub !== null) {
    // A stored subject may have been attached by whoever held the old address before this sync ran (A-3), so it is
    // not trusted once the address changes. The next sign-in on the new address stores the right one (D-17 holds:
    // the directory ID and the subject are still never assumed equal).
    db.prepare("UPDATE people SET google_sub = NULL WHERE id = ?").run(id);
    db.prepare("DELETE FROM sessions WHERE person_id = ?").run(id);
  }
  return true;
}

/** Sets the directory ID only while it is null. The database trigger forbids any later change. */
export function attachDirectoryId(db: Db, id: number, googleId: string, now: string): void {
  const current = getPerson(db, id);
  if (!current) throw new RegistryError("not_found");
  if (current.googleId !== null) return;
  db.prepare("UPDATE people SET google_id = ?, updated_at = ? WHERE id = ? AND google_id IS NULL").run(String(googleId), now, id);
}

/** Stores the ID-token subject once; a different later value throws subject_mismatch (D-17). */
export function attachSubject(db: Db, id: number, sub: string, now: string): void {
  const current = getPerson(db, id);
  if (!current) throw new RegistryError("not_found");
  if (current.googleSub !== null) {
    if (current.googleSub !== sub) throw new RegistryError("subject_mismatch");
    return;
  }
  db.prepare("UPDATE people SET google_sub = ?, updated_at = ? WHERE id = ? AND google_sub IS NULL").run(sub, now, id);
}

export function countActiveAdmins(db: Db): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM people WHERE role = 'admin' AND active = 1").get() as { n: number };
  return row.n;
}

/** Deactivating deletes the person's sessions and keeps their links; reactivating clears the reason. */
export function setActive(db: Db, id: number, active: boolean, reason: string | null, now: string, actorId?: number): void {
  const run = db.transaction(() => {
    const current = getPerson(db, id);
    if (!current) throw new RegistryError("not_found");
    if (active) {
      db.prepare("UPDATE people SET active = 1, inactive_reason = NULL, deactivated_at = NULL, updated_at = ? WHERE id = ?").run(now, id);
      record(db, { actorId, subjectId: id, kind: "person.activated" }, now);
      return;
    }
    if (actorId !== undefined && current.active && current.role === "admin" && countActiveAdmins(db) <= 1) {
      throw new RegistryError("last_admin", "There must always be at least one active Admin.");
    }
    db.prepare("UPDATE people SET active = 0, inactive_reason = ?, deactivated_at = ?, updated_at = ? WHERE id = ?").run(reason, now, now, id);
    db.prepare("DELETE FROM sessions WHERE person_id = ?").run(id);
    record(db, { actorId, subjectId: id, kind: "person.deactivated", detail: { reason } }, now);
  });
  run();
}

/** An Admin action. Refuses to leave the registry without an active Admin. */
export function setRole(db: Db, actorId: number, id: number, role: Role, now: string): void {
  const run = db.transaction(() => {
    const current = getPerson(db, id);
    if (!current) throw new RegistryError("not_found");
    if (!["admin", "board", "team"].includes(role)) throw new RegistryError("invalid", "Unknown role.");
    if (current.role === role) return;
    if (current.role === "admin" && current.active && role !== "admin" && countActiveAdmins(db) <= 1) {
      throw new RegistryError("last_admin", "There must always be at least one active Admin.");
    }
    db.prepare("UPDATE people SET role = ?, updated_at = ? WHERE id = ?").run(role, now, id);
    record(db, { actorId, subjectId: id, kind: "role.changed", detail: { from: current.role, to: role } }, now);
  });
  run();
}

/** System grant (first Admin, recovery). Logged with the reason and no actor. */
export function grantAdmin(db: Db, id: number, now: string, why: string): void {
  const run = db.transaction(() => {
    const current = getPerson(db, id);
    if (!current) throw new RegistryError("not_found");
    db.prepare("UPDATE people SET role = 'admin', updated_at = ? WHERE id = ?").run(now, id);
    record(db, { subjectId: id, kind: "admin.granted", detail: { why, from: current.role } }, now);
  });
  run();
}
