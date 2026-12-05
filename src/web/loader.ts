import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { AppModule } from "./module.js";

const DEFAULT_ORDER = 100;

function isModule(value: unknown): value is AppModule {
  if (value === null || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return typeof m["id"] === "string" && m["id"] !== "" && typeof m["register"] === "function";
}

/**
 * Finds every `<dir>/<name>/index.js` (or `index.ts`), imports it and returns the default export,
 * sorted by (order ?? 100, id). A missing `dir` yields no modules. A sub-directory with no index file
 * is skipped. An index with the wrong shape, or a duplicate id, is an error naming the directory.
 */
export async function discoverModules(dir: string): Promise<AppModule[]> {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [];
  const found: { module: AppModule; dir: string }[] = [];
  const names = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  for (const name of names) {
    const moduleDir = path.resolve(dir, name);
    const file = ["index.js", "index.ts"].map((f) => path.join(moduleDir, f)).find((f) => fs.existsSync(f));
    if (!file) continue;
    let imported: { default?: unknown };
    try {
      imported = (await import(pathToFileURL(file).href)) as { default?: unknown };
    } catch (err) {
      throw new Error(`Module in ${moduleDir} could not be loaded: ${err instanceof Error ? err.message : "unknown error"}`, { cause: err });
    }
    if (!isModule(imported.default)) {
      throw new Error(`Module in ${moduleDir} must default-export an object with a string "id" and a "register" function`);
    }
    const loaded: AppModule = imported.default;
    const previous = found.find((f) => f.module.id === loaded.id);
    if (previous) {
      throw new Error(`Duplicate module id "${previous.module.id}" in ${previous.dir} and ${moduleDir}`);
    }
    found.push({ module: loaded, dir: moduleDir });
  }
  return found
    .map((f) => f.module)
    .sort((a, b) => (a.order ?? DEFAULT_ORDER) - (b.order ?? DEFAULT_ORDER) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Sorts module objects the same way discovery does (used for `deps.modules`). */
export function sortModules(modules: AppModule[]): AppModule[] {
  return [...modules].sort((a, b) => (a.order ?? DEFAULT_ORDER) - (b.order ?? DEFAULT_ORDER) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
