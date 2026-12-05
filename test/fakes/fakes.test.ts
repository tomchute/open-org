import { describe, expect, it } from "vitest";
import { DirectoryError, SignInError, type DirectoryUser } from "../../src/ports/index.js";
import { makeFakes } from "./index.js";

function users(n: number): DirectoryUser[] {
  return Array.from({ length: n }, (_, i) => ({
    id: String(100000000000000000000 + i),
    primaryEmail: `person${i}@example.org`,
    fullName: `Person ${i}`,
    suspended: false,
    archived: false,
  }));
}

describe("fakes", () => {
  it("fake directory pages 250 users by token and fails on a chosen page", async () => {
    const { googleDirectory } = makeFakes();
    googleDirectory.setUsers(users(250), 100);
    const p1 = await googleDirectory.listUsersPage({});
    expect(p1.users).toHaveLength(100);
    expect(p1.nextPageToken).toBeDefined();
    const p2 = await googleDirectory.listUsersPage({ pageToken: p1.nextPageToken });
    expect(p2.users).toHaveLength(100);
    const p3 = await googleDirectory.listUsersPage({ pageToken: p2.nextPageToken });
    expect(p3.users).toHaveLength(50);
    expect(p3.nextPageToken).toBeUndefined();
    expect(googleDirectory.calls).toHaveLength(3);

    googleDirectory.failOnPage(2, new DirectoryError("unreachable", "boom"));
    const again = await googleDirectory.listUsersPage({});
    await expect(googleDirectory.listUsersPage({ pageToken: again.nextPageToken })).rejects.toMatchObject({
      kind: "unreachable",
    });
  });

  it("fake sign-in records the scopes it was asked for and refuses an unknown code", async () => {
    const { googleSignIn } = makeFakes();
    const url = googleSignIn.authorizeUrl({
      state: "st1",
      nonce: "no1",
      codeChallenge: "cc",
      redirectUri: "https://open-org.example.org/auth/google/callback",
      scopes: ["openid", "email", "profile"],
    });
    expect(url.startsWith("https://accounts.example.test/authorize?")).toBe(true);
    const q = new URL(url).searchParams;
    expect(q.get("state")).toBe("st1");
    expect(q.get("nonce")).toBe("no1");
    expect(q.get("scope")).toBe("openid email profile");
    expect(googleSignIn.scopes).toEqual([["openid", "email", "profile"]]);

    await expect(googleSignIn.exchangeCode({ code: "nope", codeVerifier: "v", redirectUri: "r" })).rejects.toBeInstanceOf(
      SignInError,
    );
    googleSignIn.setClaims("good", { sub: "s1", email: "a@example.org", email_verified: true, hd: "example.org" });
    const claims = await googleSignIn.exchangeCode({ code: "good", codeVerifier: "v", redirectUri: "r" });
    expect(claims.nonce).toBe("no1");
    // a code is single-use, as Google's is
    await expect(googleSignIn.exchangeCode({ code: "good", codeVerifier: "v", redirectUri: "r" })).rejects.toBeInstanceOf(SignInError);
    googleSignIn.setClaims("good2", { sub: "s1", email: "a@example.org", email_verified: true, hd: "example.org" });
    googleSignIn.setNonceOverride("other");
    expect((await googleSignIn.exchangeCode({ code: "good2", codeVerifier: "v", redirectUri: "r" })).nonce).toBe("other");
  });

  it("fake discord records no call unless one is made, and a forced failure reaches the caller", async () => {
    const { discord } = makeFakes();
    expect(discord.calls).toEqual([]);
    expect(await discord.sendDirectMessage("1001", "hello")).toEqual({ ok: true });
    discord.failDmWith("dm_closed");
    expect(await discord.sendDirectMessage("1001", "again")).toEqual({ ok: false, reason: "dm_closed" });
    expect(discord.calls.map((c) => c.method)).toEqual(["sendDirectMessage", "sendDirectMessage"]);
    expect(discord.calls[1]?.args).toEqual(["1001", "again"]);
    discord.setMembers("g1", ["1001"]);
    expect(await discord.isGuildMember("g1", "1001")).toBe(true);
    expect(await discord.isGuildMember("g1", "1002")).toBe(false);
  });

  it("fake clock fires handlers in order when advanced and not after stop", () => {
    const { clock } = makeFakes({ now: "2026-01-05T09:00:00.000Z" });
    const fired: string[] = [];
    const a = clock.setInterval(() => fired.push("a"), 1000);
    clock.setInterval(() => fired.push("b"), 1500);
    clock.advance(3000);
    expect(fired).toEqual(["a", "b", "a", "a", "b"]);
    expect(clock.now().toISOString()).toBe("2026-01-05T09:00:03.000Z");
    a.stop();
    fired.length = 0;
    clock.advance(3000);
    expect(fired).toEqual(["b", "b"]);
  });

  it("fake claude records the key and model it was asked to test", async () => {
    const { claude } = makeFakes();
    expect(await claude.testKey({ apiKey: "sk-ant-TEST-0000", model: "model-x" })).toEqual({ ok: true });
    claude.respondWith({ ok: false, reason: "invalid_key" });
    expect(await claude.testKey({ apiKey: "sk-ant-TEST-0000", model: "model-x" })).toEqual({ ok: false, reason: "invalid_key" });
    expect(claude.calls[0]?.args).toEqual([{ apiKey: "sk-ant-TEST-0000", model: "model-x" }]);
  });
});
