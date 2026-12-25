import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyTaskLedger } from "./verify-task-ledger.mjs";

test("verifyTaskLedger accepts a valid ledger and rejects duplicate IDs, self-ledger loops, empty evidence, and stale summary counts", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-"));
  try {
    const codeFile = join(dir, "ok.ts");
    const evFile = join(dir, "proof.json");
    const emptyEv = join(dir, "empty.json");
    writeFileSync(codeFile, "export const x = 1;\n");
    writeFileSync(evFile, '{"ok":true}\n');
    writeFileSync(emptyEv, "");

    const goodPath = join(dir, "good.json");
    writeFileSync(goodPath, JSON.stringify({
      summary: { counts: { verified: 1 } },
      rows: [{ id: "0044/001", status: "verified", codeLocation: codeFile, testName: "ok.test", commit: "abc", evidencePath: evFile }],
    }));
    assert.equal(verifyTaskLedger(goodPath).ok, true);

    const badPath = join(dir, "bad.json");
    writeFileSync(badPath, JSON.stringify({
      summary: { counts: { verified: 99 } },
      rows: [
        { id: "0044/001", status: "verified", codeLocation: join(dir, "missing.ts"), testName: "t", commit: "abc", evidencePath: join(dir, "ledger.json") },
        { id: "0044/001", status: "verified", codeLocation: codeFile, testName: "", commit: "abc", evidencePath: emptyEv },
      ],
    }));
    const bad = verifyTaskLedger(badPath);
    assert.equal(bad.ok, false);
    const codes = new Set(bad.issues.map(i => i.code));
    assert.ok(codes.has("DUPLICATE_ID"));
    assert.ok(codes.has("SELF_LEDGER_EVIDENCE"));
    assert.ok(codes.has("MISSING_CODE_LOCATION"));
    assert.ok(codes.has("EMPTY_EVIDENCE_FILE"));
    assert.ok(codes.has("VERIFIED_MISSING_TEST_NAME"));
    assert.ok(codes.has("SUMMARY_COUNT_MISMATCH"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
