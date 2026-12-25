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
      rows: [{ id: "0044/001", status: "verified", codeLocation: codeFile, testName: "ok.test.ts passes", commit: "112b72d", evidencePath: evFile }],
    }));
    const accepted = verifyTaskLedger(acceptedPath, { expectedIds: ["0044/001"], checkGitCommit: sha => sha === "112b72d" });
    assert.equal(accepted.ok, true);
    assert.equal(accepted.structuralOk, true);
    assert.equal(accepted.productAccepted, true);

    const openPath = join(dir, "open.json");
    writeFileSync(openPath, JSON.stringify({
      summary: { counts: { verified: 1, "needs-evidence": 1 } },
      rows: [
        { id: "0044/001", status: "verified", codeLocation: codeFile, testName: "ok.test.ts passes", commit: "112b72d", evidencePath: evFile },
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
        { id: "0044/001", status: "verified", codeLocation: join(dir, "missing.ts"), testName: "real.test", commit: "112b72d", evidencePath: join(dir, "ledger.json") },
        { id: "0044/001", status: "verified", codeLocation: codeFile, testName: "", commit: "deadbeef", evidencePath: emptyEv },
        { id: "0044/003", status: "verified", codeLocation: codeFile, testName: "real.test", commit: "112b72d", evidencePath: codeFile },
        { id: "0044/004", status: "bogus", codeLocation: codeFile, testName: "real.test", commit: "112b72d", evidencePath: evFile },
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
