import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { compareLedgerTransitions, verifyTaskLedger } from "./verify-task-ledger.mjs";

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
      rows: [{ id: "0044/999", status: "verified", env: "pending", codeLocation: "GOAL.md", testName: "fake", commit: "xxxx", evidencePath: "" }],
    }));
    const fakeRes = verifyTaskLedger(fakePath, { expectedIds: ["0044/001"] });
    assert.equal(fakeRes.structuralOk, false);
    assert.equal(fakeRes.productAccepted, false);
    const fakeCodes = new Set(fakeRes.issues.map(i => i.code));
    assert.ok(fakeCodes.has("NON_CODE_LOCATION"));
    assert.ok(fakeCodes.has("PLACEHOLDER_TEST_NAME"));
    assert.ok(fakeCodes.has("INVALID_COMMIT_SHA"));
    assert.ok(fakeCodes.has("VERIFIED_MISSING_EVIDENCE_PATH"));
    assert.ok(fakeCodes.has("INVALID_VERIFIED_ENV"));
    assert.ok(fakeCodes.has("MISSING_EXPECTED_ID"));
    assert.ok(fakeCodes.has("UNEXPECTED_ID"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyTaskLedger rejects B4/C5 untrusted URL, partial multi-test match, skipped/failed subtests, common words, and pending env", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-c5-"));
  try {
    const codeFile = join(dir, "real.ts");
    writeFileSync(codeFile, "export const v = 1;\n");
    const vitestReport = join(dir, "vitest-report.json");
    writeFileSync(vitestReport, JSON.stringify({
      testResults: [
        {
          name: "/repo/src/features/files/task46-multi-source.test.ts",
          status: "passed",
          assertionResults: [
            { fullName: "multi source computes coverage", title: "computes coverage", status: "passed" },
          ],
        },
        {
          name: "/repo/src/features/files/with-skip.test.ts",
          status: "passed",
          assertionResults: [
            { fullName: "suite keeps one pass", title: "keeps one pass", status: "passed" },
            { fullName: "suite skips critical check", title: "skips critical check", status: "skipped" },
          ],
        },
        {
          name: "/repo/src/features/files/with-fail.test.ts",
          status: "passed",
          assertionResults: [
            { fullName: "suite has failure", title: "has failure", status: "failed" },
          ],
        },
      ],
    }));

    const b4Path = join(dir, "b4.json");
    writeFileSync(b4Path, JSON.stringify({
      summary: { counts: { verified: 1 } },
      rows: [{
        id: "0045/001",
        status: "verified",
        env: "local-vitest",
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
    const codes = new Set(b4Res.issues.map(i => i.code));
    assert.ok(codes.has("UNTRUSTED_EVIDENCE_URL"));
    assert.ok(codes.has("VERIFIED_MISSING_EXPECTED"));
    assert.ok(codes.has("VERIFIED_MISSING_ACTUAL"));

    // C5: Mevcut dosyanın yanına uydurma dosya eklenirse kabul reddedilmeli.
    const partialMatchPath = join(dir, "partial.json");
    writeFileSync(partialMatchPath, JSON.stringify({
      summary: { counts: { verified: 1 } },
      rows: [{
        id: "0046/001",
        status: "verified",
        env: "local-vitest",
        codeLocation: codeFile,
        testName: "task46-multi-source.test.ts + fictional-missing.test.ts",
        expected: "Both listed test files must exist and pass",
        actual: "Checking partial match rejection",
        commit: "c54e2f0",
        evidencePath: vitestReport,
      }],
    }));
    const partialRes = verifyTaskLedger(partialMatchPath, { expectedIds: ["0046/001"], checkGitCommit: () => true });
    assert.equal(partialRes.structuralOk, false);
    assert.equal(partialRes.productAccepted, false);
    assert.ok(partialRes.issues.some(i => i.code === "TEST_NOT_FOUND_IN_EVIDENCE" && i.testName === "fictional-missing.test.ts"));

    // C5: Atlanmış alt test, başarısız alt test, ortak sözcük ve pending env reddedilmeli.
    const strictPath = join(dir, "strict.json");
    writeFileSync(strictPath, JSON.stringify({
      summary: { counts: { verified: 4 } },
      rows: [
        {
          id: "0047/474",
          status: "verified",
          env: "local-vitest",
          codeLocation: codeFile,
          testName: "with-skip.test.ts",
          expected: "Skipped subtest must not count as verified",
          actual: "File reported skipped assertion",
          commit: "c54e2f0",
          evidencePath: vitestReport,
        },
        {
          id: "0047/475",
          status: "verified",
          env: "local-vitest",
          codeLocation: codeFile,
          testName: "with-fail.test.ts",
          expected: "Failed subtest must block acceptance",
          actual: "File reported failed assertion",
          commit: "c54e2f0",
          evidencePath: vitestReport,
        },
        {
          id: "0047/473",
          status: "verified",
          env: "local-vitest",
          codeLocation: codeFile,
          testName: "passes verify check",
          expected: "Generic stopwords must be rejected",
          actual: "No specific test title provided",
          commit: "c54e2f0",
          evidencePath: vitestReport,
        },
        {
          id: "0047/476",
          status: "verified",
          env: "pending",
          codeLocation: codeFile,
          testName: "task46-multi-source.test.ts::multi source computes coverage",
          expected: "Verified rows must declare concrete environment",
          actual: "Pending env label rejected",
          commit: "c54e2f0",
          evidencePath: vitestReport,
        },
      ],
    }));
    const strictRes = verifyTaskLedger(strictPath, { checkGitCommit: () => true });
    assert.equal(strictRes.structuralOk, false);
    const strictCodes = new Map(strictRes.issues.map(i => [i.id, i.code]));
    assert.equal(strictCodes.get("0047/474"), "TEST_SKIPPED_IN_EVIDENCE");
    assert.equal(strictCodes.get("0047/475"), "TEST_FAILED_IN_EVIDENCE");
    assert.equal(strictCodes.get("0047/473"), "NON_SPECIFIC_TEST_NAME");
    assert.equal(strictCodes.get("0047/476"), "INVALID_VERIFIED_ENV");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("compareLedgerTransitions calculates exact 324 transitions for synthetic 490 -> 166 closure", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-diff-"));
  try {
    const prevRows = [];
    const nextRows = [];
    for (let i = 1; i <= 490; i += 1) {
      const id = `0040/${String(i).padStart(3, "0")}`;
      const prevStatus = i <= 300 ? "needs-evidence" : i <= 324 ? "partial" : "needs-evidence";
      const nextStatus = i <= 324 ? "verified" : prevStatus;
      prevRows.push({ id, status: prevStatus });
      nextRows.push({ id, status: nextStatus });
    }
    const prevPath = join(dir, "prev.json");
    const nextPath = join(dir, "next.json");
    writeFileSync(prevPath, JSON.stringify({ rows: prevRows }));
    writeFileSync(nextPath, JSON.stringify({ rows: nextRows }));
    const diff = compareLedgerTransitions(prevPath, nextPath);
    assert.equal(diff.openPrev, 490);
    assert.equal(diff.openNext, 166);
    assert.equal(diff.transitionCount, 324);
    assert.equal(diff.closedToVerified, 324);
    assert.equal(diff.transitionsByPair["needs-evidence->verified"], 300);
    assert.equal(diff.transitionsByPair["partial->verified"], 24);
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
      rows: [{ id: "0044/001", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.tsx passes", expected: "Computes exact output", actual: "Matched exact output", commit: "112b72d", evidencePath: evFile }],
    }));
    const accepted = verifyTaskLedger(acceptedPath, { expectedIds: ["0044/001"], checkGitCommit: sha => sha === "112b72d" });
    assert.equal(accepted.ok, true);
    assert.equal(accepted.structuralOk, true);
    assert.equal(accepted.productAccepted, true);

    const openPath = join(dir, "open.json");
    writeFileSync(openPath, JSON.stringify({
      summary: { counts: { verified: 1, "needs-evidence": 1 } },
      rows: [
        { id: "0044/001", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Computes exact output", actual: "Matched exact output", commit: "112b72d", evidencePath: evFile },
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
        { id: "0044/001", status: "verified", env: "local-vitest", codeLocation: join(dir, "missing.ts"), testName: "real.test", expected: "Expect A", actual: "Got A", commit: "112b72d", evidencePath: join(dir, "ledger.json") },
        { id: "0044/001", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "", expected: "Expect B", actual: "Got B", commit: "deadbeef", evidencePath: emptyEv },
        { id: "0044/003", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "real.test", expected: "Expect C", actual: "Got C", commit: "112b72d", evidencePath: codeFile },
        { id: "0044/004", status: "bogus", codeLocation: codeFile, testName: "real.test", expected: "Expect D", actual: "Got D", commit: "112b72d", evidencePath: evFile },
      ],
    }));
    const bad = verifyTaskLedger(badPath, { checkGitCommit: sha => sha === "112b72d" });
    assert.equal(bad.ok, false);
    const codes = new Set(bad.issues.map(i => i.code));
    assert.ok(codes.has("MISSING_CODE_LOCATION"));
    assert.ok(codes.has("SELF_LEDGER_EVIDENCE"));
    assert.ok(codes.has("DUPLICATE_ID"));
    assert.ok(codes.has("VERIFIED_MISSING_TEST_NAME"));
    assert.ok(codes.has("UNKNOWN_COMMIT_SHA"));
    assert.ok(codes.has("EMPTY_EVIDENCE_FILE"));
    assert.ok(codes.has("NON_EVIDENCE_PATH"));
    assert.ok(codes.has("INVALID_STATUS"));
    assert.ok(codes.has("SUMMARY_COUNT_MISMATCH"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyTaskLedger catches mass-templated actual strings after stripping leading task ID prefixes (D5)", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-d5-"));
  try {
    const codeFile = join(dir, "ok.ts");
    const evFile = join(dir, "proof.json");
    writeFileSync(codeFile, "export const x = 1;\n");
    writeFileSync(evFile, '{"ok":true}\n');

    const tplPath = join(dir, "tpl.json");
    writeFileSync(tplPath, JSON.stringify({
      summary: { counts: { verified: 3 } },
      rows: [
        { id: "0048/001", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Case 1", actual: "0048/001: identical boilerplate result", commit: "a9cc47f", evidencePath: evFile },
        { id: "0048/002", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Case 2", actual: "0048/002: identical boilerplate result", commit: "a9cc47f", evidencePath: evFile },
        { id: "0048/003", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Case 3", actual: "0048/003 - identical boilerplate result", commit: "a9cc47f", evidencePath: evFile },
      ],
    }));
    const res = verifyTaskLedger(tplPath, { checkGitCommit: () => true, maxTemplateRepeat: 1 });
    assert.equal(res.repeatedActualMax, 1);
    assert.equal(res.repeatedTemplateMax, 3);
    assert.equal(res.repeatedTemplateGroups, 1);
    assert.equal(res.structuralOk, false);
    assert.ok(res.issues.some(i => i.code === "REPEATED_ACTUAL_TEMPLATE"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyTaskLedger catches 4-digit task IDs and echoed expected boilerplate in actual (E5)", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-e5-"));
  try {
    const codeFile = join(dir, "ok.ts");
    const evFile = join(dir, "proof.json");
    writeFileSync(codeFile, "export const x = 1;\n");
    writeFileSync(evFile, '{"ok":true}\n');

    const echoPath = join(dir, "echo.json");
    writeFileSync(echoPath, JSON.stringify({
      summary: { counts: { verified: 3 } },
      rows: [
        { id: "0049/0001", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "First distinct expectation text", actual: "0049/0001: Doğrulandı — First distinct expectation text (genel not).", commit: "230933a", evidencePath: evFile },
        { id: "0049/0002", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Second distinct expectation text", actual: "0049/0002: Doğrulandı — Second distinct expectation text (genel not).", commit: "230933a", evidencePath: evFile },
        { id: "0049/0003", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Third distinct expectation text", actual: "0049/0003 - Doğrulandı — Third distinct expectation text (genel not).", commit: "230933a", evidencePath: evFile },
      ],
    }));
    const res = verifyTaskLedger(echoPath, { checkGitCommit: () => true, maxStrippedTemplateRepeat: 1 });
    assert.equal(res.repeatedTemplateMax, 1);
    assert.equal(res.repeatedStrippedTemplateMax, 3);
    assert.equal(res.repeatedStrippedTemplateGroups, 1);
    assert.equal(res.structuralOk, false);
    assert.ok(res.issues.some(i => i.code === "REPEATED_STRIPPED_TEMPLATE"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyTaskLedger rejects package/case/sequence boilerplate differing only by counters (P0-4)", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ledger-p04-"));
  try {
    const codeFile = join(dir, "ok.ts");
    const evFile = join(dir, "proof.json");
    writeFileSync(codeFile, "export const x = 1;\n");
    writeFileSync(evFile, '{"ok":true}\n');

    const seqPath = join(dir, "seq.json");
    writeFileSync(seqPath, JSON.stringify({
      summary: { counts: { verified: 3 } },
      rows: [
        { id: "0049/0001", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Case alpha behavior", actual: "0049/0001: Paket 1 (uygulama, vaka A, #1): Case alpha behavior — başarıyla geçti.", commit: "fbdd044", evidencePath: evFile },
        { id: "0049/0002", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Case beta behavior", actual: "0049/0002: Paket 1 (uygulama, vaka B, #2): Case beta behavior — başarıyla geçti.", commit: "fbdd044", evidencePath: evFile },
        { id: "0049/0003", status: "verified", env: "local-vitest", codeLocation: codeFile, testName: "ok.test.ts passes", expected: "Case gamma behavior", actual: "0049/0003: Paket 2 (sınır durumu, vaka C, #3): Case gamma behavior — başarıyla geçti.", commit: "fbdd044", evidencePath: evFile },
      ],
    }));
    const res = verifyTaskLedger(seqPath, { checkGitCommit: () => true, maxStrippedTemplateRepeat: 1 });
    assert.equal(res.repeatedStrippedTemplateMax, 3);
    assert.equal(res.repeatedStrippedTemplateGroups, 1);
    assert.equal(res.structuralOk, false);
    assert.ok(res.issues.some(i => i.code === "REPEATED_STRIPPED_TEMPLATE"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
