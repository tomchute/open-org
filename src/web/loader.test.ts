import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { discoverModules } from "./loader.js";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../test/fixtures/modules");
const tmpDirs: string[] = [];

function tmpModules(files: Record<string, string | null>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-modules-"));
  tmpDirs.push(dir);
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const [name, source] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, name));
    if (source !== null) fs.writeFileSync(path.join(dir, name, "index.js"), source);
  }
  return dir;
}

const mod = (id: string, order?: number): string =>
  `export default { id: ${JSON.stringify(id)}, ${order === undefined ? "" : `order: ${order},`} register() {} };`;

afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("discoverModules", () => {
  it("modules in a directory are discovered, ordered by order then id, and a duplicate id is a start-up error", async () => {
    const fromFixtures = await discoverModules(fixtures);
    expect(fromFixtures.map((m) => m.id)).toEqual(["beta", "alpha"]);

    const dir = tmpModules({ c: mod("c"), a: mod("a"), b: mod("b", 1), empty: null });
    expect((await discoverModules(dir)).map((m) => m.id)).toEqual(["b", "a", "c"]);

    const dup = tmpModules({ one: mod("same"), two: mod("same") });
    await expect(discoverModules(dup)).rejects.toThrow(/Duplicate module id "same".*one.*two/);
  });

  it("a directory whose index has a bad shape is a start-up error naming the directory", async () => {
    const dir = tmpModules({ broken: 'export default { id: "x" };' });
    await expect(discoverModules(dir)).rejects.toThrow(/broken/);
  });

  it("a missing modules directory yields no modules", async () => {
    expect(await discoverModules(path.join(os.tmpdir(), "open-org-does-not-exist-0000"))).toEqual([]);
  });
});
