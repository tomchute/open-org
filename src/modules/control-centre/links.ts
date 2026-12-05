import type { Db } from "../../db/connection.js";

export type LinkKind = "drive" | "calendar" | "discord" | "document" | "other";

/** Fixed display order of the groups. */
export const LINK_KINDS: readonly LinkKind[] = ["drive", "calendar", "discord", "document", "other"];

export const KIND_LABELS: Record<LinkKind, string> = {
  drive: "Drive folder",
  calendar: "Calendar",
  discord: "Discord channel",
  document: "Document",
  other: "Other",
};

export const MAX_LINKS = 200;
export const MAX_LABEL = 80;
export const MAX_URL = 2048;

export interface LinkValue {
  label: string;
  url: string;
  kind: LinkKind;
}

export type ValidateResult = { ok: true; value: LinkValue } | { ok: false; reason: string };

/** Thrown by createLink when the bound is reached. The message is a plain reason for the Admin. */
export class LinkLimitError extends Error {}

function isKind(k: string): k is LinkKind {
  return (LINK_KINDS as readonly string[]).includes(k);
}

/** Only https links with a host and no embedded credentials are accepted; anything else gets a plain reason. */
export function validateLink(input: { label: string; url: string; kind: string }): ValidateResult {
  const label = (input.label ?? "").trim();
  if (label.length < 1) return { ok: false, reason: "Enter a label." };
  if (label.length > MAX_LABEL) return { ok: false, reason: `The label must be at most ${MAX_LABEL} characters.` };
  if (!isKind(input.kind ?? "")) return { ok: false, reason: "Choose a kind from the list." };
  const raw = (input.url ?? "").trim();
  if (raw.length < 1) return { ok: false, reason: "Enter a web address." };
  if (raw.length > MAX_URL) return { ok: false, reason: `The web address must be at most ${MAX_URL} characters.` };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: "That web address is not valid." };
  }
  if (parsed.protocol !== "https:") return { ok: false, reason: "The web address must start with https://." };
  if (parsed.hostname === "") return { ok: false, reason: "The web address needs a host name." };
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, reason: "The web address must not contain a user name or password." };
  }
  if (parsed.href.length > MAX_URL) return { ok: false, reason: `The web address must be at most ${MAX_URL} characters.` };
  return { ok: true, value: { label, url: parsed.href, kind: input.kind as LinkKind } };
}

export function countLinks(db: Db): number {
  return (db.prepare("select count(*) as n from control_links").get() as { n: number }).n;
}

export function createLink(db: Db, actorId: number, v: LinkValue, now: Date): number {
  if (countLinks(db) >= MAX_LINKS) {
    throw new LinkLimitError(`You can keep at most ${MAX_LINKS} links. Remove one before adding another.`);
  }
  const at = now.toISOString();
  const res = db
    .prepare(
      "insert into control_links (kind, label, url, source, created_by, created_at, updated_at) values (?, ?, ?, 'admin', ?, ?, ?)",
    )
    .run(v.kind, v.label, v.url, actorId, at, at);
  return Number(res.lastInsertRowid);
}

/** Returns false when no link has that id. */
export function updateLink(db: Db, id: number, v: LinkValue, now: Date): boolean {
  const res = db
    .prepare("update control_links set kind = ?, label = ?, url = ?, updated_at = ? where id = ?")
    .run(v.kind, v.label, v.url, now.toISOString(), id);
  return res.changes > 0;
}

/** Returns false when no link has that id. */
export function deleteLink(db: Db, id: number): boolean {
  return db.prepare("delete from control_links where id = ?").run(id).changes > 0;
}

export interface LinkGroup {
  kind: LinkKind;
  links: { id: number; label: string; url: string }[];
}

export function listLinksGrouped(db: Db): LinkGroup[] {
  const rows = db.prepare("select id, kind, label, url from control_links").all() as {
    id: number;
    kind: LinkKind;
    label: string;
    url: string;
  }[];
  const groups: LinkGroup[] = [];
  for (const kind of LINK_KINDS) {
    const links = rows
      .filter((r) => r.kind === kind)
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()) || a.id - b.id)
      .map(({ id, label, url }) => ({ id, label, url }));
    if (links.length > 0) groups.push({ kind, links });
  }
  return groups;
}
