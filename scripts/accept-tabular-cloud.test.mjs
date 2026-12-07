import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  acceptanceMode,
  assertSyntheticMarkdown,
  checkAdmission,
  checkResult,
  configuration,
  createHumanReviewRecord,
  expectedAcceptanceCases,
  finalizeAcceptanceEvidence,
  fixture,
  parseAcceptanceArgs,
  prepareAcceptanceRun,
  resolveAcceptanceGitCommit,
  scheduledAcceptanceCases,
  syntheticQuotaPlan,
  verifySyntheticQuotaCapacity,
  usageRecord,
  validateHumanReviewDecision,
  verifyAcceptanceEvidence,
  verifyPreparedCatalog,
  verifyPriorSyntheticSmokeEvidence,
  verifySyntheticRelease,
  writePendingHumanReviewFile,
  writeVerifiedReportFile,
} from "./accept-tabular-cloud.mjs";
import { callerIdentity, project, selectedFunctions } from "./closed-backend.mjs";
import { inspectCandidateOperations, inspectEvidence } from "./check-beta-evidence.mjs";
import { draftAllBetaReviews, draftBetaReview, recordBetaReview } from "./record-beta-review.mjs";
import { draftLaunchDecision, inspectLaunchReadiness } from "./beta-launch-readiness.mjs";
import { writePrivateJson } from "./acceptance-resources.mjs";
import { summarizeUsageAcceptance } from "./summarize-usage-acceptance.mjs";

const requireFunctions = createRequire(new URL("../functions/package.json", import.meta.url));

test("runs EN XLSX first, then ZH/AR/DE/TR/ES without changing canonical case identities or smoke format", () => {
  const expected = expectedAcceptanceCases("full");
  const scheduled = scheduledAcceptanceCases("full");
  assert.deepEqual(scheduled.map(spec => spec.caseId), [
    "full:2:en:synthetic-service-xlsx-v1",
    "full:5:zh:synthetic-service-csv-v1",
    "full:6:ar:synthetic-service-xlsx-v1",
    "full:3:de:synthetic-service-csv-v1",
    "full:1:tr:synthetic-service-csv-v1",
    "full:4:es:synthetic-service-xlsx-v1",
  ]);
  assert.deepEqual(new Set(scheduled), new Set(expected));
  assert.equal(scheduled.length, expected.length);
  assert.deepEqual(scheduledAcceptanceCases("smoke"), expectedAcceptanceCases("smoke"));
});

