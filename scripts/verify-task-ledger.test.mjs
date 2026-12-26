import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyTaskLedger } from "./verify-task-ledger.mjs";

test("verifyTaskLedger rejects empty ledgers and synthetic false-green 0044/999 rows", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-a1-"));
  try {
    const emptyPath = join(dir, "empty.json");
    writeFileSync(emptyPath, JSON.stringify({ rows: [] }));
    const emptyRes = verifyTaskLedger(emptyPath);
    assert.equal(emptyRes.structuralOk, false);
    assert.equal(emptyRes.productAccepted, false);
    assert.ok(emptyRes.issues.some(i => i.code === "EMPTY_LEDGER"));

    const fakePath = join(dir, "fake.json");
    writeFileSync(fakePath, JSON.stringify({
      rows: [{ id: "0044/999", status: "verified", codeLocation: "GOAL.md", testName: "fake", commit: "xxxx", evidencePath: "" }],
    }));
    const fakeRes = verifyTaskLedger(fakePath, { expectedIds: ["0044/001"] });
    assert.equal(fakeRes.structuralOk, false);
    assert.equal(fakeRes.productAccepted, false);
    const fakeCodes = new Set(fakeRes.issues.map(i => i.code));
    assert.ok(fakeCodes.has("NON_CODE_LOCATION"));
    assert.ok(fakeCodes.has("PLACEHOLDER_TEST_NAME"));
    assert.ok(fakeCodes.has("INVALID_COMMIT_SHA"));
    assert.ok(fakeCodes.has("VERIFIED_MISSING_EVIDENCE_PATH"));
    assert.ok(fakeCodes.has("MISSING_EXPECTED_ID"));
    assert.ok(fakeCodes.has("UNEXPECTED_ID"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyTaskLedger rejects B4 untrusted URL, empty expected/actual, and missing test in Vitest JSON without network calls", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-b4-"));
  try {
    const codeFile = join(dir, "real.ts");
    writeFileSync(codeFile, "export const v = 1;\n");
    const vitestReport = join(dir, "vitest-report.json");
    writeFileSync(vitestReport, JSON.stringify({
      testResults: [
        { name: "/repo/src/real.test.ts", status: "passed", assertionResults: [{ fullName: "real math works", title: "works", status: "passed" }] },
      ],
    }));

    const b4Path = join(dir, "b4.json");
    writeFileSync(b4Path, JSON.stringify({
      summary: { counts: { verified: 1 } },
      rows: [{
        id: "0045/001",
        status: "verified",
        codeLocation: codeFile,
        testName: "noSuchExample20261225",
        expected: "",
        actual: "",
        commit: "8b5bdea",
        evidencePath: "https://example.invalid/absent",
      }],
    }));
    const b4Res = verifyTaskLedger(b4Path, { expectedIds: ["0045/001"], checkGitCommit: () => true });
    assert.equal(b4Res.structuralOk, false);
    assert.equal(b4Res.productAccepted, false);
    const codes = new Set(b4Res.issues.map(i => i.code));
    assert.ok(codes.has("UNTRUSTED_EVIDENCE_URL"));
    assert.ok(codes.has("VERIFIED_MISSING_EXPECTED"));
    assert.ok(codes.has("VERIFIED_MISSING_ACTUAL"));

    const ghostTestPath = join(dir, "ghost.json");
    writeFileSync(ghostTestPath, JSON.stringify({
      summary: { counts: { verified: 1 } },
      rows: [{
        id: "0045/001",
        status: "verified",
        codeLocation: codeFile,
        testName: "noSuchExample20261225",
        expected: "Document chain must match expected intake count",
        actual: "Matched 3 documents across 3 files",
        commit: "8b5bdea",
        evidencePath: vitestReport,
      }],
    }));
    const ghostRes = verifyTaskLedger(ghostTestPath, { expectedIds: ["0045/001"], checkGitCommit: () => true });
    assert.equal(ghostRes.structuralOk, false);
    assert.ok(ghostRes.issues.some(i => i.code === "TEST_NOT_FOUND_IN_EVIDENCE"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyTaskLedger separates structuralOk from productAccepted and rejects invalid statuses, bare source evidence, and stale counts", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-"));
  try {
    const codeFile = join(dir, "ok.ts");
    const evFile = join(dir, "proof.json");
    const emptyEv = join(dir, "empty.json");
    writeFileSync(codeFile, "export const x = 1;\n");
    writeFileSync(evFile, '{"ok":true}\n');
    writeFileSync(emptyEv, "");

    const acceptedPath = join(dir, "accepted.json");
    writeFileSync(acceptedPath, JSON.stringify({
      summary: { counts: { verified: 1 } },
      rows: [{ id: "0044/001", status: "verified", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Computes exact output", actual: "Matched exact output", commit: "112b72d", evidencePath: evFile }],
    }));
    const accepted = verifyTaskLedger(acceptedPath, { expectedIds: ["0044/001"], checkGitCommit: sha => sha === "112b72d" });
    assert.equal(accepted.ok, true);
    assert.equal(accepted.structuralOk, true);
    assert.equal(accepted.productAccepted, true);

    const openPath = join(dir, "open.json");
    writeFileSync(openPath, JSON.stringify({
      summary: { counts: { verified: 1, "needs-evidence": 1 } },
      rows: [
        { id: "0044/001", status: "verified", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Computes exact output", actual: "Matched exact output", commit: "112b72d", evidencePath: evFile },
        { id: "0044/002", status: "needs-evidence", codeLocation: codeFile, testName: "", commit: "", evidencePath: "" },
      ],
    }));
    const openRes = verifyTaskLedger(openPath, { expectedIds: ["0044/001", "0044/002"], checkGitCommit: () => true });
    assert.equal(openRes.structuralOk, true);
    assert.equal(openRes.productAccepted, false);
    assert.equal(openRes.openCount, 1);

    const badPath = join(dir, "bad.json");
    writeFileSync(badPath, JSON.stringify({
      summary: { counts: { verified: 99 } },
      rows: [
        { id: "0044/001", status: "verified", codeLocation: join(dir, "missing.ts"), testName: "real.test", expected: "Expect A", actual: "Got A", commit: "112b72d", evidencePath: join(dir, "ledger.json") },
        { id: "0044/001", status: "verified", codeLocation: codeFile, testName: "", expected: "Expect B", actual: "Got B", commit: "deadbeef", evidencePath: emptyEv },
        { id: "0044/003", status: "verified", codeLocation: codeFile, testName: "real.test", expected: "Expect C", actual: "Got C", commit: "112b72d", evidencePath: codeFile },
        { id: "0044/004", status: "bogus", codeLocation: codeFile, testName: "real.test", expected: "Expect D", actual: "Got D", commit: "112b72d", evidencePath: evFile },
      ],
    }));
    const bad = verifyTaskLedger(badPath, { checkGitCommit: sha => sha === "112b72d" });
    assert.equal(bad.ok, false);
    const codes = new Set(bad.issues.map(i => i.code));
    assert.ok(codes.has("DUPLICATE_ID"));
    assert.ok(codes.has("SELF_LEDGER_EVIDENCE"));
    assert.ok(codes.has("MISSING_CODE_LOCATION"));
    assert.ok(codes.has("EMPTY_EVIDENCE_FILE"));
    assert.ok(codes.has("VERIFIED_MISSING_TEST_NAME"));
    assert.ok(codes.has("UNKNOWN_COMMIT_SHA"));
    assert.ok(codes.has("NON_EVIDENCE_PATH"));
    assert.ok(codes.has("INVALID_STATUS"));
    assert.ok(codes.has("SUMMARY_COUNT_MISMATCH"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
