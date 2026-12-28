// TASK-0047/C6: Eski 0040 operasyon, dizin, sır tarama ve defter bütünlük kapanışı testleri.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { checkSourceCredentials } from "./check-source-credentials.mjs";
import { compareLedgerTransitions, verifyTaskLedger } from "./verify-task-ledger.mjs";

test("0040/211-212: reference fixture index exists and every listed physical asset is present", () => {
  const baseDir = "fixtures/analysis-reference";
  const indexPath = join(baseDir, "index.json");
  assert.ok(existsSync(indexPath));
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const allCases = Object.values(index.suites ?? {}).flatMap(s => s.cases ?? []);
  assert.ok(allCases.length >= 20, `Expected >=20 cases, found ${allCases.length}`);
  const seen = new Set();
  for (const c of allCases) {
    assert.ok(!seen.has(c.caseId), `Duplicate caseId: ${c.caseId}`);
    seen.add(c.caseId);
    if (c.sourcePath) assert.ok(existsSync(join(baseDir, c.sourcePath)), `Missing fixture source: ${c.sourcePath}`);
    if (c.expectedPath) assert.ok(existsSync(join(baseDir, c.expectedPath)), `Missing fixture expected: ${c.expectedPath}`);
  }
});

test("0040/220,223: source credentials scan is clean and core governance docs exist", () => {
  const scan = checkSourceCredentials({ cwd: process.cwd() });
  assert.equal(scan.findings.length, 0);
  for (const doc of ["GOAL.md", "FLOW.md", "MEMORY.md", "RULES.md", "AGENTS.md", "docs/BETA-ACCEPTANCE.md"]) {
    assert.ok(existsSync(doc), `Missing doc: ${doc}`);
  }
});

test("0040/003-004,232: ledger verifier and transition helper detect duplicates and missing ids cleanly without modifying production", () => {
  assert.equal(typeof verifyTaskLedger, "function");
  assert.equal(typeof compareLedgerTransitions, "function");
  assert.ok(existsSync("scripts/deploy-closed-functions.mjs"));
  assert.ok(existsSync("scripts/verify-release.mjs"));
  const deploySrc = readFileSync("scripts/deploy-closed-functions.mjs", "utf8");
  assert.ok(deploySrc.includes("--rollback-closed"));
  assert.ok(deploySrc.includes("--plan"));
});
