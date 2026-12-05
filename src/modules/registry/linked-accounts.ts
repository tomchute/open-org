import type { Db } from "../../db/connection.js";
import { record } from "./history.js";
import { getTool } from "./known-tools.js";
import { getPerson, RegistryError, type Person } from "./people.js";

export interface Link {
  tool: string;
  username: string;
  externalId: string;
  verified: boolean;
  source: "self" | "admin";
  createdAt: string;
}

interface LinkRow {
  tool: string;
  username: string;
  external_id: string;
  verified: number;
  source: "self" | "admin";
  created_at: string;
}

function toLink(r: LinkRow): Link {
  return { tool: r.tool, username: r.username, externalId: r.external_id, verified: r.verified === 1, source: r.source, createdAt: r.created_at };
}

function checkExternalId(id: string): string {
  if (typeof id !== "string" || id.length === 0 || id.length > 64 || /\s/.test(id)) {
    throw new RegistryError("invalid", "The ID must be 1 to 64 characters with no spaces.");
  }
  return id;
}

function checkUsername(name: string): string {
  const v = typeof name === "string" ? name.trim() : "";
  if (v.length < 1 || v.length > 100) throw new RegistryError("invalid", "The username must be 1 to 100 characters.");
  return v;
}

export function listLinks(db: Db, personId: number): Link[] {
  const rows = db
    .prepare("SELECT tool, username, external_id, verified, source, created_at FROM linked_accounts WHERE person_id = ? ORDER BY tool")
    .all(personId) as LinkRow[];
  return rows.map(toLink);
}

/** Returns the holder even when inactive; callers read `person.active`. */
export function findByExternalId(db: Db, tool: string, externalId: string): { person: Person; link: Link } | undefined {
  const row = db
    .prepare("SELECT person_id, tool, username, external_id, verified, source, created_at FROM linked_accounts WHERE tool = ? AND external_id = ?")
    .get(tool, externalId) as (LinkRow & { person_id: number }) | undefined;
  if (!row) return undefined;
  const person = getPerson(db, row.person_id);
  if (!person) return undefined;
  return { person, link: toLink(row) };
}

function isUnique(e: unknown): string {
  const msg = e instanceof Error ? e.message : "";
  if (!msg.includes("UNIQUE")) return "";
  return msg;
}

/** The person's own verified Discord link. */
export function linkDiscord(db: Db, input: { personId: number; discordId: string; username: string }, now: string): void {
  const discordId = checkExternalId(input.discordId);
  const username = checkUsername(input.username);
  const run = db.transaction(() => {
    const person = getPerson(db, input.personId);
    if (!person) throw new RegistryError("not_found");
    if (!person.active) throw new RegistryError("invalid", "This person is inactive.");
    try {
      db.prepare(
        `INSERT INTO linked_accounts (person_id, tool, username, external_id, verified, source, created_at, updated_at)
         VALUES (?, 'discord', ?, ?, 1, 'self', ?, ?)`,
      ).run(input.personId, username, discordId, now, now);
    } catch (e) {
      const msg = isUnique(e);
      if (msg.includes("external_id")) throw new RegistryError("duplicate_external_id", "That Discord account is already linked to someone.");
      if (msg.includes("person_id")) throw new RegistryError("already_linked", "A Discord account is already linked; remove it first.");
      throw e;
    }
    record(db, { actorId: input.personId, subjectId: input.personId, kind: "link.added", detail: { tool: "discord" } }, now);
  });
  run();
}

/** Admin adds or replaces the person's single link for an admin-editable tool. Stored as typed, unverified. */
export function adminUpsertLink(
  db: Db,
  actorId: number,
  personId: number,
  tool: string,
  fields: { username: string; externalId: string },
  now: string,
): void {
  const def = getTool(tool);
  if (!def) throw new RegistryError("unknown_tool", "That tool is not known.");
  if (tool === "discord") {
    throw new RegistryError("discord_not_admin_editable", "The person must link their own Discord account.");
  }
  if (!def.adminEditable) throw new RegistryError("unknown_tool", "That tool cannot be edited by an Admin.");
  const externalId = checkExternalId(fields.externalId);
  const username = checkUsername(fields.username);
  const run = db.transaction(() => {
    if (!getPerson(db, personId)) throw new RegistryError("not_found");
    const holder = db.prepare("SELECT person_id FROM linked_accounts WHERE tool = ? AND external_id = ?").get(tool, externalId) as
      | { person_id: number }
      | undefined;
    if (holder && holder.person_id !== personId) {
      throw new RegistryError("duplicate_external_id", "That ID is already linked to another person.");
    }
    const existing = db.prepare("SELECT id FROM linked_accounts WHERE person_id = ? AND tool = ?").get(personId, tool) as
      | { id: number }
      | undefined;
    if (existing) {
      db.prepare("UPDATE linked_accounts SET username = ?, external_id = ?, verified = 0, source = 'admin', updated_at = ? WHERE id = ?").run(
        username,
        externalId,
        now,
        existing.id,
      );
      record(db, { actorId, subjectId: personId, kind: "link.changed", detail: { tool } }, now);
    } else {
      db.prepare(
        `INSERT INTO linked_accounts (person_id, tool, username, external_id, verified, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, 'admin', ?, ?)`,
      ).run(personId, tool, username, externalId, now, now);
      record(db, { actorId, subjectId: personId, kind: "link.added", detail: { tool } }, now);
    }
  });
  run();
}

/** Removes the person's link for a tool (Discord included, by self or Admin). Callers enforce who may call it. */
export function removeLink(db: Db, actorId: number, personId: number, tool: string, now: string): void {
  const run = db.transaction(() => {
    const info = db.prepare("DELETE FROM linked_accounts WHERE person_id = ? AND tool = ?").run(personId, tool);
    if (info.changes === 0) throw new RegistryError("not_found", "There is no such link.");
    record(db, { actorId, subjectId: personId, kind: "link.removed", detail: { tool } }, now);
  });
  run();
}
