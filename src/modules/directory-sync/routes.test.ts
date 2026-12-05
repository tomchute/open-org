import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../test/helpers/app.js";
import type { DirectoryUser } from "../../ports/google-directory.js";
import { DirectoryError } from "../../ports/index.js";
import registry from "../registry/index.js";
import { findByDirectoryId } from "../registry/people.js";
import directorySync from "./index.js";

const users: DirectoryUser[] = Array.from({ length: 4 }, (_, i) => ({
  id: `gid-${i + 1}`,
  primaryEmail: `user${i + 1}@example.org`,
  fullName: `User ${i + 1}`,
  suspended: false,
  archived: false,
}));

describe("POST /sync/run", () => {
  it("AC-3.7 POST /sync/run as Admin runs one sync immediately; as Board member and Team member it is 403 and the fake directory records no call; signed out it is 401", async () => {
    const t = await buildTestApp({ modules: [directorySync, registry] });
    t.fakes.googleDirectory.setUsers(users);

    for (const role of ["board", "team"] as const) {
      expect((await t.as(role).post("/sync/run", {})).status, role).toBe(403);
    }
    expect((await t.anonymous.post("/sync/run", {})).status).toBe(401);
    expect(t.fakes.googleDirectory.calls).toEqual([]);

    const res = await t.as("admin").post("/sync/run", {}, { headers: { accept: "application/json" } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; counts: { created: number } };
    expect(body.ok).toBe(true);
    expect(body.counts.created).toBe(4);
    expect(t.fakes.googleDirectory.calls).toHaveLength(1);
    expect(findByDirectoryId(t.db, "gid-1")).toBeDefined();
  });

  it("the form post redirects to the People page with a fixed code, for success and for failure", async () => {
    const t = await buildTestApp({ modules: [directorySync, registry] });
    t.fakes.googleDirectory.setUsers(users);
    const ok = await t.as("admin").post("/sync/run", {});
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe("/people?msg=sync_ok");
    t.fakes.googleDirectory.failAlways(new DirectoryError("auth"));
    const bad = await t.as("admin").post("/sync/run", {});
    expect(bad.status).toBe(303);
    expect(bad.headers.get("location")).toBe("/people?msg=sync_failed");
    const json = await t.as("admin").post("/sync/run", {}, { headers: { accept: "application/json" } });
    expect(json.status).toBe(502);
    expect(await json.json()).toMatchObject({ ok: false, reason: expect.stringContaining("Google refused") });
  });

  it("Sync now shows a notice on the People page afterwards, for success and for failure (builders' note)", async () => {
    const t = await buildTestApp({ modules: [directorySync, registry] });
    t.fakes.googleDirectory.setUsers(users);
    const admin = t.as("admin");
    const ok = await admin.post("/sync/run", {});
    const okPage = await (await admin.get(ok.headers.get("location") as string)).text();
    expect(okPage).toContain("The directory sync finished.");
    t.fakes.googleDirectory.failAlways(new DirectoryError("auth"));
    const bad = await admin.post("/sync/run", {});
    const badPage = await (await admin.get(bad.headers.get("location") as string)).text();
    expect(badPage).toContain("The directory sync did not finish and nothing was changed");
    expect(badPage).not.toContain("The directory sync finished.");
  });

  it("the sync form needs the CSRF token and a same-site Origin", async () => {
    const t = await buildTestApp({ modules: [directorySync, registry] });
    t.fakes.googleDirectory.setUsers(users);
    const admin = t.as("admin");
    expect((await admin.post("/sync/run", {}, { raw: true })).status).toBe(403);
    expect((await admin.post("/sync/run", {}, { headers: { origin: "https://evil.example.com" } })).status).toBe(403);
    expect(
      (await admin.request("/sync/run", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-csrf-token": "wrong" }, body: "" })).status,
    ).toBe(403);
    expect(t.fakes.googleDirectory.calls).toEqual([]);
  });
});
