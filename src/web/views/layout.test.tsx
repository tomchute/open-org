import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import type { Actor, Role } from "../types.js";
import { Layout, navFor } from "./layout.js";

function actor(role: Role, displayName = "Test Person"): Actor {
  return { personId: 1, role, email: "t@example.org", displayName, csrfToken: "tok-1" };
}

const render = (role: Role, displayName?: string): string => String(<Layout title="Home" actor={actor(role, displayName)}>content</Layout>);

describe("layout", () => {
  it("AC-8.7 the layout shows People and Settings to an Admin and to nobody else", () => {
    const admin = render("admin");
    expect(admin).toContain('href="/people"');
    expect(admin).toContain('href="/settings"');
    for (const role of ["board", "team"] as const) {
      const html = render(role);
      expect(html).not.toContain("/people");
      expect(html).not.toContain("/settings");
      expect(html).not.toContain("Settings");
      expect(html).not.toContain("People");
      expect(html).toContain('href="/me"');
      expect(html).toContain('href="/help"');
      expect(navFor(role).map((i) => i.label)).toEqual(["Home", "My record", "Help"]);
    }
    const signedOut = String(<Layout title="Sign in">x</Layout>);
    expect(signedOut).not.toContain("<nav");
    expect(signedOut).not.toContain("Sign out");
  });

  it("escapes the signed-in name and carries the CSRF token in the sign-out form", () => {
    const html = render("team", "<script>alert(1)</script>");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('action="/logout"');
    expect(html).toContain('name="_csrf"');
    expect(html).toContain('value="tok-1"');
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
  });

  it("AC-2.7 /static/style.css is served to a signed-out visitor", async () => {
    const { anonymous } = await buildTestApp({ modules: [] });
    const res = await anonymous.get("/static/style.css");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/css");
    expect(await res.text()).toContain("focus-visible");
  });
});
