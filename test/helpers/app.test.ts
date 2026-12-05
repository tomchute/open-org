import { describe, expect, it } from "vitest";
import type { AppModule } from "../../src/web/module.js";
import { requireRole } from "../../src/web/middleware/roles.js";
import { buildTestApp } from "./app.js";

const mod: AppModule = {
  id: "probe",
  register({ app }) {
    app.get("/whoami", (c) => c.json({ role: c.get("actor")?.role, id: c.get("actor")?.personId }));
    app.post("/echo", async (c) => c.json(await c.req.parseBody()));
    app.post("/api/echo", async (c) => c.json(await c.req.json()));
    app.get("/admin-only", requireRole("admin"), (c) => c.text("ok"));
    app.delete("/thing", (c) => c.text("deleted"));
  },
};

describe("buildTestApp", () => {
  it("signs in as each role, creates the people row and adds CSRF and Origin to writes", async () => {
    const t = await buildTestApp({ modules: [mod] });
    expect(await (await t.as("admin").get("/whoami")).json()).toEqual({ role: "admin", id: 1 });
    expect(await (await t.as("team", 77).get("/whoami")).json()).toEqual({ role: "team", id: 77 });
    const row = t.db.prepare("select email, role from people where id = 77").get();
    expect(row).toEqual({ email: "person77@example.org", role: "team" });

    const form = await t.as("board").post("/echo", { a: "1" });
    expect(form.status).toBe(200);
    expect(await form.json()).toMatchObject({ a: "1" });
    const json = await t.as("board").post("/api/echo", { a: 1 }, { format: "json" });
    expect(await json.json()).toEqual({ a: 1 });
    expect((await t.as("team").delete("/thing")).status).toBe(200);

    expect((await t.as("team").get("/admin-only")).status).toBe(403);
    expect((await t.as("admin").get("/admin-only")).status).toBe(200);
  });

  it("anonymous has no session, and raw turns off the token and Origin", async () => {
    const t = await buildTestApp({ modules: [mod] });
    expect((await t.anonymous.get("/whoami")).status).toBe(302);
    expect((await t.anonymous.post("/api/echo", { a: 1 }, { format: "json" })).status).toBe(401);
    expect((await t.as("admin").post("/echo", { a: "1" }, { raw: true })).status).toBe(403);
  });

  it("ignores x-test-actor when realAuth is set", async () => {
    const t = await buildTestApp({ modules: [mod], realAuth: true });
    const res = await t.as("admin").get("/whoami");
    expect(res.status).toBe(302);
  });

  it("A-11 the fake authenticator gives an inactive person no session, as the real one does", async () => {
    const t = await buildTestApp({ modules: [mod] });
    expect((await t.as("team", 5).get("/whoami")).status).toBe(200);
    t.db.prepare("update people set active = 0 where id = 5").run();
    expect((await t.as("team", 5).get("/whoami")).status).toBe(302);
  });
});
