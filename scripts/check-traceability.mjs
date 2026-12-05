#!/usr/bin/env node
// Fails when a non-removed acceptance criterion in the spec has no passing test.
//
//   node scripts/check-traceability.mjs [--spec <path>] [--report <path>]
//
// A criterion is a bullet line of the spec that begins with an id such as `AC-8.3`, unless the line says
// `removed (D-`. A test covers an id when it passed and its TITLE begins with that id followed by a space
// (or is the id alone). Test titles are read from a Vitest JSON report; source files are never searched.
//
// A criterion line of the spec may end with `[container layer: needs Docker]`. Tests alone can then never prove
// all of it, so the checker reports it as PARTIAL (covered by tests except the container layer) instead of a plain
// pass. The marker is read from the spec, not from any source file. A missing test is still MISSING.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import process from "node:process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ID = /^\s*[-*]\s+(AC-\d+\.\d+)(?=[\s:,.;)]|$)/;

/** The ids to prove, in spec order, without duplicates. */
export function acceptanceIds(specText) {
  const ids = [];
  for (const line of specText.split(/\r?\n/)) {
    const m = ID.exec(line);
    if (!m || line.includes("removed (D-")) continue;
    if (!ids.includes(m[1])) ids.push(m[1]);
  }
  return ids;
}

const CONTAINER_MARKER = "[container layer: needs Docker]";

/** The ids whose spec line says part of the criterion needs Docker, in spec order. */
export function containerLayerIds(specText) {
  const ids = [];
  for (const line of specText.split(/\r?\n/)) {
    const m = ID.exec(line);
    if (m && !line.includes("removed (D-") && line.includes(CONTAINER_MARKER) && !ids.includes(m[1])) ids.push(m[1]);
  }
  return ids;
}

/** @param {string} specText @param {object} report a Vitest JSON report */
export function checkTraceability(specText, report) {
  const passedTitles = [];
  for (const file of report?.testResults ?? []) {
    for (const a of file.assertionResults ?? []) {
      if (a.status === "passed" && typeof a.title === "string") passedTitles.push(a.title);
    }
  }
  const covers = (id) => passedTitles.some((title) => title === id || title.startsWith(`${id} `));
  const covered = [];
  const missing = [];
  for (const id of acceptanceIds(specText)) (covers(id) ? covered : missing).push(id);
  return { missing, covered };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--spec") out.spec = argv[++i];
    else if (argv[i] === "--report") out.report = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return out;
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const args = parseArgs(process.argv.slice(2));
  const specPath = path.resolve(args.spec ?? path.join(root, ".planning/phases/01-foundation/01-SPEC.md"));
  let reportPath = args.report ? path.resolve(args.report) : undefined;
  let tempDir;
  if (!reportPath) {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "open-org-trace-"));
    reportPath = path.join(tempDir, "report.json");
    // A failing test makes vitest exit non-zero; the report is still written and the missing ids say what failed.
    spawnSync("npx", ["vitest", "run", "--reporter=json", `--outputFile=${reportPath}`], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  }
  try {
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    const specText = fs.readFileSync(specPath, "utf8");
    const { missing, covered } = checkTraceability(specText, report);
    const partial = containerLayerIds(specText).filter((id) => covered.includes(id));
    for (const id of partial) process.stdout.write(`PARTIAL ${id} covered by tests except the container layer, which needs Docker\n`);
    const full = covered.length - partial.length;
    if (missing.length > 0) {
      for (const id of missing) process.stdout.write(`MISSING ${id}\n`);
      process.stdout.write(`${full} fully covered, ${partial.length} covered except the container layer, ${missing.length} missing\n`);
      process.exitCode = 1;
    } else {
      process.stdout.write(
        partial.length === 0
          ? `All ${covered.length} acceptance criteria have a passing test\n`
          : `${full} acceptance criteria fully covered by passing tests; ${partial.length} covered except the container layer, which needs Docker\n`,
      );
    }
  } finally {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
  }
}
