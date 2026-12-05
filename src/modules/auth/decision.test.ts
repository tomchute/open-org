import { describe, expect, it } from "vitest";
import { exampleConfig } from "../../../test/helpers/config.js";
import { makeTestDb } from "../../../test/helpers/db.js";
import type { IdClaims } from "../../ports/google-signin.js";
import { getPerson, insertPerson, listPeople, setActive } from "../registry/people.js";
import { decideSignIn } from "./decision.js";

const NOW = "2026-01-01T00:00:00.000Z";
const config = exampleConfig();

function claims(over: Partial<IdClaims> = {}): IdClaims {
  return { sub: "sub-1", email: "user@example.org", email_verified: true, hd: "example.org", name: "User", ...over };
}
function decide(db: ReturnType<typeof makeTestDb>, c: IdClaims) {
  return decideSignIn({ db, config, now: NOW }, c);
}
function withUser(email = "user@example.org", extra: Partial<Parameters<typeof insertPerson>[1]> = {}) {
  const db = makeTestDb();
  const p = insertPerson(db, { email, displayName: "User", ...extra }, NOW);
  return { db, p };
}

describe("decideSignIn", () => {
  it("AC-2.1 an active in-domain person with a verified email is accepted", () => {
    const { db, p } = withUser();
    expect(decide(db, claims())).toEqual({ kind: "ok", personId: p.id });
  });

  it("AC-2.2 user@gmail.com, user@example.org.evil.test and user@sub.example.org are refused when the domain is example.org", () => {
    const { db } = withUser();
    for (const email of [
      "user@gmail.com",
      "user@example.org.evil.test",
      "user@sub.example.org",
      "user@example.org@evil.test",
      "user@evilexample.org",
      "user",
      "",
    ]) {
      // hd is correct so only the email check can refuse these.
      expect(decide(db, claims({ email }))).toEqual({ kind: "refused", reason: "domain" });
    }
  });

  it("AC-2.3 email_verified false is refused; a matching hd claim with an outside email is refused; domain comparison ignores letter case", () => {
    const { db, p } = withUser();
    expect(decide(db, claims({ email_verified: false }))).toEqual({ kind: "refused", reason: "unverified" });
    expect(decide(db, claims({ email_verified: "true" as unknown as boolean }))).toEqual({ kind: "refused", reason: "unverified" });
    expect(decide(db, claims({ email: "user@gmail.com", hd: "example.org" }))).toEqual({ kind: "refused", reason: "domain" });
    expect(decide(db, claims({ email: "User@EXAMPLE.ORG", hd: "Example.Org" }))).toEqual({ kind: "ok", personId: p.id });
  });

  it("AC-2.3 a verified in-domain email with no hd claim is refused, and so is an hd that is another domain", () => {
    const { db } = withUser();
    const noHd = claims();
    delete noHd.hd;
    expect(decide(db, noHd)).toEqual({ kind: "refused", reason: "domain" });
    expect(decide(db, claims({ hd: "other.example" }))).toEqual({ kind: "refused", reason: "domain" });
    expect(decide(db, claims({ hd: "" }))).toEqual({ kind: "refused", reason: "domain" });
  });

  it("AC-2.5 an email held by an inactive old record and an active new record signs in as the active one", () => {
    const db = makeTestDb();
    const old = insertPerson(db, { email: "user@example.org", displayName: "Old" }, NOW);
    setActive(db, old.id, false, "left", NOW);
    const fresh = insertPerson(db, { email: "user@example.org", displayName: "New" }, NOW);
    expect(decide(db, claims())).toEqual({ kind: "ok", personId: fresh.id });
    expect(getPerson(db, old.id)?.googleSub).toBeNull();
  });

  it("AC-2.5 an inactive person is refused", () => {
    const { db, p } = withUser();
    setActive(db, p.id, false, "left", NOW);
    expect(decide(db, claims())).toEqual({ kind: "refused", reason: "inactive" });
    expect(getPerson(db, p.id)?.active).toBe(false);
  });

  it("AC-2.6 an in-domain person absent from the registry is refused not_in_registry unless the email is the first-Admin email", () => {
    const db = makeTestDb();
    expect(decide(db, claims({ email: "new.starter@example.org" }))).toEqual({ kind: "refused", reason: "not_in_registry" });
    expect(listPeople(db)).toHaveLength(0);
    const first = decide(db, claims({ email: config.firstAdminEmail, sub: "sub-f" }));
    expect(first.kind).toBe("ok");
  });

  it("AC-6.1 the first sign-in by the first-Admin email on an empty registry creates an Admin without a directory ID, and other@example.org on an empty registry is refused", () => {
    const db = makeTestDb();
    expect(decide(db, claims({ email: "other@example.org" }))).toEqual({ kind: "refused", reason: "not_in_registry" });
    const r = decide(db, claims({ email: "First.Admin@example.org", sub: "sub-f", name: "Fay" }));
    expect(r.kind).toBe("ok");
    const people = listPeople(db);
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ role: "admin", googleId: null, googleSub: "sub-f", displayName: "Fay", active: true });
  });

  it("the first-Admin email is created as Team, not Admin, when another active Admin exists, and regains Admin only when none is left", () => {
    const db = makeTestDb();
    const boss = insertPerson(db, { email: "boss@example.org", displayName: "Boss", role: "admin" }, NOW);
    const r = decide(db, claims({ email: config.firstAdminEmail, sub: "sub-f" }));
    expect(r.kind).toBe("ok");
    const first = listPeople(db).find((p) => p.email === config.firstAdminEmail);
    expect(first?.role).toBe("team");
    // Second sign-in does not elevate while the boss is an active Admin.
    decide(db, claims({ email: config.firstAdminEmail, sub: "sub-f" }));
    expect(getPerson(db, first!.id)?.role).toBe("team");
    setActive(db, boss.id, false, "left", NOW);
    decide(db, claims({ email: config.firstAdminEmail, sub: "sub-f" }));
    expect(getPerson(db, first!.id)?.role).toBe("admin");
  });

  it("AC-2.10 a subject different from the directory ID signs in by email and both are stored; a later different subject is refused", () => {
    const { db, p } = withUser("user@example.org", { googleId: "dir-100" });
    expect(decide(db, claims({ sub: "tok-999" }))).toEqual({ kind: "ok", personId: p.id });
    expect(getPerson(db, p.id)).toMatchObject({ googleId: "dir-100", googleSub: "tok-999" });
    expect(decide(db, claims({ sub: "tok-999" }))).toEqual({ kind: "ok", personId: p.id });
    expect(decide(db, claims({ sub: "tok-other" }))).toEqual({ kind: "refused", reason: "subject_mismatch" });
    expect(getPerson(db, p.id)?.googleSub).toBe("tok-999");
  });

  it("a subject already stored on another person is refused and nothing is created", () => {
    const db = makeTestDb();
    insertPerson(db, { email: "a@example.org", displayName: "A", googleSub: "shared" }, NOW);
    insertPerson(db, { email: "b@example.org", displayName: "B" }, NOW);
    expect(decide(db, claims({ email: "b@example.org", sub: "shared" }))).toEqual({ kind: "refused", reason: "subject_mismatch" });
    const fresh = makeTestDb();
    insertPerson(fresh, { email: "a@example.org", displayName: "A", googleSub: "shared" }, NOW);
    expect(decide(fresh, claims({ email: config.firstAdminEmail, sub: "shared" }))).toEqual({ kind: "refused", reason: "subject_mismatch" });
    expect(listPeople(fresh)).toHaveLength(1);
  });
});
