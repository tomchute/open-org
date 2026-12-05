import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";

describe("toolchain smoke", () => {
  it("escapes script text rendered through hono/jsx", () => {
    const hostile = "<script>alert(1)</script>";
    const html = String(<p>{hostile}</p>);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("opens an in-memory SQLite database with the native module", () => {
    const db = new Database(":memory:");
    expect(db.prepare("select 1 as one").get()).toEqual({ one: 1 });
    db.close();
  });
});
