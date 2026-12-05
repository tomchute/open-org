import { RegistryError } from "./people.js";

export interface ToolDef {
  id: string;
  label: string;
  adminEditable: boolean;
}

const tools: ToolDef[] = [
  { id: "discord", label: "Discord", adminEditable: false },
  { id: "wordpress", label: "WordPress", adminEditable: true },
  { id: "trello", label: "Trello", adminEditable: true },
];

export function listTools(): ToolDef[] {
  return tools.map((t) => ({ ...t }));
}

export function getTool(id: string): ToolDef | undefined {
  const t = tools.find((x) => x.id === id);
  return t ? { ...t } : undefined;
}

/** Adds a tool to the known list; the schema never changes (D-05). */
export function registerTool(def: ToolDef): void {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(def.id)) throw new RegistryError("invalid", "Tool ids are lower-case letters, digits and hyphens.");
  if (tools.some((t) => t.id === def.id)) throw new RegistryError("invalid", `Tool ${def.id} is already registered.`);
  tools.push({ ...def });
}

/** Removes a registered tool (tests only; the three built-in tools stay). */
export function unregisterTool(id: string): void {
  if (["discord", "wordpress", "trello"].includes(id)) return;
  const i = tools.findIndex((t) => t.id === id);
  if (i >= 0) tools.splice(i, 1);
}
