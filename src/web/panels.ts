import type { JSXNode } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import type { Config } from "../config/index.js";
import type { Db } from "../db/connection.js";
import type { Clock } from "../ports/clock.js";
import type { Actor, Role } from "./types.js";

export interface PanelContext {
  actor: Actor;
  db: Db;
  config: Config;
  clock: Clock;
}

/** What a panel renders: a TSX element, or a node built with `jsx()`. */
export type PanelContent = JSX.Element | JSXNode;

export interface Panel {
  id: string;
  title: string;
  roles: Role[];
  order?: number;
  render(ctx: PanelContext): PanelContent | Promise<PanelContent>;
}

export interface PanelRegistry {
  register(p: Panel): void;
  list(): Panel[];
  visibleTo(role: Role): Panel[];
  get(id: string): Panel | undefined;
}

const DEFAULT_ORDER = 100;

function sorted(panels: Iterable<Panel>): Panel[] {
  return [...panels].sort((a, b) => (a.order ?? DEFAULT_ORDER) - (b.order ?? DEFAULT_ORDER) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function createPanelRegistry(): PanelRegistry {
  const panels = new Map<string, Panel>();
  return {
    register(p) {
      if (panels.has(p.id)) throw new Error(`Panel "${p.id}" is already registered`);
      panels.set(p.id, p);
    },
    list: () => sorted(panels.values()),
    visibleTo: (role) => sorted(panels.values()).filter((p) => p.roles.includes(role)),
    get: (id) => panels.get(id),
  };
}
