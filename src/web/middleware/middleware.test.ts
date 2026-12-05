import { describe, expect, it } from "vitest";
import { exampleConfig } from "../../../test/helpers/config.js";
import { makeTestDb } from "../../../test/helpers/db.js";
import { makeFakes } from "../../../test/fakes/index.js";
import { createApp } from "../app.js";
import type { AppModule, Authenticator } from "../module.js";
import { ROLES, type Role } from "../types.js";
import { requireRole } from "./roles.js";

const BASE = "http://localhost:3000";

const authenticator: Authenticator = (c) => {
  const role = c.req.header("x-test-role") as Role | undefined;
  if (!role) return undefined;
  return { personId: 1, role, email: "person@example.org", displayName: "Person One", csrfToken: "tok-1" };
};

const stateful: { count: number } = { count: 0 };

const mod: AppModule = {
  id: "mw",
  register({ app, publicPath }) {
    app.post("/change", (c) => {
      stateful.count += 1;
      return c.text("changed");
    });
    app.post("/api/change", (c) => c.json({ ok: true }));
    app.get("/read", (c) => c.text("read"));
    app.post("/public-post", (c) => c.text("public posted"));
    publicPath("POST", "/public-post");
    for (const role of ROLES) {
      publicPath("GET", `/only-${role}`);
      app.get(`/only-${role}`, requireRole(role), (c) => c.text(`hello ${role}`));
    }
    publicPath("GET", "/api/only-admin");
    app.get("/api/only-admin", requireRole("admin"), (c) => c.json({ ok: true }));
  },
};

async function client() {
  const app = await createApp({ config: exampleConfig(), ports: makeFakes().ports, db: makeTestDb(), modules: [mod], authenticator });
  return (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
    app.fetch(new Request(BASE + path, init));
}

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const FORM = { "content-type": "application/x-www-form-urlencoded" };

describe("middleware", () => {
  it("CSRF: a POST without a token is 403, with the token is accepted, with a cross-origin Origin is 403, and a GET is never checked", async () => {
    const call = await client();
    stateful.count = 0;
    const as = { "x-test-role": "team" };

    const noToken = await call("/change", { method: "POST", headers: { ...as, ...FORM, origin: BASE }, body: form({ a: "1" }) });
    expect(noToken.status).toBe(403);
    expect(stateful.count).toBe(0);

    const wrongToken = await call("/change", { method: "POST", headers: { ...as, ...FORM, origin: BASE }, body: form({ _csrf: "nope" }) });
    expect(wrongToken.status).toBe(403);

    const fieldOk = await call("/change", { method: "POST", headers: { ...as, ...FORM, origin: BASE }, body: form({ _csrf: "tok-1" }) });
    expect(fieldOk.status).toBe(200);
    const headerOk = await call("/api/change", {
      method: "POST",
      headers: { ...as, "content-type": "application/json", "x-csrf-token": "tok-1", origin: BASE },
      body: "{}",
    });
    expect(headerOk.status).toBe(200);
    expect(stateful.count).toBe(1);

    const crossOrigin = await call("/change", {
      method: "POST",
      headers: { ...as, ...FORM, origin: "https://evil.example.test" },
      body: form({ _csrf: "tok-1" }),
    });
    expect(crossOrigin.status).toBe(403);

    const crossSite = await call("/change", {
      method: "POST",
      headers: { ...as, ...FORM, "sec-fetch-site": "cross-site" },
      body: form({ _csrf: "tok-1" }),
    });
    expect(crossSite.status).toBe(403);
    expect(stateful.count).toBe(1);

    const sameOriginNoOriginHeader = await call("/change", {
      method: "POST",
      headers: { ...as, ...FORM, "sec-fetch-site": "same-origin" },
      body: form({ _csrf: "tok-1" }),
    });
    expect(sameOriginNoOriginHeader.status).toBe(200);

    expect((await call("/read", { headers: { ...as, origin: "https://evil.example.test" } })).status).toBe(200);
  });

  it("a public POST route skips the token check but not the Origin check", async () => {
    const call = await client();
    expect((await call("/public-post", { method: "POST", headers: { origin: BASE } })).status).toBe(200);
    expect((await call("/public-post", { method: "POST", headers: { origin: "https://evil.example.test" } })).status).toBe(403);
  });

  it("a signed-out POST to a non-public path is 401 and runs no handler", async () => {
    const call = await client();
    stateful.count = 0;
    const res = await call("/change", { method: "POST", headers: { origin: BASE } });
    expect(res.status).toBe(401);
    expect(stateful.count).toBe(0);
  });

  it("requireRole refuses each role not listed (403) and a missing actor (401), once per role", async () => {
    const call = await client();
    for (const allowed of ROLES) {
      expect((await call(`/only-${allowed}`)).status).toBe(401);
      for (const actorRole of ROLES) {
        const res = await call(`/only-${allowed}`, { headers: { "x-test-role": actorRole } });
        expect(res.status).toBe(actorRole === allowed ? 200 : 403);
      }
    }
    const api = await call("/api/only-admin", { headers: { "x-test-role": "board" } });
    expect(api.status).toBe(403);
    expect(await api.json()).toEqual({ error: "forbidden" });
    expect((await call("/api/only-admin")).status).toBe(401);
  });
});
