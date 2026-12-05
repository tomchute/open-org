import { jsx } from "hono/jsx";
import { describe, expect, it } from "vitest";
import { createPanelRegistry, type Panel } from "./panels.js";

function panel(id: string, roles: Panel["roles"], order?: number): Panel {
  return { id, title: id, roles, ...(order === undefined ? {} : { order }), render: () => jsx("p", null, id) };
}

describe("panel registry", () => {
  it("AC-8.2 a panel is one registration; visibleTo filters by role", () => {
    const registry = createPanelRegistry();
    registry.register(panel("board-only", ["board", "admin"]));
    registry.register(panel("everyone", ["admin", "board", "team"], 5));
    expect(registry.visibleTo("board").map((p) => p.id)).toEqual(["everyone", "board-only"]);
    expect(registry.visibleTo("admin").map((p) => p.id)).toEqual(["everyone", "board-only"]);
    expect(registry.visibleTo("team").map((p) => p.id)).toEqual(["everyone"]);
    expect(registry.get("board-only")?.roles).toEqual(["board", "admin"]);
    expect(registry.get("missing")).toBeUndefined();
  });

  it("orders by order then id and rejects a duplicate id", () => {
    const registry = createPanelRegistry();
    registry.register(panel("b", ["team"]));
    registry.register(panel("a", ["team"]));
    registry.register(panel("z", ["team"], 1));
    expect(registry.list().map((p) => p.id)).toEqual(["z", "a", "b"]);
    expect(() => registry.register(panel("a", ["team"]))).toThrow(/already registered/);
  });
});
