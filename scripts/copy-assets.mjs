// Copies non-TypeScript assets into dist/ and checks that dist/ has the layout
// that `start`, the Dockerfile, the CLI and defaultMigrationsDir() all assume.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import process from "node:process";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
const dist = join(root, "dist");

function fail(message) {
  process.stderr.write(`copy-assets: ${message}\n`);
  process.exit(1);
}

function copyDir(from, to, filter) {
  if (!existsSync(from) || !statSync(from).isDirectory()) fail(`missing source directory ${relative(root, from)}`);
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    if (!filter(name)) continue;
    cpSync(join(from, name), join(to, name), { recursive: true });
  }
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

copyDir(join(src, "db", "migrations"), join(dist, "db", "migrations"), (n) => n.endsWith(".sql"));
copyDir(join(src, "web", "static"), join(dist, "web", "static"), () => true);

// Layout check.
const isTest = (f) => /\.test\.(ts|tsx)$/.test(f);
for (const file of walk(src)) {
  if (!/\.(ts|tsx)$/.test(file) || isTest(file) || file.endsWith(".d.ts")) continue;
  const compiled = join(dist, relative(src, file).replace(/\.tsx?$/, ".js"));
  if (!existsSync(compiled)) fail(`missing compiled file ${relative(root, compiled)}`);
}
if (!existsSync(join(dist, "db", "migrate.js"))) fail("missing dist/db/migrate.js");
if (!existsSync(join(dist, "db", "migrations", "0001_core.sql"))) fail("missing dist/db/migrations/0001_core.sql");
if (existsSync(join(dist, "test"))) fail("dist/test must not exist");
for (const file of walk(dist)) {
  if (/\.test\.js$/.test(file)) fail(`test file in dist: ${relative(root, file)}`);
}