test("diagnoses stopped EN/ZH/DE/ES cases across old and new orderings, validates bounded validationField, blocks cross-SHA mixing, and emits clean JSON via --output", async t => {
  const directory = mkdtempSync(join(tmpdir(), "incagen-stopped-evidence-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const gitCommit = "a".repeat(40);
  const [en, zh, ar, de, tr, es] = scheduledAcceptanceCases("full");
  const binding = (spec, runId) => ({ ...spec, runId, gitCommit, sourceSha256: "f".repeat(64) });

  // Önceki sırayla (EN -> TR -> DE) yazılmış kısmi kanıt geriye dönük doğru okunur.
  const completedEn = binding(en, "completed-en");
  const completedTr = binding(tr, "completed-tr");
  const failedDe = binding(de, "stopped-de");
  const results = [
    { ...completedEn, status: "completed" },
    { ...completedTr, status: "completed" },
    { ...failedDe, status: "failed", error: "validation", validationReason: "unsupported-performance", validationField: "summary" },
  ];
  const reports = [
    { ...completedEn, status: "completed" },
    { ...completedTr, status: "completed" },
    { ...failedDe, status: "failed", failure: "validation", validationReason: "unsupported-performance", validationField: "summary" },
  ];
  const { acceptance } = finalizeAcceptanceEvidence({
    outputDirectory: directory, mode: "full", gitCommit, failure: new Error("synthetic failure"), results, reports,
    cleanupStatus: "verified", synthetic: true,
  });
  const report = inspectEvidence(directory, gitCommit);
  assert.equal(report.mechanicalVerified, false);
  assert.equal(report.evidenceReady, false);
  assert.deepEqual(report.stopped, {
    gitCommit, mode: "full", reportedCleanup: "verified", expected: 6, recordedStarted: 3, recordedCompleted: 2, recordedFailed: 1, unrecorded: 3,
    cases: [
      { ...en, status: "completed" },
      { ...tr, status: "completed" },
      { ...de, status: "failed", failure: "validation", validationReason: "unsupported-performance", validationField: "summary" },
    ],
  });
  assert.equal(inspectEvidence(directory, "b".repeat(40)).stopped, undefined);

  // İlk vaka reddinde (EN XLSX) diğer beş vaka atlanır, --output salt JSON yazar ve açılış kapısı kapalı kalır.
  const firstFailDir = mkdtempSync(join(tmpdir(), "incagen-first-fail-"));
  t.after(() => rmSync(firstFailDir, { recursive: true, force: true }));
  const failedEnFirst = binding(en, "stopped-en-1");
  finalizeAcceptanceEvidence({
    outputDirectory: firstFailDir, mode: "full", gitCommit, failure: new Error("first-case failure"),
    results: [{ ...failedEnFirst, status: "failed", error: "validation", validationReason: "unsupported-performance", validationField: "limitations" }],
    reports: [{ ...failedEnFirst, status: "failed", failure: "validation", validationReason: "unsupported-performance", validationField: "limitations" }],
    cleanupStatus: "verified", synthetic: true,
  });
  const outJsonPath = join(firstFailDir, "clean-stopped.json");
  const cli = spawnSync(process.execPath, [
    "scripts/check-beta-evidence.mjs", "--input", firstFailDir, "--expected-commit", gitCommit, "--output", outJsonPath,
  ], { encoding: "utf8" });
  assert.equal(cli.status, 1);
  const parsedStdout = JSON.parse(cli.stdout);
  const parsedFile = JSON.parse(readFileSync(outJsonPath, "utf8"));
  assert.deepEqual(parsedFile, parsedStdout);
  assert.deepEqual(parsedFile.stopped, {
    gitCommit, mode: "full", reportedCleanup: "verified", expected: 6, recordedStarted: 1, recordedCompleted: 0, recordedFailed: 1, unrecorded: 5,
    cases: [{ ...en, status: "failed", failure: "validation", validationReason: "unsupported-performance", validationField: "limitations" }],
  });

  // Son vaka reddinde (6. vaka ES XLSX) 5 tamamlanmış + 1 başarısız + 0 başlamayan sayılır; önceki ZH->AR->DE->EN sırası da geriye dönük çalışır.
  const lastFailDir = mkdtempSync(join(tmpdir(), "incagen-last-fail-"));
  t.after(() => rmSync(lastFailDir, { recursive: true, force: true }));
  const completedFive = [zh, ar, de, en, tr].map((spec, idx) => ({ ...binding(spec, `done-${idx}`), status: "completed" }));
  const failedEsLast = { ...binding(es, "stopped-es-6"), status: "failed", failure: "validation", validationReason: "translated-worksheet", validationField: "findings" };
  finalizeAcceptanceEvidence({
    outputDirectory: lastFailDir, mode: "full", gitCommit, failure: new Error("last-case failure"),
    results: [...completedFive, { ...binding(es, "stopped-es-6"), status: "failed", error: "validation", validationReason: "translated-worksheet", validationField: "findings" }],
    reports: [...completedFive, failedEsLast],
    cleanupStatus: "verified", synthetic: true,
  });
  assert.deepEqual(inspectEvidence(lastFailDir, gitCommit).stopped, {
    gitCommit, mode: "full", reportedCleanup: "verified", expected: 6, recordedStarted: 6, recordedCompleted: 5, recordedFailed: 1, unrecorded: 0,
    cases: [
      { ...zh, status: "completed" },
      { ...ar, status: "completed" },
      { ...de, status: "completed" },
      { ...en, status: "completed" },
      { ...tr, status: "completed" },
      { ...es, status: "failed", failure: "validation", validationReason: "translated-worksheet", validationField: "findings" },
    ],
  });

  // Başka SHA'dan vaka birleştirme reddedilir.
  const mixedShaDir = mkdtempSync(join(tmpdir(), "incagen-mixed-sha-"));
  t.after(() => rmSync(mixedShaDir, { recursive: true, force: true }));
  const mixedRun = { ...binding(zh, "mixed-zh"), gitCommit: "c".repeat(40), status: "completed" };
  finalizeAcceptanceEvidence({
    outputDirectory: mixedShaDir, mode: "full", gitCommit, failure: new Error("mixed-sha"),
    results: [mixedRun, { ...failedEnFirst, status: "failed", error: "validation" }],
    reports: [mixedRun, { ...failedEnFirst, status: "failed", failure: "validation" }],
    cleanupStatus: "verified", synthetic: true,
  });
  assert.equal(inspectEvidence(mixedShaDir, gitCommit).stopped, undefined);

  const launch = await inspectLaunchReadiness(firstFailDir, parsedFile, {
    verifyRelease: async () => ({ status: "ready", mismatches: [] }),
    readOperations: async () => ({ checks: { monitoringPolicies: { status: "missing" }, firestoreTtl: { status: "missing" }, storageRetention: { status: "missing" } } }),
  });
  assert.equal(launch.status, "blocked");

  const path = join(directory, "acceptance.json");
  for (const altered of [
    { ...acceptance, completedReportCount: 3 },
    { ...acceptance, reports: [reports[0], reports[0], reports[2]] },
    { ...acceptance, reports: [reports[0], reports[1], { ...reports[2], sourceSha256: "a".repeat(64) }] },
  ]) {
    writePrivateJson(path, altered);
    assert.equal(inspectEvidence(directory, gitCommit).stopped, undefined);
  }
  writePrivateJson(path, { ...acceptance, reports: [reports[0], reports[1], { ...reports[2], validationReason: "arbitrary provider output", validationField: "raw prose leak" }] });
  assert.deepEqual(inspectEvidence(directory, gitCommit).stopped.cases[2], { ...de, status: "failed", failure: "validation" });
});

test("keeps the production synthetic grant and CLI fixture aligned for both formats", async () => {
  const { trialFixtures, assertSyntheticSource } = requireFunctions("./lib/analysis/tabular-acceptance");
  for (const format of ["csv", "xlsx"]) {
    const expected = await fixture(format);
    const server = trialFixtures[format];
    const sha256 = createHash("sha256").update(expected.bytes).digest("hex");
    const source = { id: "file-0", name: expected.name, sha256, size: expected.bytes.length };
    const grant = { format, sha256 };
    const record = { title: "Synthetic service analysis", objective: expected.objective, report: { sources: [source] } };
    assert.deepEqual(server.selection, expected.selection);
    assert.equal(server.aggregate, expected.total);
    assert.deepEqual(server.cells, expected.previews.find(table => table.sheet === expected.selection.sheet).values);
    assert.doesNotThrow(() => assertSyntheticSource(grant, source, record));
    assert.throws(() => assertSyntheticSource(grant, source, { ...record, objective: "Different objective" }));
  }
});

// Kazanılan test kanıtı için kaynak baytlarını koruyan kısa bir rapor hazırlar.
async function example(format) {
  const expected = await fixture(format);
  const sheet = expected.selection.sheet;
  const analysisId = "synthetic-analysis";
  const source = {
    sourceId: "file-0",
    sha256: createHash("sha256").update(expected.bytes).digest("hex"),
    chunks: [{ id: "c1", locator: { sheet, rowStart: 2, rowEnd: expected.rows + 1 } }],
  };
  const evidence = (rowStart, rowEnd) => [{
    sourceId: source.sourceId, sha256: source.sha256, chunkId: "c1", locator: { sheet, rowStart, rowEnd },
  }];
  const points = expected.points.map(([label, value], index) => ({ metricId: `group-${index + 1}`, label, value }));
  const metric = (id, value, unit, rows, label = id) => ({ id, value, unit, label, evidence: evidence(rows[0], rows.at(-1)) });
  const allRows = [2, expected.rows + 1];
  const unit = expected.selection.unit;
  const metrics = [metric("rows", expected.rows, "count", allRows), metric("aggregate", expected.total, unit, allRows),
    ...points.map(point => metric(point.metricId, point.value, unit, expected.groupRows[point.label], point.label))];
  const statement = { text: "Seçili kayıtları tutarlarıyla karşılaştırın.", metricIds: ["aggregate"], evidence: evidence(...allRows) };
  return {
    expected,
    record: { ai: { model: "gemini-3.8-flash", status: "completed", attempts: 1, selection: expected.selection,
      durationMs: 30, pythonMs: 4, modelMs: 20, usage: { promptTokens: 20, outputTokens: 10, totalTokens: 30 } } },
    artifact: {
      version: 1, locale: "tr", sources: [source],
      scope: { selection: expected.selection, sheet, measure: expected.measure, group: expected.group,
        rows: expected.rows, emptyRows: 0, groups: points.length },
      result: { analysisId, summary: [statement], findings: [{ statements: [statement] }],
        limitations: ["Kapsam", "Boş satır", "Çıkarım", "Ek veri"],
        metrics, datasets: [{ id: "groups", unit, points }], charts: [{ type: "horizontal-bar", datasetId: "groups" }] },
    },
  };
}

test("validates CLI mode before initializing any live resources", () => {
  assert.equal(acceptanceMode([]), "full");
  assert.equal(acceptanceMode(["--smoke"]), "smoke");
  assert.equal(acceptanceMode(["--verify-closed"]), "closed");
  for (const args of [["--smok"], ["--smoke", "--verify-closed"], ["--smoke", "--smoke"]]) {
    assert.throws(() => acceptanceMode(args));
  }
  const cli = spawnSync(process.execPath, ["scripts/accept-tabular-cloud.mjs", "--smok"], {
    env: { ...process.env, INCAGEN_LIVE_MODEL_ACCEPTANCE: "" },
    encoding: "utf8",
  });
  assert.equal(cli.status, 1);
  assert.equal(cli.stdout, "");
  assert.equal(JSON.parse(cli.stderr).status, "failed");
});

test("checks CSV and XLSX physical evidence, token totals and selected worksheet", async () => {
  for (const format of ["csv", "xlsx"]) {
    const { expected, record, artifact } = await example(format);
    assert.doesNotThrow(() => checkResult(artifact, record, expected, artifact.result.analysisId, "tr"));
    const badEvidence = structuredClone(artifact);
    badEvidence.result.metrics[2].evidence[0].locator.rowStart = 1;
    assert.throws(() => checkResult(badEvidence, record, expected, artifact.result.analysisId, "tr"), /source rows/);
    const wrongGroup = structuredClone(artifact);
    wrongGroup.result.metrics[2].evidence = wrongGroup.result.metrics[3].evidence;
    assert.throws(() => checkResult(wrongGroup, record, expected, artifact.result.analysisId, "tr"));
    const wrongSheet = structuredClone(artifact);
    wrongSheet.sources[0].chunks[0].locator.sheet = "Out of scope";
    assert.throws(() => checkResult(wrongSheet, record, expected, artifact.result.analysisId, "tr"));
    const invalidUsage = structuredClone(record);
    invalidUsage.ai.usage.totalTokens++;
    assert.throws(() => checkResult(artifact, invalidUsage, expected, artifact.result.analysisId, "tr"), /Inconsistent usage/);
  }
});

test("requires correct tables, values and physical lines in both catalog formats", async () => {
  for (const format of ["csv", "xlsx"]) {
    const input = await fixture(format);
    const catalog = { tables: input.previews.map(({ sheet, columns, values }) => ({
      sourceId: "file-0", fileName: input.name, sheet, columns, rows: values.length, nonEmptyRows: values.length,
      sampleRowNumbering: "file-line", sampleRows: values.map((cells, index) => ({ row: index + 2, values: cells })),
    })) };
    assert.doesNotThrow(() => verifyPreparedCatalog(catalog, input));
    const first = catalog.tables[0];
    for (const altered of [
      { sourceId: "foreign-file" }, { sheet: "Unexpected sheet" }, { columns: ["Value", "Group"] },
      { sampleRowNumbering: "record" }, { sampleRows: [{ row: 1, values: first.sampleRows[0].values }] },
      { unavailableReason: "unreadable-table" },
    ]) assert.throws(() => verifyPreparedCatalog({ tables: [{ ...first, ...altered }, ...catalog.tables.slice(1)] }, input));
  }
  await assert.rejects(() => fixture("tsv"), /Unknown synthetic table format/);
});

test("verifies the closed two-format evidence only with physical rows, browser and no paid jobs", t => {
  const outputDirectory = mkdtempSync(join(tmpdir(), "incagen-closed-formats-"));
  t.after(() => rmSync(outputDirectory, { recursive: true, force: true }));
  const checks = ["csv", "xlsx"].map(format => ({
    format, sourceSha256: "b".repeat(64), sourceRowsVerified: true, browserVerified: true,
    access: "closed", paidJobReserved: false, modelCalls: 0,
  }));
  const finalized = finalizeAcceptanceEvidence({ outputDirectory, mode: "closed", gitCommit: "a".repeat(40),
    results: [], reports: [], closedChecks: checks, cleanupStatus: "verified" });
  assert.equal(finalized.verification.verified, true);
  assert.deepEqual(finalized.verification.closedChecks.map(check => check.format), ["csv", "xlsx"]);
  for (const altered of [
    { format: "csv" }, { sourceRowsVerified: false }, { browserVerified: false }, { access: "available" },
    { paidJobReserved: true }, { modelCalls: 1 }, { sourceSha256: "unverified" },
  ]) {
    writePrivateJson(join(outputDirectory, "acceptance.json"), {
      ...finalized.acceptance, closedChecks: [checks[0], { ...checks[1], ...altered }],
    });
    assert.equal(verifyAcceptanceEvidence(outputDirectory).verified, false);
  }
});

test("acceptance records feed the usage report without document or account fields", async () => {
  const { record } = await example("csv");
  const common = { locale: "tr", format: "csv" };
  const success = usageRecord({ ...common, runId: "completed", job: record.ai, passed: true });
  const failure = usageRecord({ ...common, runId: "failed", job: { ...record.ai, inputBytes: 250, privateRaw: "discard" }, failure: "provider-busy" });
  const report = summarizeUsageAcceptance([success, failure]);
  assert.equal(report.completedCount, 1);
  assert.equal(report.failedCount, 1);
  assert.equal(report.averages.totalDurationMs, 30);
  assert.equal(report.runs[1].error, "provider-busy");
  assert.equal(report.runs[1].format, "csv");
  assert.equal(report.runs[1].locale, "tr");
  assert.equal(report.runs[1].model, record.ai.model);
  assert.equal(failure.inputBytes, 250);
  assert.equal(report.runs[1].inputBytes, 250);
  assert.deepEqual(failure.usage, record.ai.usage);
  assert.equal(Object.hasOwn(failure, "privateRaw"), false);
  assert.deepEqual(Object.keys(success).sort(), ["durationMs", "format", "locale", "model", "modelMs", "pythonMs", "runId", "status", "usage"]);
});

test("verifies linked full, smoke, and closed evidence, rejects zero-report/duplicate/unmatched runs, and connects verification into normal acceptance finalization", async () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-accept-evidence-"));
  const gitCommit = "a".repeat(40);
  try {
    const fsModule = await import("node:fs");
    const csvEx = await example("csv");
    const xlsxEx = await example("xlsx");
    const csvSha = createHash("sha256").update(csvEx.expected.bytes).digest("hex");
    const xlsxSha = createHash("sha256").update(xlsxEx.expected.bytes).digest("hex");

    // 1. Geçerli smoke kabul akışı (bekleyen insan inceleme kaydıyla birlikte)
    const smokeDir = join(dir, "smoke-valid");
    fsModule.mkdirSync(smokeDir, { recursive: true });
    const smokeReport = writeVerifiedReportFile(smokeDir, "tr-csv-result.json", csvEx.artifact.result);
    const smokeReview = writePendingHumanReviewFile(smokeDir, "human-review-tr-csv.json", {
      reportId: csvEx.artifact.result.analysisId, reportSha256: smokeReport.reportSha256, sourceSha256: csvSha, locale: "tr", gitCommit,
    });
    assert.equal(smokeReview.record.decision, "pending");
    const smokeRun = usageRecord({
      runId: "run-tr-1", gitCommit, caseId: "smoke:1:tr:synthetic-service-csv-v1", locale: "tr", format: "csv",
      sourceSha256: csvSha, reportFile: smokeReport.reportFile, reportSha256: smokeReport.reportSha256, job: csvEx.record.ai, passed: true,
    });
    const smokeFinal = finalizeAcceptanceEvidence({
      outputDirectory: smokeDir,
      mode: "smoke",
      gitCommit,
      failure: undefined,
      results: [smokeRun],
      reports: [{
        runId: "run-tr-1", gitCommit, caseId: "smoke:1:tr:synthetic-service-csv-v1", format: "csv", locale: "tr",
        sourceSha256: csvSha, reportId: csvEx.artifact.result.analysisId, reportFile: smokeReport.reportFile,
        reportSha256: smokeReport.reportSha256, humanReviewFile: smokeReview.humanReviewFile, status: "completed",
      }],
      cleanupStatus: "verified",
    });
    assert.equal(smokeFinal.failure, undefined);
    assert.equal(smokeFinal.verification.verified, true);
    assert.equal(smokeFinal.acceptance.caseCount, 1);

    // 2. Geçerli tam (full) kabul: 6 beklenen benzersiz vaka
    const fullDir = join(dir, "full-valid");
    fsModule.mkdirSync(fullDir, { recursive: true });
    const fullRuns = [];
    const fullReports = [];
    for (const spec of expectedAcceptanceCases("full")) {
      const sample = spec.format === "csv" ? csvEx : xlsxEx;
      const sourceSha = spec.format === "csv" ? csvSha : xlsxSha;
      const result = { ...sample.artifact.result, analysisId: `synthetic-${spec.locale}` };
      const rep = writeVerifiedReportFile(fullDir, `${spec.locale}-${spec.format}-result.json`, result);
      const rev = writePendingHumanReviewFile(fullDir, `human-review-${spec.locale}-${spec.format}.json`, {
        reportId: result.analysisId, reportSha256: rep.reportSha256, sourceSha256: sourceSha, locale: spec.locale, gitCommit,
      });
      const runId = `run-${spec.locale}-${spec.format}`;
      fullRuns.push(usageRecord({
        runId, gitCommit, caseId: spec.caseId, locale: spec.locale, format: spec.format, sourceSha256: sourceSha,
        reportFile: rep.reportFile, reportSha256: rep.reportSha256, job: sample.record.ai, passed: true,
      }));
      fullReports.push({
        runId, gitCommit, caseId: spec.caseId, format: spec.format, locale: spec.locale, sourceSha256: sourceSha,
        reportId: result.analysisId, reportFile: rep.reportFile, reportSha256: rep.reportSha256,
        humanReviewFile: rev.humanReviewFile, status: "completed",
      });
    }
    const fullFinal = finalizeAcceptanceEvidence({
      outputDirectory: fullDir, mode: "full", gitCommit, failure: undefined, results: fullRuns, reports: fullReports, cleanupStatus: "verified",
    });
    assert.equal(fullFinal.failure, undefined);
    assert.equal(fullFinal.verification.verified, true);
    assert.equal(fullFinal.verification.verifiedReports.length, 6);

    // 3. Geçerli kapalı (closed) mod: sıfır model sonucu / sıfır run kaydı / doğrulanmış temizlik
    const closedDir = join(dir, "closed-valid");
    fsModule.mkdirSync(closedDir, { recursive: true });
    const closedFinal = finalizeAcceptanceEvidence({
      outputDirectory: closedDir, mode: "closed", gitCommit, failure: undefined, results: [], reports: [], cleanupStatus: "verified",
    });
    assert.equal(closedFinal.failure, undefined);
    assert.equal(closedFinal.verification.verified, true);
    assert.equal(closedFinal.acceptance.caseCount, 0);

    // 4. Sıfır rapor (full/smoke modunda reports=[] ve caseCount=0) reddedilmeli
    const zeroDir = join(dir, "zero-reports");
    fsModule.mkdirSync(zeroDir, { recursive: true });
    const zeroFinal = finalizeAcceptanceEvidence({
      outputDirectory: zeroDir, mode: "full", gitCommit, failure: undefined, results: [], reports: [], cleanupStatus: "verified",
    });
    assert.ok(zeroFinal.failure instanceof Error);
    assert.equal(zeroFinal.acceptance.status, "failed");
    assert.equal(verifyAcceptanceEvidence(zeroDir).verified, false);

    // 5. Yinelenen vaka (duplicate caseId / runId / locale+format) reddedilmeli
    const dupDir = join(dir, "duplicate-case");
    fsModule.cpSync(fullDir, dupDir, { recursive: true });
    const dupAcc = JSON.parse(readFileSync(join(dupDir, "acceptance.json"), "utf8"));
    dupAcc.reports[5] = { ...dupAcc.reports[0] };
    writePrivateJson(join(dupDir, "acceptance.json"), dupAcc);
    assert.equal(verifyAcceptanceEvidence(dupDir).verified, false);

    // 6. Raporla uyuşmayan / fazla runs.json kaydı reddedilmeli
    const mismatchRunsDir = join(dir, "mismatched-runs");
    fsModule.cpSync(smokeDir, mismatchRunsDir, { recursive: true });
    const extraRuns = JSON.parse(readFileSync(join(mismatchRunsDir, "runs.json"), "utf8"));
    extraRuns.push({ ...extraRuns[0], runId: "unmatched-extra-run" });
    writePrivateJson(join(mismatchRunsDir, "runs.json"), extraRuns);
    assert.equal(verifyAcceptanceEvidence(mismatchRunsDir).verified, false);

    // 7. Değişmiş rapor dosyası (SHA-256 uyuşmazlığı) & eksik bekleyen insan inceleme dosyası reddedilmeli
    const tamperedDir = join(dir, "tampered");
    fsModule.cpSync(smokeDir, tamperedDir, { recursive: true });
    writeFileSync(join(tamperedDir, "tr-csv-result.json"), '{"analysisId":"tampered"}\n');
    const tampered = verifyAcceptanceEvidence(tamperedDir);
    assert.equal(tampered.verified, false);
    assert.match(tampered.errors.join(" "), /SHA-256/);

    const missingReviewDir = join(dir, "missing-review");
    fsModule.cpSync(smokeDir, missingReviewDir, { recursive: true });
    rmSync(join(missingReviewDir, "human-review-tr-csv.json"));
    assert.equal(verifyAcceptanceEvidence(missingReviewDir).verified, false);

    // 8. Eksik rapor dosyası, eksik full vakası ve doğrulanmamış temizlik reddedilmeli
    const missingDir = join(dir, "missing");
    fsModule.cpSync(smokeDir, missingDir, { recursive: true });
    rmSync(join(missingDir, "tr-csv-result.json"));
    assert.equal(verifyAcceptanceEvidence(missingDir).verified, false);

    const partialDir = join(dir, "partial");
    fsModule.cpSync(smokeDir, partialDir, { recursive: true });
    const partialManifest = JSON.parse(readFileSync(join(partialDir, "acceptance.json"), "utf8"));
    partialManifest.mode = "full";
    partialManifest.caseCount = 6;
    writePrivateJson(join(partialDir, "acceptance.json"), partialManifest);
    assert.equal(verifyAcceptanceEvidence(partialDir).verified, false);

    const unverifiedDir = join(dir, "unverified-cleanup");
    fsModule.cpSync(smokeDir, unverifiedDir, { recursive: true });
    const unverifiedManifest = JSON.parse(readFileSync(join(unverifiedDir, "acceptance.json"), "utf8"));
    unverifiedManifest.cleanup = "unverified";
    writePrivateJson(join(unverifiedDir, "acceptance.json"), unverifiedManifest);
    assert.equal(verifyAcceptanceEvidence(unverifiedDir).verified, false);

    // 9. Eski kayıt okunabilmeli ancak eksik alanları varsayıp verified: true dönmemeli
    const legacyDir = join(dir, "legacy");
    fsModule.mkdirSync(legacyDir, { recursive: true });
    writePrivateJson(join(legacyDir, "runs.json"), [{ runId: "legacy-1", locale: "tr", format: "csv", status: "completed" }]);
    writePrivateJson(join(legacyDir, "acceptance.json"), { phase: "mechanical-acceptance", status: "passed", mode: "smoke", caseCount: 1, completedReportCount: 1, cleanup: "verified" });
    const legacy = verifyAcceptanceEvidence(legacyDir);
    assert.equal(legacy.legacy, true);
    assert.equal(legacy.verified, false);
    assert.equal(legacy.status, "legacy-unverified");
    assert.equal(legacy.readOnlySummary.completedReportCount, 1);

    // 10. Rapor veya günlükte gizli veri / token sızıntısı reddedilmeli
    const secretDir = join(dir, "secret-leak");
    fsModule.cpSync(smokeDir, secretDir, { recursive: true });
    const secretToken = ["ya29.", "AbCdEfGhIjKlMnOpQrStUvWxYz"].join("");
    writePrivateJson(join(secretDir, "tr-csv-result.json"), { analysisId: "syn-1", leak: `Bearer ${secretToken}` });
    const leaked = verifyAcceptanceEvidence(secretDir);
    assert.equal(leaked.verified, false);
    assert.match(leaked.errors.join(" "), /gizli veri/);

    // Kapalı koşu dahil her v2 kanıtında runs.json bulunmalı.
    rmSync(join(closedDir, "runs.json"));
    assert.match(verifyAcceptanceEvidence(closedDir).errors.join(" "), /runs.json eksik/);

    // Geçersiz JSON ve desteklenmeyen sürüm kontrollü hataya dönüşür.
    const manifestPath = join(smokeDir, "acceptance.json");
    writeFileSync(manifestPath, "{");
    assert.match(verifyAcceptanceEvidence(smokeDir).errors.join(" "), /geçerli JSON değil/);
    writePrivateJson(manifestPath, { ...smokeFinal.acceptance, schemaVersion: 3 });
    assert.match(verifyAcceptanceEvidence(smokeDir).errors.join(" "), /sürümü/);
    writePrivateJson(manifestPath, { ...smokeFinal.acceptance, humanReviewRequired: false });
    assert.match(verifyAcceptanceEvidence(smokeDir).errors.join(" "), /incelemesi gerekliliği/);
    writePrivateJson(manifestPath, smokeFinal.acceptance);

    // Manifest ve insan kararı aynı anda değişse de rapor kimliği bu iddiayı doğrulamalı.
    const wrongId = "another-synthetic-analysis";
    writePrivateJson(manifestPath, { ...smokeFinal.acceptance, reports: [{ ...smokeFinal.acceptance.reports[0], reportId: wrongId }] });
    writePrivateJson(join(smokeDir, smokeReview.humanReviewFile), { ...smokeReview.record, reportId: wrongId });
    assert.match(verifyAcceptanceEvidence(smokeDir).errors.join(" "), /Rapor kimliği/);
    writePrivateJson(manifestPath, smokeFinal.acceptance);
    writePrivateJson(join(smokeDir, smokeReview.humanReviewFile), smokeReview.record);

    writePrivateJson(join(smokeDir, "runs.json"), [{ ...smokeRun, model: "unknown-model" }]);
    assert.match(verifyAcceptanceEvidence(smokeDir).errors.join(" "), /model/);
    writePrivateJson(join(smokeDir, "runs.json"), [smokeRun]);
    const reviewPath = join(smokeDir, smokeReview.humanReviewFile);
    rmSync(reviewPath);
    fsModule.symlinkSync(join(fullDir, fullReports[0].humanReviewFile), reviewPath);
    assert.match(verifyAcceptanceEvidence(smokeDir).errors.join(" "), /normal dosya değil/);

    const duplicateFileReports = structuredClone(fullReports);
    duplicateFileReports[1].humanReviewFile = duplicateFileReports[0].humanReviewFile;
    writePrivateJson(join(fullDir, "acceptance.json"), { ...fullFinal.acceptance, reports: duplicateFileReports });
    assert.match(verifyAcceptanceEvidence(fullDir).errors.join(" "), /tekrar kullanılmış/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("keeps human review pending separately from mechanical checks and binds approvals to report/source hashes, commit, locale, and valid ISO date", () => {
  const binding = {
    reportId: "analysis-live-tr-1",
    reportSha256: "b".repeat(64),
    sourceSha256: "c".repeat(64),
    locale: "tr",
    gitCommit: "a".repeat(40),
  };
  const pendingReview = createHumanReviewRecord(binding);
  const pendingCheck = validateHumanReviewDecision(pendingReview, binding);
  assert.equal(pendingCheck.valid, true);
  assert.equal(pendingCheck.status, "pending");
  assert.equal(pendingCheck.approved, false);

  // Altı ölçüt pass olmadan approved geçersiz sayılmalı
  const prematureApproval = { ...pendingReview, decision: "approved", reviewedAt: "2026-11-19T12:00:00Z" };
  assert.equal(validateHumanReviewDecision(prematureApproval, binding).valid, false);

  const validCriteria = Object.fromEntries(Object.keys(pendingReview.criteria).map(k => [k, "pass"]));
  const fullApproval = {
    ...pendingReview,
    decision: "approved",
    reviewedAt: "2026-11-19T12:00:00+03:00",
    criteria: validCriteria,
  };
  assert.equal(validateHumanReviewDecision(fullApproval, binding).approved, true);

  // Hash, commit, dil ve geçersiz/boş inceleme tarihi reddedilmeli
  assert.equal(validateHumanReviewDecision(fullApproval, { ...binding, reportSha256: "d".repeat(64) }).valid, false);
  assert.equal(validateHumanReviewDecision(fullApproval, { ...binding, sourceSha256: "e".repeat(64) }).valid, false);
  assert.equal(validateHumanReviewDecision(fullApproval, { ...binding, gitCommit: "f".repeat(40) }).valid, false);
  assert.equal(validateHumanReviewDecision(fullApproval, { ...binding, locale: "en" }).valid, false);
  for (const badDate of ["", "   ", "not-a-date", "2026-11-19", "2026-02-30T12:00:00Z"]) {
    assert.equal(validateHumanReviewDecision({ ...fullApproval, reviewedAt: badDate }, binding).valid, false);
  }
});

test("requires complete, dated criteria for a final human decision and a reason for rejection", () => {
  const binding = { reportId: "synthetic-review", reportSha256: "1".repeat(64), sourceSha256: "2".repeat(64),
    gitCommit: "3".repeat(40), locale: "en" };
  const pending = createHumanReviewRecord(binding);
  assert.equal(validateHumanReviewDecision({ ...pending, schemaVersion: 2 }, binding).valid, false);
  const reviewedAt = "2026-11-25T08:00:00Z";
  assert.equal(validateHumanReviewDecision({ ...pending, reviewedAt }, binding).valid, false);
  const passed = Object.fromEntries(Object.keys(pending.criteria).map(key => [key, "pass"]));
  const rejected = { ...pending, decision: "rejected", reviewedAt,
    criteria: { ...passed, sourceRowSupport: "fail" }, reviewerNote: "The cited row omits the selected group." };
  assert.equal(validateHumanReviewDecision(rejected, binding).status, "rejected");
  for (const invalid of [
    { ...rejected, reviewerNote: "" },
    { ...rejected, reviewerNote: "x".repeat(2001) },
    { ...rejected, reviewedAt: null },
    { ...rejected, criteria: { ...rejected.criteria, languageQuality: "pending" } },
    { ...rejected, criteria: passed },
    { ...rejected, decision: "approved" },
  ]) assert.equal(validateHumanReviewDecision(invalid, binding).valid, false);
});

// Canlı hizmete bağlanmadan gerçek manifest yazıcısıyla çevrimdışı denetim girdisi oluşturur.
async function reviewEvidence(t, mode) {
  const directory = mkdtempSync(join(tmpdir(), "incagen-beta-review-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const gitCommit = "d".repeat(40);
  const reports = [];
  const results = [];
  for (const spec of expectedAcceptanceCases(mode)) {
    const { expected, artifact, record } = await example(spec.format);
    const reportId = `synthetic-${spec.locale}`;
    const result = { ...artifact.result, analysisId: reportId };
    const report = writeVerifiedReportFile(directory, `${spec.locale}-result.json`, result);
    const binding = { reportId, reportSha256: report.reportSha256, gitCommit, locale: spec.locale,
      sourceSha256: createHash("sha256").update(expected.bytes).digest("hex") };
    const review = writePendingHumanReviewFile(directory, `${spec.locale}-review.json`, binding);
    const entry = { ...spec, ...binding, ...report, humanReviewFile: review.humanReviewFile,
      runId: `run-${spec.locale}`, status: "completed" };
    reports.push(entry);
    results.push(usageRecord({ ...entry, job: record.ai, passed: true }));
  }
  const finalized = finalizeAcceptanceEvidence({ outputDirectory: directory, gitCommit, mode, results, reports, cleanupStatus: "verified" });
  assert.equal(finalized.verification.verified, true);
  return { directory, gitCommit, reports, results };
}

test("creates an exclusive private draft for the verified pending case and never fills a human decision", async t => {
  const { directory, gitCommit, reports } = await reviewEvidence(t, "smoke");
  const [entry] = reports;
  const args = { input: directory, expectedCommit: gitCommit, caseId: entry.caseId };
  assert.throws(() => draftBetaReview({ ...args, expectedCommit: "a".repeat(40) }), /revizyon/);
  assert.throws(() => draftBetaReview({ ...args, caseId: "another-case" }), /Vaka/);
  const result = draftBetaReview(args);
  const path = join(directory, result.decisionFile);
  assert.equal(result.reportFile, entry.reportFile);
  assert.equal(result.measurementStatus, "measured");
  assert.equal(result.measurement.totalTokens, 30);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const draft = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(draft.decision, "pending");
  assert.equal(draft.reviewedAt, null);
  assert.equal(draft.reportSha256, entry.reportSha256);
  assert.deepEqual(Object.values(draft.criteria), Array(6).fill("pending"));
  assert.throws(() => draftBetaReview(args), /zaten bir inceleme taslağı/);
  assert.throws(() => recordBetaReview({ ...args, decisionPath: path }), /insanın tamamladığı/);
  assert.equal(verifyAcceptanceEvidence(directory, { expectedCommit: gitCommit }).reviews[0].status, "pending");
  writeFileSync(join(directory, entry.reportFile), "{}");
  assert.throws(() => draftBetaReview(args), /revizyon/);
});

test("draft measurement omits zero time rather than presenting it as acceptance evidence", async t => {
  const { directory, gitCommit, reports, results } = await reviewEvidence(t, "smoke");
  writePrivateJson(join(directory, "runs.json"), results.map(run => ({ ...run, pythonMs: 0 })));
  const draft = draftBetaReview({ input: directory, expectedCommit: gitCommit, caseId: reports[0].caseId });
  assert.equal(draft.measurement, null);
  assert.equal(draft.status, "pending");
});

test("live operations requires the exact verified revision and cannot approve human or operational gates", async t => {
  const { directory, gitCommit } = await reviewEvidence(t, "full");
  let calls = 0;
  const read = async () => {
    calls++;
    return { checks: { monitoringPolicies: { status: "unreadable", httpStatus: 403 } } };
  };
  await assert.rejects(inspectCandidateOperations(directory, undefined, read), /Git SHA/);
  const stale = await inspectCandidateOperations(directory, "a".repeat(40), read);
  assert.equal(stale.operationRead, "skipped-invalid-evidence");
  assert.equal(calls, 0);
  const current = await inspectCandidateOperations(directory, gitCommit, read);
  assert.equal(calls, 1);
  assert.equal(current.mechanicalVerified, true);
  assert.equal(current.operationRead, "partial");
  assert.equal(current.gates.humanReview.status, "pending");
  assert.equal(current.gates.operations.status, "manual-signoff-required");
  assert.equal(current.gates.operations.observation.checks.monitoringPolicies.httpStatus, 403);
  assert.equal(current.evidenceReady, false);
});

test("records an explicit human decision only for its verified case and preserves the original evidence", async t => {
  const { directory, gitCommit, reports } = await reviewEvidence(t, "smoke");
  const [entry] = reports;
  const reviewPath = join(directory, entry.humanReviewFile);
  const pending = JSON.parse(readFileSync(reviewPath, "utf8"));
  const originalManifest = readFileSync(join(directory, "acceptance.json"), "utf8");
  const originalRuns = readFileSync(join(directory, "runs.json"), "utf8");
  const draftPath = join(directory, "review-draft.json");
  const args = { input: directory, expectedCommit: gitCommit, caseId: entry.caseId, decisionPath: draftPath };
  const draft = { decision: "approved", reportSha256: entry.reportSha256, reviewedAt: "2026-11-28T10:00:00Z",
    criteria: Object.fromEntries(Object.keys(pending.criteria).map(key => [key, "pass"])), reviewerNote: "" };
  writePrivateJson(draftPath, draft);
  assert.throws(() => recordBetaReview({ ...args, expectedCommit: "b".repeat(40) }), /revizyon/);
  assert.throws(() => recordBetaReview({ ...args, caseId: "another-case" }), /Vaka/);
  writePrivateJson(draftPath, { ...draft, reportSha256: "a".repeat(64) });
  assert.throws(() => recordBetaReview(args), /farklı bir rapora/);
  writePrivateJson(draftPath, { ...draft, decision: "rejected" });
  assert.throws(() => recordBetaReview(args), /başarısız ölçüt ve açıklama/);
  writePrivateJson(draftPath, { ...draft, criteria: {} });
  assert.throws(() => recordBetaReview(args), /ölçütleri/);
  writePrivateJson(draftPath, { ...draft, reviewerNote: "contact@example.test" });
  assert.throws(() => recordBetaReview(args), /gizli veri/);
  writeFileSync(draftPath, JSON.stringify({ ...draft, reviewerNote: "contact@example.test" }).replace("@", "\\u0040"));
  assert.throws(() => recordBetaReview(args), /gizli veri/);
  assert.deepEqual(JSON.parse(readFileSync(reviewPath, "utf8")), pending);

  writePrivateJson(draftPath, draft);
  const lockPath = join(directory, ".human-review.lock");
  writeFileSync(lockPath, "");
  assert.throws(() => recordBetaReview(args), /başka bir inceleme/);
  rmSync(lockPath);
  assert.deepEqual(recordBetaReview(args), { caseId: entry.caseId, status: "approved", gitCommit, humanReviewFile: entry.humanReviewFile });
  assert.equal(verifyAcceptanceEvidence(directory, { expectedCommit: gitCommit }).reviews[0].status, "approved");
  assert.throws(() => recordBetaReview(args), /zaten kaydedilmiş/);
  assert.equal(readFileSync(join(directory, "acceptance.json"), "utf8"), originalManifest);
  assert.equal(readFileSync(join(directory, "runs.json"), "utf8"), originalRuns);
});

test("rejects changed anchors, arithmetic and chart bindings even when record hashes are consistent", async t => {
  const { directory, gitCommit, reports, results } = await reviewEvidence(t, "smoke");
  const entry = reports[0];
  const original = JSON.parse(readFileSync(join(directory, entry.reportFile), "utf8"));
  for (const altered of [
    report => { report.summary[0].evidence[0].sha256 = "e".repeat(64); },
    report => { report.summary[0].evidence[0].locator.sheet = "Foreign sheet"; },
    report => { report.summary[0].evidence[0].locator.rowEnd = 6; },
    report => { report.metrics.find(metric => metric.id === "aggregate").value = 52.5; },
    report => { report.metrics.find(metric => metric.id === "rows").value = 1; },
    report => { report.metrics[2].evidence = report.metrics[3].evidence; },
    report => { report.summary[0].evidence[0].locator.rowEnd = 2; },
    report => { report.charts[0].datasetId = "other"; },
    report => { report.datasets[0].points[0].value = 1; },
  ]) {
    const report = structuredClone(original);
    altered(report);
    const binding = writeVerifiedReportFile(directory, entry.reportFile, report);
    const next = { ...entry, ...binding };
    writePendingHumanReviewFile(directory, next.humanReviewFile, next);
    const finalized = finalizeAcceptanceEvidence({ outputDirectory: directory, gitCommit, mode: "smoke",
      results: [{ ...results[0], ...binding }], reports: [next], cleanupStatus: "verified" });
    assert.equal(finalized.verification.verified, false);
    assert.match(finalized.verification.errors[0], /Rapor dayanağı/);
  }
});

test("rejects oversized evidence and malformed UTF-8 rather than accepting replacement characters", async t => {
  const { directory, reports } = await reviewEvidence(t, "smoke");
  const path = join(directory, reports[0].humanReviewFile);
  const original = readFileSync(path, "utf8");
  writeFileSync(path, Buffer.alloc(1024 * 1024 + 1, 32));
  assert.match(verifyAcceptanceEvidence(directory).errors[0], /boyutu/);
  const bytes = Buffer.from(original.replace('"reviewerNote": ""', '"reviewerNote": "X"'));
  bytes[bytes.indexOf('"X"') + 1] = 0xff;
  writeFileSync(path, bytes);
  assert.match(verifyAcceptanceEvidence(directory).errors[0], /UTF-8/);
});

// Aynı komut girişini gerçek CLI üzerinden çağırır ve yerel çıktıyı verir.
function checkEvidenceCli(directory, ...args) {
  const cli = spawnSync(process.execPath, ["scripts/check-beta-evidence.mjs", "--input", directory, ...args], { encoding: "utf8" });
  return { exitCode: cli.status, output: cli.stdout ? JSON.parse(cli.stdout) : null, stderr: cli.stderr };
}

test("lists report review states without exposing contents and can pin the Git revision", async t => {
  const { directory, gitCommit, reports } = await reviewEvidence(t, "full");
  const reviewPath = join(directory, reports[0].humanReviewFile);
  const review = JSON.parse(readFileSync(reviewPath, "utf8"));
  writePrivateJson(reviewPath, { ...review, reviewerNote: "Local-only review note" });
  const { output, exitCode } = checkEvidenceCli(directory, "--expected-commit", gitCommit);
  assert.equal(exitCode, 0);
  assert.equal(output.mechanicalVerified, true);
  assert.equal(output.commitMatched, true);
  assert.deepEqual(output.reviews.map(review => [review.locale, review.status]), ["tr", "en", "de", "es", "zh", "ar"].map(locale => [locale, "pending"]));
  assert.ok(!JSON.stringify(output).includes("Local-only review note"));
  const mismatch = checkEvidenceCli(directory, "--expected-commit", "1".repeat(40));
  assert.equal(mismatch.exitCode, 1);
  assert.equal(mismatch.output.commitMatched, false);
  assert.deepEqual(mismatch.output.reviews, []);
  assert.equal(checkEvidenceCli(directory, "--expected-commit", "short-sha").exitCode, 1);
  assert.equal(checkEvidenceCli(directory, "--unknown").exitCode, 1);
});

// Kabul fixture’ında operatörün tamamladığı ölçütleri ve karar dosyasını temsil eder.
function completeReview(directory, entry, { rejected = false } = {}) {
  const path = join(directory, entry.humanReviewFile);
  const record = JSON.parse(readFileSync(path, "utf8"));
  const criteria = Object.fromEntries(Object.keys(record.criteria).map(key => [key, "pass"]));
  if (rejected) criteria.languageQuality = "fail";
  writePrivateJson(path, { ...record, criteria,
    decision: rejected ? "rejected" : "approved",
    reviewerNote: rejected ? "Terminology must be corrected." : "",
    reviewedAt: "2026-11-25T08:00:00Z" });
}

test("closed and smoke evidence cannot qualify for the full beta evidence gate", async t => {
  for (const mode of ["closed", "smoke"]) {
    const { directory, gitCommit, reports } = await reviewEvidence(t, mode);
    for (const report of reports) completeReview(directory, report);
    const result = checkEvidenceCli(directory, "--expected-commit", gitCommit, "--require-ready");
    assert.equal(result.exitCode, 1);
    assert.equal(result.output.mechanicalVerified, true);
    assert.deepEqual(result.output.blockers, ["full-run-required"]);
  }
});

test("strict evidence gate requires all six reviews, complete positive usage and the expected revision", async t => {
  const { directory, gitCommit, reports, results } = await reviewEvidence(t, "full");
  const gate = () => checkEvidenceCli(directory, "--expected-commit", gitCommit, "--require-ready");
  assert.deepEqual(gate().output.blockers, ["pending-human-review"]);
  for (const report of reports) completeReview(directory, report);
  completeReview(directory, reports[5], { rejected: true });
  assert.deepEqual(gate().output.blockers, ["rejected-human-review"]);
  completeReview(directory, reports[5]);

  const runsPath = join(directory, "runs.json");
  const altered = structuredClone(results);
  delete altered[0].usage;
  altered[1].durationMs = 6;
  altered[2].pythonMs = 0;
  altered[3].usage = { promptTokens: 20, outputTokens: 0, totalTokens: 20 };
  writePrivateJson(runsPath, altered);
  const incomplete = gate();
  assert.equal(incomplete.exitCode, 1);
  assert.equal(incomplete.output.mechanicalVerified, true);
  assert.deepEqual(incomplete.output.blockers, ["incomplete-usage-measurements"]);
  assert.deepEqual(incomplete.output.usage, { measuredCases: 2, totalDurationMs: { median: 30, max: 30 }, totalTokens: { median: 30, max: 30 } });
  assert.deepEqual(incomplete.output.reviews.map(review => review.usageMeasured), [false, false, false, false, true, true]);
  const [missing, invalid, zeroTime, zeroTokens] = incomplete.output.reviews;
  assert.deepEqual([missing.format, missing.locale, missing.measurement.missing], ["csv", "tr", ["usage"]]);
  assert.deepEqual([invalid.format, invalid.locale, invalid.measurement.invalid.length], ["xlsx", "en", 1]);
  assert.deepEqual(zeroTime.measurement.zero, ["pythonMs"]);
  assert.deepEqual(zeroTokens.measurement.zero, ["outputTokens"]);

  writePrivateJson(runsPath, results);
  const unpinned = checkEvidenceCli(directory, "--require-ready");
  assert.equal(unpinned.exitCode, 1);
  assert.deepEqual(unpinned.output.blockers, ["expected-commit-required"]);
  const ready = gate();
  assert.equal(ready.exitCode, 0);
  assert.equal(ready.output.evidenceReady, true);
  assert.equal(ready.output.usage.measuredCases, 6);
  assert.deepEqual(ready.output.blockers, []);
  assert.equal(checkEvidenceCli(directory, "--expected-commit", gitCommit, "--expected-commit", gitCommit).exitCode, 1);
});


test("pins live acceptance to a clean Git revision before creating evidence", t => {
  const cwd = mkdtempSync(join(tmpdir(), "incagen-beta-git-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  assert.throws(() => resolveAcceptanceGitCommit({ cwd }), /Git çalışma ağacı/);
  git("init", "-q");
  git("-c", "user.name=Incagen Test", "-c", "user.email=synthetic@example.test", "commit", "--allow-empty", "-m", "Initialize test repo");
  assert.equal(resolveAcceptanceGitCommit({ cwd }), git("rev-parse", "HEAD"));
  writeFileSync(join(cwd, "local-change.txt"), "synthetic");
  assert.throws(() => resolveAcceptanceGitCommit({ cwd }), /Git çalışma ağacı/);
});

test("requires mode-specific opt-ins and keeps paid acceptance away from the primary public site", () => {
  const buildConfig = () => "VITE_FIREBASE_PROJECT_ID=incagen-eeef4\n";
  const closed = { INCAGEN_CLOUD_CLOSED_ACCEPTANCE: "1", INCAGEN_ACCEPTANCE_URL: "https://incagen.netlify.app" };
  assert.equal(configuration("closed", closed, buildConfig).url, closed.INCAGEN_ACCEPTANCE_URL);
  assert.throws(() => configuration("full", closed, buildConfig), /opt-in/);

  const smoke = { INCAGEN_LIVE_MODEL_ACCEPTANCE: "1", INCAGEN_ACCEPTANCE_URL: "http://127.0.0.1:4177" };
  assert.equal(configuration("smoke", smoke, buildConfig).url, smoke.INCAGEN_ACCEPTANCE_URL);
  assert.throws(() => configuration("closed", smoke, buildConfig), /opt-in/);
  for (const INCAGEN_ACCEPTANCE_URL of ["https://incagen.netlify.app", "https://example.test", "http://fake@127.0.0.1",
    "http://127.0.0.1:4177/other", "http://127.0.0.1:4177/?target=other", "http://127.0.0.1:4177/#other",
    "https://deadbeef--incagen.netlify.app:8443"]) {
    assert.throws(() => configuration("smoke", { ...smoke, INCAGEN_ACCEPTANCE_URL }, buildConfig), /Unexpected acceptance URL/);
  }
  assert.equal(configuration("full", { ...smoke, INCAGEN_ACCEPTANCE_URL: "https://deadbeef--incagen.netlify.app" }, buildConfig).firebase.projectId, "incagen-eeef4");
  assert.throws(() => configuration("closed", { ...closed, FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" }, buildConfig), /emulator configuration/);
});

test("closed verification and paid preflight can only issue an explicit read-only admission request", async () => {
  const input = { id: "synthetic", sourceId: "file-0" };
  let attempts = 0;
  const recordCheck = data => {
    attempts += 1;
    assert.deepEqual(data, { ...input, checkOnly: true });
  };
  await assert.rejects(checkAdmission("closed", "available", input, recordCheck), /Catalog access/);
  await assert.rejects(checkAdmission("closed", undefined, input, recordCheck), /Catalog access/);
  await assert.rejects(checkAdmission("smoke", "invite-required", input, recordCheck), /Catalog access/);
  assert.equal(attempts, 0);

  await checkAdmission("closed", "closed", input, async data => {
    recordCheck(data);
    throw Object.assign(new Error(), { code: "functions/failed-precondition", details: { analysisFailure: "configuration" } });
  });
  await assert.rejects(checkAdmission("closed", "closed", input, async data => {
    recordCheck(data);
    return { id: input.id, status: "available", checkOnly: true };
  }), /Missing expected rejection/);

  await checkAdmission("smoke", "available", input, async data => {
    recordCheck(data);
    return { id: input.id, status: "available", checkOnly: true };
  });
  await assert.rejects(checkAdmission("full", "available", input, async data => {
    recordCheck(data);
    return { id: input.id, status: "available" };
  }));
  assert.equal(attempts, 4);
});


test("scoped synthetic acceptance is opt-in and targets only the closed production package", () => {
  const config = () => "VITE_FIREBASE_PROJECT_ID=incagen-eeef4\n";
  const env = { INCAGEN_LIVE_MODEL_ACCEPTANCE: "1", INCAGEN_ACCEPTANCE_ROUTE: "synthetic", INCAGEN_ACCEPTANCE_URL: "https://incagen.netlify.app" };
  assert.equal(configuration("smoke", env, config).synthetic, true);
  assert.throws(() => configuration("smoke", { ...env, INCAGEN_LIVE_MODEL_ACCEPTANCE: undefined }, config), /opt-in/);
  assert.throws(() => configuration("full", { ...env, INCAGEN_ACCEPTANCE_URL: "http://127.0.0.1:4177" }, config), /production package parity/);
  assert.throws(() => configuration("closed", { ...env, INCAGEN_CLOUD_CLOSED_ACCEPTANCE: "1" }, config), /Unexpected acceptance route/);
  assert.throws(() => configuration("full", { ...env, INCAGEN_ACCEPTANCE_ROUTE: "arbitrary" }, config), /Unexpected acceptance route/);
});

test("cost-free --preflight-synthetic checks all five endpoints, worker and Netlify without creating accounts or entering paid mode", async () => {
  assert.equal(acceptanceMode(["--preflight-synthetic"]), "preflight-synthetic");
  assert.throws(() => acceptanceMode(["--preflight-synthetic", "--smoke"]));
  const configReader = () => "VITE_FIREBASE_PROJECT_ID=incagen-eeef4\n";
  const preflightEnv = { INCAGEN_CLOUD_CLOSED_ACCEPTANCE: "1", INCAGEN_ACCEPTANCE_URL: "https://incagen.netlify.app" };
  assert.equal(configuration("preflight-synthetic", preflightEnv, configReader).synthetic, true);
  // Ücretli bayrak tek başına veya emülatör değişkeniyle ön kontrolü açamaz.
  assert.throws(() => configuration("preflight-synthetic", { INCAGEN_LIVE_MODEL_ACCEPTANCE: "1", INCAGEN_ACCEPTANCE_URL: "https://incagen.netlify.app" }, configReader), /opt-in/);
  assert.throws(() => configuration("preflight-synthetic", { ...preflightEnv, FUNCTIONS_EMULATOR: "true" }, configReader), /emulator/);
  assert.throws(() => configuration("preflight-synthetic", { ...preflightEnv, INCAGEN_ACCEPTANCE_URL: "http://127.0.0.1:4177" }, configReader), /production package parity/);

  const sha = "a".repeat(40);
  const oldSha = "b".repeat(40);
  const workerOrigin = "https://worker-example.run.app";
  const workerDigest = "sha256:" + "c".repeat(64);
  const readClosedEnv = () => `INCAGEN_TABULAR_ANALYSIS_ENABLED=false\nINCAGEN_PYTHON_WORKER_URL=${workerOrigin}\n`;
  const makeDeps = ({
    frontCommit = sha,
    frontMode = "cloud-preview",
    backendDigest = workerDigest,
    fnShas = [sha, sha, sha, sha],
    diagSha = sha,
    diagTimeout = 330,
    expectedWorkerDigest,
  } = {}) => ({
    readClosedEnv,
    expectedWorkerDigest,
    runReleaseVerification: async () => ({ liveVerified: true, commit: frontCommit, mode: frontMode, files: 80 }),
    closedBackendPlan: async () => ({
      liveVerified: true,
      analysisEnabled: false,
      worker: { revision: "incagen-extract-00002-pld", digest: backendDigest },
      functions: selectedFunctions.map((name, index) => ({ name, revision: `${name}-01`, releaseCommit: fnShas[index] })),
    }),
    request: async () => ({
      state: "ACTIVE",
      serviceConfig: {
        revision: "checkgemini-00014",
        serviceAccountEmail: callerIdentity,
        maxInstanceCount: 1,
        maxInstanceRequestConcurrency: 1,
        timeoutSeconds: diagTimeout,
        environmentVariables: {
          INCAGEN_TABULAR_ANALYSIS_ENABLED: "false",
          INCAGEN_PYTHON_WORKER_URL: workerOrigin,
          INCAGEN_BACKEND_RELEASE_SHA: diagSha,
          SECRET_LEAK_GUARD: "must-never-appear-in-summary",
        },
      },
    }),
  });

  // 1. Beş uç + worker + Netlify eşleşince temiz özet döner ve ham ortam/sır sızmaz.
  const ok = await verifySyntheticRelease({ url: "https://incagen.netlify.app" }, sha, makeDeps());
  assert.equal(ok.status, "ready");
  assert.equal(ok.checks.functions.targets.length, 4);
  assert.equal(ok.checks.diagnostic.releaseCommit, sha);
  assert.deepEqual(ok.mismatches, []);
  assert.ok(!JSON.stringify(ok).includes("must-never-appear-in-summary"));

  // 2. Cloud Run digest farkı, checkGemini SHA farkı, tek analiz ucu SHA farkı ve Netlify paket farkı birbirinden ayrılır.
  const cases = [
    [{ expectedWorkerDigest: "sha256:" + "d".repeat(64) }, "worker:worker-digest-mismatch"],
    [{ diagSha: oldSha }, "checkGemini:diagnostic-sha-mismatch"],
    [{ diagTimeout: 60 }, "checkGemini:diagnostic-config-mismatch"],
    [{ fnShas: [sha, oldSha, sha, sha] }, "startAnalysis:function-sha-mismatch"],
    [{ frontCommit: oldSha }, "frontend:frontend-sha-or-mode-mismatch"],
  ];
  for (const [override, expectedMismatch] of cases) {
    let caught;
    try {
      await verifySyntheticRelease({ url: "https://incagen.netlify.app" }, sha, makeDeps(override));
    } catch (error) {
      caught = error;
    }
    assert.ok(caught?.preflightReport, `Expected preflightReport for ${expectedMismatch}`);
    assert.equal(caught.preflightReport.status, "failed");
    assert.ok(
      caught.preflightReport.mismatches.some(item => `${item.target}:${item.code}` === expectedMismatch),
      `Expected ${expectedMismatch} in ${JSON.stringify(caught.preflightReport.mismatches)}`,
    );
    assert.ok(!JSON.stringify(caught.preflightReport).includes("must-never-appear-in-summary"));
  }

  // 3. Sentetik kota planı: smoke (1) + full (6) = 7 <= dailyGlobal (12), otomatik tekrar yok.
  assert.deepEqual(syntheticQuotaPlan("smoke"), {
    mode: "smoke", attempts: 1, attemptsPerAccount: 1, dailyPerUser: 2, dailyGlobal: 12,
    combinedSmokeAndFullAttempts: 7, requiresPriorSmokeClean: false, autoRetry: false,
  });
  assert.equal(syntheticQuotaPlan("full").attempts, 6);
  assert.equal(syntheticQuotaPlan("full").requiresPriorSmokeClean, true);
});

test("reports three independent acceptance gates (mechanical, humanReview, operations) and blocks readiness on mismatch", async t => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-three-gates-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gitCommit = "a".repeat(40);
  const csvEx = await example("csv");
  const xlsxEx = await example("xlsx");
  const csvSha = createHash("sha256").update(csvEx.expected.bytes).digest("hex");
  const xlsxSha = createHash("sha256").update(xlsxEx.expected.bytes).digest("hex");
  const cases = expectedAcceptanceCases("full");
  const results = [];
  const reports = [];
  for (const item of cases) {
    const ex = item.format === "csv" ? csvEx : xlsxEx;
    const sha = item.format === "csv" ? csvSha : xlsxSha;
    const result = { ...ex.artifact.result, analysisId: `synthetic-${item.locale}` };
    const rep = writeVerifiedReportFile(dir, `${item.locale}-${item.format}-result.json`, result);
    const rev = writePendingHumanReviewFile(dir, `human-review-${item.locale}-${item.format}.json`, {
      reportId: result.analysisId, reportSha256: rep.reportSha256, sourceSha256: sha, locale: item.locale, gitCommit,
    });
    const runId = `run-${item.locale}`;
    results.push(usageRecord({ runId, gitCommit, caseId: item.caseId, locale: item.locale, format: item.format, sourceSha256: sha, reportFile: rep.reportFile, reportSha256: rep.reportSha256, job: ex.record.ai, passed: true }));
    reports.push({ runId, gitCommit, caseId: item.caseId, format: item.format, locale: item.locale, sourceSha256: sha, reportId: result.analysisId, reportFile: rep.reportFile, reportSha256: rep.reportSha256, humanReviewFile: rev.humanReviewFile, status: "completed" });
  }
  writePrivateJson(join(dir, "runs.json"), results);
  finalizeAcceptanceEvidence({ outputDirectory: dir, mode: "full", gitCommit, results, reports, cleanupStatus: "verified", synthetic: true });

  const pending = inspectEvidence(dir, gitCommit);
  assert.equal(pending.evidenceReady, false);
  assert.equal(pending.gates.mechanical.status, "passed");
  assert.equal(pending.gates.humanReview.status, "pending");
  assert.equal(pending.gates.humanReview.pending, 6);
  assert.equal(pending.gates.operations.status, "manual-signoff-required");

  const wrongCommit = inspectEvidence(dir, "b".repeat(40));
  assert.equal(wrongCommit.evidenceReady, false);
  assert.equal(wrongCommit.gates.mechanical.status, "failed");
});

test("rejects missing, duplicate, or unexpected analysis endpoints in verifySyntheticRelease and guarantees failed status on any failing check", async () => {
  const sha = "a".repeat(40);
  const workerOrigin = "https://worker-example.run.app";
  const workerDigest = "sha256:" + "c".repeat(64);
  const readClosedEnv = () => `INCAGEN_TABULAR_ANALYSIS_ENABLED=false\nINCAGEN_PYTHON_WORKER_URL=${workerOrigin}\n`;
  const makeDeps = functionsList => ({
    readClosedEnv,
    runReleaseVerification: async () => ({ liveVerified: true, commit: sha, mode: "cloud-preview", files: 80 }),
    closedBackendPlan: async () => ({
      liveVerified: true,
      analysisEnabled: false,
      worker: { revision: "incagen-extract-00002-pld", digest: workerDigest },
      functions: functionsList,
    }),
    request: async () => ({
      state: "ACTIVE",
      serviceConfig: {
        revision: "checkgemini-00014",
        serviceAccountEmail: callerIdentity,
        maxInstanceCount: 1,
        maxInstanceRequestConcurrency: 1,
        timeoutSeconds: 330,
        environmentVariables: {
          INCAGEN_TABULAR_ANALYSIS_ENABLED: "false",
          INCAGEN_PYTHON_WORKER_URL: workerOrigin,
          INCAGEN_BACKEND_RELEASE_SHA: sha,
        },
      },
    }),
  });

  // 1. Dört uçtan yalnız üçü aynı SHA ile döndüğünde hazır değil, failed + missing-function-endpoint vermelidir.
  const threeEndpoints = selectedFunctions.slice(0, 3).map(name => ({ name, revision: `${name}-01`, releaseCommit: sha }));
  let missingErr;
  try {
    await verifySyntheticRelease({ url: "https://incagen.netlify.app" }, sha, makeDeps(threeEndpoints));
  } catch (error) {
    missingErr = error;
  }
  assert.ok(missingErr?.preflightReport);
  assert.equal(missingErr.preflightReport.status, "failed");
  assert.equal(missingErr.preflightReport.checks.functions.ok, false);
  assert.ok(missingErr.preflightReport.mismatches.some(item => item.target === "getAnalysisResult" && item.code === "missing-function-endpoint"));

  // 2. Yinelenmiş veya beklenmeyen uç adları reddedilir.
  const dupEndpoints = [
    { name: "prepareAnalysis", revision: "p-1", releaseCommit: sha },
    { name: "prepareAnalysis", revision: "p-2", releaseCommit: sha },
    { name: "startAnalysis", revision: "s-1", releaseCommit: sha },
    { name: "getAnalysisTables", revision: "t-1", releaseCommit: sha },
  ];
  let dupErr;
  try {
    await verifySyntheticRelease({ url: "https://incagen.netlify.app" }, sha, makeDeps(dupEndpoints));
  } catch (error) {
    dupErr = error;
  }
  assert.equal(dupErr.preflightReport.status, "failed");
  assert.ok(dupErr.preflightReport.mismatches.some(item => item.target === "prepareAnalysis" && item.code === "duplicate-function-endpoint"));
  assert.ok(dupErr.preflightReport.mismatches.some(item => item.target === "getAnalysisResult" && item.code === "missing-function-endpoint"));

  const unexpectedEndpoints = [
    ...selectedFunctions.slice(0, 3).map(name => ({ name, revision: `${name}-01`, releaseCommit: sha })),
    { name: "unrelatedEndpoint", revision: "u-1", releaseCommit: sha },
  ];
  let unexpectedErr;
  try {
    await verifySyntheticRelease({ url: "https://incagen.netlify.app" }, sha, makeDeps(unexpectedEndpoints));
  } catch (error) {
    unexpectedErr = error;
  }
  assert.equal(unexpectedErr.preflightReport.status, "failed");
  assert.ok(unexpectedErr.preflightReport.mismatches.some(item => item.target === "unrelatedEndpoint" && item.code === "unexpected-function-endpoint"));
});

test("requires verified clean same-SHA synthetic-report smoke evidence before starting synthetic full run", async t => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-smoke-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gitCommit = "a".repeat(40);
  const oldCommit = "b".repeat(40);
  const csvEx = await example("csv");
  const csvSha = createHash("sha256").update(csvEx.expected.bytes).digest("hex");

  const makeSmokeDir = (name, { commit = gitCommit, synthetic = true, cleanupStatus = "verified", mode = "smoke" } = {}) => {
    const out = join(dir, name);
    mkdirSync(out, { recursive: true });
    const spec = expectedAcceptanceCases("smoke")[0];
    const result = { ...csvEx.artifact.result, analysisId: `smoke-${name}` };
    const rep = writeVerifiedReportFile(out, `${spec.locale}-${spec.format}-result.json`, result);
    const rev = writePendingHumanReviewFile(out, `human-review-${spec.locale}-${spec.format}.json`, {
      reportId: result.analysisId, reportSha256: rep.reportSha256, sourceSha256: csvSha, locale: spec.locale, gitCommit: commit,
    });
    const run = usageRecord({
      runId: `run-${name}`, gitCommit: commit, caseId: spec.caseId, locale: spec.locale, format: spec.format,
      sourceSha256: csvSha, reportFile: rep.reportFile, reportSha256: rep.reportSha256, job: csvEx.record.ai, passed: true,
    });
    writePrivateJson(join(out, "runs.json"), [run]);
    finalizeAcceptanceEvidence({
      outputDirectory: out,
      mode,
      gitCommit: commit,
      results: [run],
      reports: [{
        runId: `run-${name}`, gitCommit: commit, caseId: spec.caseId, format: spec.format, locale: spec.locale,
        sourceSha256: csvSha, reportId: result.analysisId, reportFile: rep.reportFile, reportSha256: rep.reportSha256,
        humanReviewFile: rev.humanReviewFile, status: "completed",
      }],
      cleanupStatus,
      synthetic,
    });
    return out;
  };

  const validSmoke = makeSmokeDir("valid");
  const oldShaSmoke = makeSmokeDir("old-sha", { commit: oldCommit });
  const wrongRouteSmoke = makeSmokeDir("wrong-route", { synthetic: false });
  const unverifiedCleanupSmoke = makeSmokeDir("dirty-cleanup", { cleanupStatus: "unverified" });

  const workerOrigin = "https://worker-example.run.app";
  const releaseDeps = {
    readClosedEnv: () => `INCAGEN_TABULAR_ANALYSIS_ENABLED=false\nINCAGEN_PYTHON_WORKER_URL=${workerOrigin}\n`,
    runReleaseVerification: async () => ({ liveVerified: true, commit: gitCommit, mode: "cloud-preview", files: 80 }),
    closedBackendPlan: async () => ({
      liveVerified: true, analysisEnabled: false,
      worker: { revision: "incagen-extract-00002-pld", digest: "sha256:" + "c".repeat(64) },
      functions: selectedFunctions.map(name => ({ name, revision: `${name}-01`, releaseCommit: gitCommit })),
    }),
    request: async () => ({
      state: "ACTIVE",
      serviceConfig: {
        revision: "checkgemini-00014", serviceAccountEmail: callerIdentity,
        maxInstanceCount: 1, maxInstanceRequestConcurrency: 1, timeoutSeconds: 330,
        environmentVariables: {
          INCAGEN_TABULAR_ANALYSIS_ENABLED: "false", INCAGEN_PYTHON_WORKER_URL: workerOrigin, INCAGEN_BACKEND_RELEASE_SHA: gitCommit,
        },
      },
    }),
  };
  const baseEnv = {
    INCAGEN_LIVE_MODEL_ACCEPTANCE: "1",
    INCAGEN_ACCEPTANCE_ROUTE: "synthetic",
    INCAGEN_ACCEPTANCE_URL: "https://incagen.netlify.app",
  };
  const quota = { day: "2026-12-02", remaining: 6, required: 6 };
  const prepDeps = { env: baseEnv, readEnvFile: () => "VITE_FIREBASE_PROJECT_ID=incagen-eeef4\n", resolveGitCommit: () => gitCommit, releaseDeps,
    verifyQuotaCapacity: async mode => { assert.equal(mode, "full"); return quota; } };
  let frontendReads = 0;
  const verifyFrontend = releaseDeps.runReleaseVerification;
  releaseDeps.runReleaseVerification = async () => {
    frontendReads++;
    return verifyFrontend();
  };

  assert.deepEqual(parseAcceptanceArgs(["--smoke-evidence", validSmoke]), { mode: "full", smokeEvidenceDir: validSmoke });
  assert.throws(() => parseAcceptanceArgs(["--smoke", "--smoke-evidence", validSmoke]), /yalnızca tam kabul/i);

  // Kanıt yokluğu, eski SHA, yanlış yol ve doğrulanmamış temizlik hesap/model öncesinde reddedilir.
  await assert.rejects(() => prepareAcceptanceRun([], prepDeps), /smoke kanıtı/i);
  await assert.rejects(() => prepareAcceptanceRun(["--smoke-evidence", oldShaSmoke], prepDeps), /doğrulanamadı|eşleşmiyor/i);
  await assert.rejects(() => prepareAcceptanceRun(["--smoke-evidence", wrongRouteSmoke], prepDeps), /synthetic-report/i);
  await assert.rejects(() => prepareAcceptanceRun(["--smoke-evidence", unverifiedCleanupSmoke], prepDeps), /doğrulanamadı|Temizlik/i);
  const inviteEnv = { INCAGEN_LIVE_MODEL_ACCEPTANCE: "1", INCAGEN_ACCEPTANCE_URL: "http://127.0.0.1:4173" };
  await assert.rejects(() => prepareAcceptanceRun(["--smoke-evidence", validSmoke], { ...prepDeps, env: inviteEnv }), /yalnız kapalı üretim/i);
  assert.equal(frontendReads, 0);

  // Yalnız aynı SHA'da başarılı + temizliği doğrulanmış synthetic-report smoke kanıtı full yolunu açar.
  const ready = await prepareAcceptanceRun(["--smoke-evidence", validSmoke], prepDeps);
  assert.equal(ready.mode, "full");
  assert.equal(ready.smokeGate.verified, true);
  assert.equal(ready.smokeGate.route, "synthetic-report");
  assert.deepEqual(ready.quota, quota);
  assert.equal(frontendReads, 1);
  assert.equal(verifyPriorSyntheticSmokeEvidence(validSmoke, gitCommit).gitCommit, gitCommit);
});

test("reads only bounded Pacific day counters and refuses a partial six-case run", async () => {
  const now = Date.parse("2026-12-03T03:00:00.000Z");
  const counts = new Map([["pacific-2026-12-02", "5"], ["2026-12-02", "2"]]);
  let pauseUntil = null;
  const request = async href => {
    const url = new URL(href);
    assert.equal(url.hostname, "firestore.googleapis.com");
    const id = url.pathname.split("/").at(-1);
    if (id === "provider-backoff") {
      assert.equal(url.searchParams.get("mask.fieldPaths"), "retryAfter");
      if (pauseUntil !== null) return { fields: { retryAfter: { integerValue: String(pauseUntil) } } };
      throw new Error("Google Cloud isteği reddedildi (HTTP 404).");
    }
    assert.equal(url.searchParams.get("mask.fieldPaths"), "count");
    if (id === "2026-12-03") throw new Error("Google Cloud isteği reddedildi (HTTP 404).");
    assert.ok(counts.has(id));
    return { fields: { count: { integerValue: counts.get(id) } } };
  };
  assert.deepEqual(await verifySyntheticQuotaCapacity("smoke", { request, now }), { day: "2026-12-02", remaining: 5, required: 1 });
  await assert.rejects(() => verifySyntheticQuotaCapacity("full", { request, now }), {
    code: "provider-day-capacity", quota: { day: "2026-12-02", remaining: 5, required: 6 },
  });
  counts.set("2026-12-02", "1");
  assert.equal((await verifySyntheticQuotaCapacity("full", { request, now })).remaining, 6);
  pauseUntil = now + 1;
  await assert.rejects(() => verifySyntheticQuotaCapacity("full", { request, now }), { code: "provider-backoff", retryAfter: pauseUntil });
  pauseUntil = now;
  assert.equal((await verifySyntheticQuotaCapacity("full", { request, now })).remaining, 6);
  pauseUntil = "invalid";
  await assert.rejects(() => verifySyntheticQuotaCapacity("full", { request, now }), /bekleme kaydı geçersiz/i);
  pauseUntil = null;
  counts.set("2026-12-02", "garbled");
  await assert.rejects(() => verifySyntheticQuotaCapacity("full", { request, now }), /kota sayacı geçersiz/i);
  await assert.rejects(() => verifySyntheticQuotaCapacity("smoke", { now, request: async () => { throw new Error("Google Cloud isteği reddedildi (HTTP 403)."); } }), /403/);
});

test("batch review drafts preserve decided reports, edits, conflicts and revision binding", async t => {
  const { directory, gitCommit, reports } = await reviewEvidence(t, "full");
  completeReview(directory, reports[0]);
  const input = { input: directory, expectedCommit: gitCommit };
  assert.throws(() => draftAllBetaReviews({ ...input, expectedCommit: "f".repeat(40) }), /revizyon/);
  const first = draftAllBetaReviews(input);
  assert.equal(first.status, "prepared");
  assert.equal(first.reviews.length, 6);
  assert.equal(first.reviews[0].status, "approved");
  const drafts = first.reviews.slice(1);
  assert.ok(drafts.every(review => review.status === "pending" && review.measurement.totalTokens > 0));
  const path = join(directory, drafts[0].decisionFile);
  const saved = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(saved.decision, "pending");
  assert.ok(Object.values(saved.criteria).every(value => value === "pending"));
  assert.equal(statSync(path).mode & 0o777, 0o600);
  writePrivateJson(path, { ...saved, reviewerNote: "Unsubmitted human notes" });
  const cli = spawnSync(process.execPath, ["scripts/record-beta-review.mjs", "--input", directory, "--expected-commit", gitCommit, "--draft-all"], { encoding: "utf8" });
  assert.equal(cli.status, 0);
  assert.equal(JSON.parse(cli.stdout).reviews[1].status, "existing");
  assert.equal(JSON.parse(readFileSync(path, "utf8")).reviewerNote, "Unsubmitted human notes");
  writePrivateJson(path, { ...saved, reportSha256: "f".repeat(64) });
  assert.equal(draftAllBetaReviews(input).status, "conflict");
  assert.equal(JSON.parse(readFileSync(path, "utf8")).reportSha256, "f".repeat(64));
});

test("strict launch combines deployment parity, live operations, review evidence and explicitly recorded decisions", async t => {
  const { directory, gitCommit, reports } = await reviewEvidence(t, "full");
  const read = () => inspectEvidence(directory, gitCommit);
  const draft = draftLaunchDecision(directory, read());
  assert.ok(!draft.checks.includes("budget-delivery"));
  const file = join(directory, draft.fileName);
  const owner = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(owner.project, project);
  assert.equal(owner.acceptanceSha256, read().acceptanceSha256);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.throws(() => draftLaunchDecision(directory, read()), { code: "EEXIST" });

  const checks = {
    monitoringPolicies: { status: "observed", withEnabledChannel: 3, verifiedChecks: ["timeout-alert", "model-rejection-alert", "server-error-alert"] },
    monitoringChannels: { status: "observed", enabled: 1 },
    firestoreTtl: { status: "observed", activeFields: 1 },
    storageLifecycle: { status: "observed", deleteRules: 1, softDeleteSeconds: 604800 },
  };
  const deps = { verifyRelease: async sha => ({ status: "ready", gitCommit: sha }), readOperations: async () => ({ project, checks }),
    now: Date.parse("2026-12-01T00:00:00.000Z") };
  const launch = (overrides = {}) => inspectLaunchReadiness(directory, read(), { ...deps, ...overrides });
  const pending = await launch();
  assert.ok(pending.blockers.includes("pending-human-review") && pending.blockers.includes("cohort-approval-pending"));
  for (const report of reports) completeReview(directory, report);
  const evidenceOnly = read();
  assert.equal(evidenceOnly.evidenceReady, true);
  assert.equal((await launch()).status, "blocked");

  const approval = { decision: "approved", reference: "OPS-022", decidedAt: "2026-11-30T21:00:00.000Z" };
  const approved = { ...owner, checks: Object.fromEntries(draft.checks.map(name => [name, approval])) };
  writePrivateJson(file, approved);
  assert.deepEqual(await launch(), { status: "ready", release: "verified", operations: "observed", decision: "approved", blockers: [] });
  writePrivateJson(file, { ...approved, checks: { ...approved.checks, "budget-delivery": { ...approval, decision: "blocked" } } });
  const withoutBillingAccess = await launch({
    readOperations: async () => ({ project, checks: { ...checks, billing: { status: "unreadable", httpStatus: 403 } } }),
  });
  assert.equal(withoutBillingAccess.status, "ready");
  assert.deepEqual(withoutBillingAccess.blockers, []);
  const unhealthy = await launch({
    verifyRelease: async () => ({ status: "ready", gitCommit: "b".repeat(40) }),
    readOperations: async () => ({ project, checks: {
      ...checks,
      monitoringPolicies: { status: "observed", withEnabledChannel: 3, verifiedChecks: ["timeout-alert", "server-error-alert"] },
      storageLifecycle: { status: "missing" },
    } }),
  });
  assert.deepEqual(unhealthy.blockers, ["closed-release-unverified", "monitoring-unverified", "retention-unverified"]);
  const wrongProject = await launch({ readOperations: async () => ({ project: "other-test-project", checks }) });
  assert.deepEqual(wrongProject.blockers, ["operations-unreadable"]);
  const readFailure = await launch({ verifyRelease: async () => { throw new Error("non-public service detail"); } });
  assert.deepEqual(readFailure.blockers, ["closed-release-unverified"]);
  assert.ok(!JSON.stringify(readFailure).includes("non-public"));

  writePrivateJson(file, { ...approved, checks: { ...approved.checks, "cohort-approval": { ...approval, decision: "blocked" } } });
  assert.deepEqual((await launch()).blockers, ["cohort-approval-blocked"]);
  for (const tampered of [
    { ...approved, project: "other-test-project" }, { ...approved, gitCommit: "1".repeat(40) },
    { ...approved, acceptanceSha256: "2".repeat(64) }, { ...approved, unrecognized: true },
    { ...approved, checks: { ...approved.checks, "cohort-approval": { ...approval, decidedAt: "2026-12-02T00:00:00.000Z" } } },
  ]) {
    writePrivateJson(file, tampered);
    assert.deepEqual((await launch()).blockers, ["launch-decision-invalid"]);
  }
  const invalid = await inspectLaunchReadiness(directory, inspectEvidence(directory, "f".repeat(40)), {
    verifyRelease: () => assert.fail("unexpected release verification"),
    readOperations: () => assert.fail("unexpected cloud inventory"),
  });
  assert.equal(invalid.release, "skipped");
  assert.deepEqual(invalid.blockers, ["invalid-evidence"]);
  const strict = checkEvidenceCli(directory, "--expected-commit", "f".repeat(40), "--launch");
  assert.equal(strict.exitCode, 1);
  assert.equal(strict.output.launch.status, "blocked");
});

test("Markdown verifies saved language, aggregate, unit, physical lines and worksheet", async () => {
  for (const [format, locale, headline, metrics, findings, sources, fileLine] of [
    ["csv", "tr", "Analiz raporu", "Rapor metrikleri", "Bulgular", "Kaynaklar", "Dosya satırı"],
    ["xlsx", "en", "Analysis report", "Report metrics", "Findings", "Sources", "File line"],
  ]) {
    const input = await fixture(format);
    const label = "Total selected measure";
    const scope = input.selection.sheet ? "` " + input.selection.sheet + " ` · " : "";
    const prefix = "` " + input.name + " ` · " + scope + fileLine + " ";
    const markdown = [
      "# " + headline, "", "## " + metrics, "",
      "- ` " + label + " ` · " + input.total + " · ` " + input.selection.unit + " ` (1)",
      "", "## " + findings, "", "## " + sources, "", "1. " + prefix + "2–" + (input.rows + 1), "",
    ].join("\n");
    const assertReport = value => assertSyntheticMarkdown(value, input, locale, label);
    assert.doesNotThrow(() => assertReport(markdown));
    assert.throws(() => assertReport(markdown.replace(headline, "Other language")), /language/);
    assert.throws(() => assertReport(markdown.replace(input.selection.unit, "GBP")), /aggregate or unit/);
    assert.throws(() => assertReport(markdown.replace(input.total, 999)), /aggregate or unit/);
    assert.throws(() => assertReport(markdown.replace(input.name, "other.csv")), /file or worksheet/);
    assert.throws(() => assertReport(markdown.replace("2–", "1–")), /physical source row/);
    assert.throws(() => assertReport(markdown.replace("2–", "3–")), /coverage/);
    assert.throws(() => assertReport(markdown + "2. " + prefix + "2–" + (input.rows + 1)), /repeated/);
    if (format === "xlsx") assert.throws(() => assertReport(markdown.replace("Services", "Out of scope")), /worksheet/);
  }
});

test("usageRecord preserves bounded validationReason and validationField on failed runs and drops arbitrary strings", () => {
  const withReason = usageRecord({
    runId: "r-1",
    locale: "es",
    format: "xlsx",
    passed: false,
    failure: "validation",
    job: { model: "gemini-3.8-flash", durationMs: 1200, pythonMs: 200, modelMs: 900, validationReason: "translated-worksheet", validationField: "findings" },
  });
  assert.equal(withReason.error, "validation");
  assert.equal(withReason.validationReason, "translated-worksheet");
  assert.equal(withReason.validationField, "findings");

  const withUnsafe = usageRecord({
    runId: "r-2",
    locale: "es",
    format: "xlsx",
    passed: false,
    failure: "validation",
    job: { model: "gemini-3.8-flash", durationMs: 1200, pythonMs: 200, modelMs: 900, validationReason: "raw prose leak", validationField: "Team B raw text" },
  });
  assert.equal(withUnsafe.validationReason, undefined);
  assert.equal(withUnsafe.validationField, undefined);
});
