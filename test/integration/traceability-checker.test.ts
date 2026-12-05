import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error the checker is a plain .mjs script
import { acceptanceIds, checkTraceability, containerLayerIds } from "../../scripts/check-traceability.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const specPath = path.join(root, "test/fixtures/traceability/spec.md");
const reportPath = path.join(root, "test/fixtures/traceability/report.json");
const spec = fs.readFileSync(specPath, "utf8");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as object;

type Result = { missing: string[]; covered: string[] };
const check = (s: string, r: object): Result => checkTraceability(s, r) as Result;

const reportWith = (...tests: [string, string][]) => ({ testResults: [{ assertionResults: tests.map(([title, status]) => ({ title, status })) }] });

describe("traceability checker", () => {
  it("reads criterion ids from bullet lines only and skips removed ones", () => {
    expect(acceptanceIds(spec) as string[]).toEqual(["AC-1.1", "AC-1.2", "AC-1.4", "AC-1.10", "AC-1.6"]);
  });

  it("an id with only a failed test is reported missing", () => {
    expect(check(spec, report).missing).toContain("AC-1.2");
    expect(check("- AC-2.1 x", reportWith(["AC-2.1 works", "failed"])).missing).toEqual(["AC-2.1"]);
    expect(check("- AC-2.1 x", reportWith(["AC-2.1 works", "skipped"])).missing).toEqual(["AC-2.1"]);
  });

  it("an id covered by one passed test is not", () => {
    const r = check(spec, report);
    expect(r.covered).toEqual(["AC-1.1", "AC-1.10"]);
    expect(check("- AC-2.1 x", reportWith(["AC-2.1 works", "failed"], ["AC-2.1 also works", "passed"]))).toEqual({ missing: [], covered: ["AC-2.1"] });
    expect(check("- AC-2.1 x", reportWith(["AC-2.1", "passed"])).covered).toEqual(["AC-2.1"]);
  });

  it("a removed id is ignored", () => {
    const r = check(spec, reportWith());
    expect([...r.missing, ...r.covered]).not.toContain("AC-1.3");
    expect(check("- AC-3.1 removed (D-13): gone", reportWith()).missing).toEqual([]);
  });

  it("a title that merely contains the id later in the text does not count", () => {
    expect(check(spec, report).missing).toContain("AC-1.4");
    expect(check("- AC-2.1 x", reportWith(["checks AC-2.1 in passing", "passed"])).missing).toEqual(["AC-2.1"]);
  });

  it("an id is not covered by a test for a longer id that starts with the same digits", () => {
    expect(check(spec, report).missing).toContain("AC-1.6");
    expect(check("- AC-1.1 x", reportWith(["AC-1.10 other", "passed"])).missing).toEqual(["AC-1.1"]);
  });

  it("text in source files is never counted: only the report decides", () => {
    expect(check("- AC-4.1 x", { testResults: [] }).missing).toEqual(["AC-4.1"]);
  });

  it("the command line exits 1 on the fixtures and names exactly the uncovered ids", () => {
    const run = spawnSync(process.execPath, [path.join(root, "scripts/check-traceability.mjs"), "--spec", specPath, "--report", reportPath], { encoding: "utf8" });
    expect(run.status).toBe(1);
    const named = run.stdout.split("\n").filter((l) => l.startsWith("MISSING ")).map((l) => l.slice("MISSING ".length));
    expect(named).toEqual(["AC-1.2", "AC-1.4", "AC-1.6"]);
    expect(named).toEqual(check(spec, report).missing);
  });

  it("the command line exits 0 when everything is covered", () => {
    const covered = reportWith(["AC-1.1 a", "passed"], ["AC-1.2 a", "passed"], ["AC-1.4 a", "passed"], ["AC-1.10 a", "passed"], ["AC-1.6 a", "passed"]);
    const tmp = path.join(root, "test/fixtures/traceability/.covered-report.json");
    fs.writeFileSync(tmp, JSON.stringify(covered));
    try {
      const run = spawnSync(process.execPath, [path.join(root, "scripts/check-traceability.mjs"), "--spec", specPath, "--report", tmp], { encoding: "utf8" });
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("All 5 acceptance criteria");
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  });

  it("B-5 a criterion marked as needing Docker is reported PARTIAL, never as a plain pass, and a missing test is still MISSING", () => {
    const marked = "- AC-1.1 Two layers. [container layer: needs Docker]\n- AC-1.2 Plain.\n- AC-1.3 Marked and untested. [container layer: needs Docker]\n- AC-1.4 removed (D-13): gone [container layer: needs Docker]";
    expect(containerLayerIds(marked) as string[]).toEqual(["AC-1.1", "AC-1.3"]);
    const tmp = path.join(root, "test/fixtures/traceability/.marked");
    fs.mkdirSync(tmp, { recursive: true });
    try {
      fs.writeFileSync(path.join(tmp, "spec.md"), marked);
      fs.writeFileSync(path.join(tmp, "report.json"), JSON.stringify(reportWith(["AC-1.1 a", "passed"], ["AC-1.2 a", "passed"])));
      const run = spawnSync(process.execPath, [path.join(root, "scripts/check-traceability.mjs"), "--spec", path.join(tmp, "spec.md"), "--report", path.join(tmp, "report.json")], { encoding: "utf8" });
      expect(run.status).toBe(1); // AC-1.3 has no test
      expect(run.stdout).toContain("PARTIAL AC-1.1 covered by tests except the container layer, which needs Docker");
      expect(run.stdout).toContain("MISSING AC-1.3");
      expect(run.stdout).not.toContain("PARTIAL AC-1.2");
      expect(run.stdout).not.toContain("PARTIAL AC-1.3");

      fs.writeFileSync(path.join(tmp, "report.json"), JSON.stringify(reportWith(["AC-1.1 a", "passed"], ["AC-1.2 a", "passed"], ["AC-1.3 a", "passed"])));
      const ok = spawnSync(process.execPath, [path.join(root, "scripts/check-traceability.mjs"), "--spec", path.join(tmp, "spec.md"), "--report", path.join(tmp, "report.json")], { encoding: "utf8" });
      expect(ok.status).toBe(0);
      expect(ok.stdout).toContain("1 acceptance criteria fully covered by passing tests; 2 covered except the container layer, which needs Docker");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("B-5 the real Phase 1 spec marks AC-1.1 as needing Docker for its container layer", () => {
    const real = fs.readFileSync(path.join(root, ".planning/phases/01-foundation/01-SPEC.md"), "utf8");
    expect(containerLayerIds(real) as string[]).toEqual(["AC-1.1"]);
  });
});
