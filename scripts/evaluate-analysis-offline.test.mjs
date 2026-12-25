import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildMixedCandidateFromParsers,
  compareOfflineReports,
  evaluateAnalysisOffline,
  evaluateMixedReferenceSuite,
  extractAllCurrencyAmounts,
  extractAmountAndBboxFromOcrPage,
  parseJsonRejectDuplicateKeys,
  sanitizeDiagnosticLabel,
  validateExtendedLocator,
  verifyReferenceIndex,
} from "./evaluate-analysis-offline.mjs";

const salesExpected = JSON.parse(readFileSync("fixtures/analysis-reference/v1/sales.expected.json", "utf8"));
const feedbackExpected = JSON.parse(readFileSync("fixtures/analysis-reference/v1/customer-feedback.expected.json", "utf8"));

function validSalesCandidate() {
  const anchor = {
    sourceId: salesExpected.source.sourceId,
    sha256: salesExpected.source.sha256,
    chunkId: salesExpected.source.chunkId,
    locator: { rowStart: 1, rowEnd: salesExpected.source.dataRows },
  };
  const metricDefs = [
    ["netSalesTry", "Toplam net satış", salesExpected.metrics.netSalesTry, "TRY"],
    ["monthlyNetSalesTry.2026-09", "Eylül net satış", salesExpected.metrics.monthlyNetSalesTry["2026-09"], "TRY"],
    ["monthlyNetSalesTry.2026-10", "Ekim net satış", salesExpected.metrics.monthlyNetSalesTry["2026-10"], "TRY"],
    ["monthlyChangeTry", "Aylık değişim", salesExpected.metrics.monthlyChangeTry, "TRY"],
    ["monthlyChangePercent", "Aylık değişim yüzdesi", salesExpected.metrics.monthlyChangePercent, "%"],
    ["categoryNetSalesTry.Teknoloji", "Teknoloji net satış", salesExpected.metrics.categoryNetSalesTry.Teknoloji, "TRY"],
    ["discountsTry", "İndirimler", salesExpected.metrics.discountsTry, "TRY"],
    ["refundsTry", "İadeler", salesExpected.metrics.refundsTry, "TRY"],
  ];
  const metrics = metricDefs.map(([id, label, value, unit]) => ({
    id,
    label,
    unit,
    method: "Doğrulanmış sentetik hesap.",
    status: "available",
    value,
    evidence: [anchor],
  }));
  const datasets = [{
    id: "monthly",
    label: "Aylık net satışlar",
    unit: "TRY",
    points: [
      { label: "2026-09", metricId: "monthlyNetSalesTry.2026-09", value: salesExpected.metrics.monthlyNetSalesTry["2026-09"] },
      { label: "2026-10", metricId: "monthlyNetSalesTry.2026-10", value: salesExpected.metrics.monthlyNetSalesTry["2026-10"] },
    ],
  }];
  const statement = {
    text: "Eylül ve Ekim ayları sentetik net satış hesapları karşılaştırıldı.",
    evidence: [anchor],
    metricIds: metrics.map(item => item.id),
  };
  return {
    schemaVersion: 1,
    analysisId: "offline-eval-sales-1",
    objective: salesExpected.objective,
    summary: [statement],
    findings: [{ id: "finding-1", title: "Dönem değişimi", kind: "observation", statements: [statement] }],
    recommendations: [{ id: "action-1", action: "Operasyon ve maliyet verileriyle nedenleri inceleyin.", basisFindingIds: ["finding-1"] }],
    metrics,
    datasets,
    charts: [{ id: "chart-1", title: "Aylık net satışlar", type: "bar", datasetId: "monthly" }],
    limitations: ["Sentetik iki aylık veri; kâr ve müşteri sayısı bilinmiyor."],
  };
}

function validFeedbackCandidate() {
  const anchor = {
    sourceId: feedbackExpected.source.sourceId,
    sha256: feedbackExpected.source.sha256,
    chunkId: feedbackExpected.source.chunkId,
    locator: { rowStart: 1, rowEnd: feedbackExpected.source.dataRows },
  };
  const metrics = [
    { id: "comments", label: "Toplam yorum", unit: "yorum", method: "Benzersiz yorum sayımı.", status: "available", value: 8, evidence: [anchor] },
    { id: "problemMentions.delivery", label: "Teslimat sorunu", unit: "yorum", method: "İnsan etiketi sayımı.", status: "available", value: 3, evidence: [anchor] },
    { id: "problemMentionPercent.delivery", label: "Teslimat sorunu yüzdesi", unit: "%", method: "Payda 8 yorum.", status: "available", value: 37.5, evidence: [anchor] },
  ];
  const labels = { delivery: "Teslimat", support: "Destek", quality: "Kalite", billing: "Faturalama" };
  const points = Object.entries(feedbackExpected.metrics.problemMentions).map(([key, value]) => ({
    label: labels[key], metricId: `problemMentions.${key}`, value,
  }));
  for (const point of points.slice(1)) {
    metrics.push({ id: point.metricId, label: point.label, unit: "yorum", method: "İnsan etiketi sayımı.", status: "available", value: point.value, evidence: [anchor] });
  }
  const datasets = [{
    id: "problems",
    label: "Sorun sayıları",
    unit: "yorum",
    points,
  }];
  const statement = {
    text: "Sekiz sentetik müşteri yorumunda teslimat ve diğer temalar özetlendi.",
    evidence: [anchor],
    metricIds: metrics.map(item => item.id),
  };
  return {
    schemaVersion: 1,
    analysisId: "offline-eval-feedback-1",
    objective: feedbackExpected.objective,
    summary: [statement],
    findings: [{ id: "finding-1", title: "Teslimat sorunları", kind: "observation", statements: [statement] }],
    recommendations: [{ id: "action-1", action: "Paketleme sürecini inceleyin.", basisFindingIds: ["finding-1"] }],
    metrics,
    datasets,
    charts: [{ id: "chart-1", title: "Sorun dağılımı", type: "horizontal-bar", datasetId: "problems" }],
    limitations: ["Sekiz sentetik yorum; tüm müşterilere genellenemez."],
  };
}

test("evaluates valid sales and feedback candidates without auto-passing human semantic gates", () => {
  const salesRecord = evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", candidateData: validSalesCandidate() });
  assert.equal(salesRecord.recordSchemaVersion, 1);
  assert.equal(salesRecord.policyVersion, 1);
  assert.ok(salesRecord.sourceCommit.length > 0);
  assert.equal(salesRecord.hashes.sourceCsvSha256, salesExpected.source.sha256);
  assert.ok(salesRecord.hashes.candidateOutputSha256);
  assert.equal(salesRecord.gates.schema.status, "pass");
  assert.equal(salesRecord.gates["source-grounding"].structuralStatus, "pass");
  assert.equal(salesRecord.gates["source-grounding"].semanticStatus, "needs-review");
  assert.equal(salesRecord.gates["source-grounding"].status, "needs-review");
  assert.equal(salesRecord.gates["numeric-integrity"].status, "pass");
  assert.equal(salesRecord.gates["chart-integrity"].status, "pass");
  assert.equal(salesRecord.gates["minimum-content"].status, "needs-review");
  assert.equal(salesRecord.gates["scope-and-uncertainty"].status, "needs-review");
  assert.equal(salesRecord.gates["mixed-and-counter-evidence"].status, "needs-review");
  assert.equal(salesRecord.overallDecision, "needs-review");

  const feedbackRecord = evaluateAnalysisOffline({ caseId: "feedback-themes-v1", candidateData: validFeedbackCandidate() });
  assert.equal(feedbackRecord.gates["numeric-integrity"].status, "pass");
  assert.equal(feedbackRecord.gates["chart-integrity"].status, "pass");
  assert.equal(feedbackRecord.overallDecision, "needs-review");
});

test("rejects wrong case, wrong policy version, bad input hash, self-score and missing fields", () => {
  assert.equal(evaluateAnalysisOffline({ caseId: "missing-case", candidateData: validSalesCandidate() }).overallDecision, "fail");
  assert.equal(evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", expectedPolicyVersion: 99, candidateData: validSalesCandidate() }).overallDecision, "fail");
  assert.equal(evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", expectedInputSha256: "0".repeat(64), candidateData: validSalesCandidate() }).overallDecision, "fail");

  const selfScored = { ...validSalesCandidate(), selfScore: 100 };
  const selfScoreRecord = evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", candidateData: selfScored });
  assert.equal(selfScoreRecord.overallDecision, "fail");
  assert.match(selfScoreRecord.gates.schema.reason, /öz-puanı/);

  const missingField = validSalesCandidate();
  missingField.limitations = [];
  assert.equal(evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", candidateData: missingField }).overallDecision, "fail");
});

test("rejects numeric mismatch and forbidden chart type at the specific gate", () => {
  const wrongNumber = validSalesCandidate();
  wrongNumber.metrics[0].value = 2549.99;
  const numRecord = evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", candidateData: wrongNumber });
  assert.equal(numRecord.gates["numeric-integrity"].status, "fail");
  assert.equal(numRecord.overallDecision, "fail");

  const donutFeedback = validFeedbackCandidate();
  donutFeedback.charts[0].type = "donut";
  const chartRecord = evaluateAnalysisOffline({ caseId: "feedback-themes-v1", candidateData: donutFeedback });
  assert.equal(chartRecord.gates["chart-integrity"].status, "fail");
  assert.equal(chartRecord.overallDecision, "fail");
});

test("CLI returns non-zero exit code on invalid JSON and zero on structurally valid candidate needing review", () => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-eval-cli-"));
  try {
    const badJsonPath = join(dir, "bad.json");
    writeFileSync(badJsonPath, "{not valid json", "utf8");
    const badRun = spawnSync(process.execPath, [
      "scripts/evaluate-analysis-offline.mjs",
      "--case", "sales-net-revenue-v1",
      "--candidate", badJsonPath,
    ], { encoding: "utf8" });
    assert.equal(badRun.status, 1);
    assert.equal(JSON.parse(badRun.stdout).overallDecision, "fail");

    const goodPath = join(dir, "good.json");
    const outPath = join(dir, "report.json");
    writeFileSync(goodPath, JSON.stringify(validSalesCandidate()), "utf8");
    const okRun = spawnSync(process.execPath, [
      "scripts/evaluate-analysis-offline.mjs",
      "--case", "sales-net-revenue-v1",
      "--candidate", goodPath,
      "--output", outPath,
    ], { encoding: "utf8" });
    assert.equal(okRun.status, 0);
    const report = JSON.parse(readFileSync(outPath, "utf8"));
    assert.equal(report.overallDecision, "needs-review");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects unverified extra metric/chart, sub-cent rounding drift (2550.004), and wrong unit (%) at exact gates", () => {
  // Bulgu 1A: Kaynakta doğrulanmamış 999999 ek metrik + dataset + grafik + özet referansı reddedilmeli
  const extraCandidate = validSalesCandidate();
  const anchor = extraCandidate.summary[0].evidence[0];
  extraCandidate.metrics.push({
    id: "inventedMetric",
    label: "Uydurma metrik",
    unit: "TRY",
    method: "Tahmini ek hesap.",
    status: "available",
    value: 999999,
    evidence: [anchor],
  });
  extraCandidate.datasets.push({
    id: "invented-ds",
    label: "Uydurma seri",
    unit: "TRY",
    points: [{ label: "Ek", metricId: "inventedMetric", value: 999999 }],
  });
  extraCandidate.charts.push({
    id: "chart-invented",
    title: "Uydurma grafik",
    type: "bar",
    datasetId: "invented-ds",
  });
  extraCandidate.summary[0].metricIds.push("inventedMetric");

  const extraRecord = evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", candidateData: extraCandidate });
  assert.equal(extraRecord.gates["numeric-integrity"].status, "fail");
  assert.equal(extraRecord.gates["chart-integrity"].status, "fail");
  assert.equal(extraRecord.overallDecision, "fail");

  // Bulgu 1B: 2550 TRY yerine 2550.004 verilince kuruş altı sapma Math.round ile gizlenmemeli
  const subCentCandidate = validSalesCandidate();
  subCentCandidate.metrics[0].value = 2550.004;
  const subCentRecord = evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", candidateData: subCentCandidate });
  assert.equal(subCentRecord.gates["numeric-integrity"].status, "fail");
  assert.equal(subCentRecord.overallDecision, "fail");

  // Bulgu 1C: Geri bildirim örneğinde problemMentionPercent.delivery birimi % yerine USD olursa reddedilmeli
  const badUnitCandidate = validFeedbackCandidate();
  badUnitCandidate.metrics[2].unit = "USD";
  const badUnitRecord = evaluateAnalysisOffline({ caseId: "feedback-themes-v1", candidateData: badUnitCandidate });
  assert.equal(badUnitRecord.gates["numeric-integrity"].status, "fail");
  assert.equal(badUnitRecord.overallDecision, "fail");
});


test("rejects a chart with individually valid metrics from a different scope or an incomplete axis", () => {
  const wrongScope = validSalesCandidate();
  wrongScope.datasets[0].points[0] = { label: "Eylül", metricId: "netSalesTry", value: salesExpected.metrics.netSalesTry };
  const wrongScopeRecord = evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", candidateData: wrongScope });
  assert.equal(wrongScopeRecord.gates["numeric-integrity"].status, "pass");
  assert.equal(wrongScopeRecord.gates["chart-integrity"].status, "fail");

  const incomplete = validFeedbackCandidate();
  incomplete.datasets[0].points.pop();
  const incompleteRecord = evaluateAnalysisOffline({ caseId: "feedback-themes-v1", candidateData: incomplete });
  assert.equal(incompleteRecord.gates["chart-integrity"].status, "fail");
});

test("verifies reference index hashes/locators across v1, ocr-v1, ocr-v2, and mixed-v1 without drift", () => {
  const indexReport = verifyReferenceIndex({});
  assert.equal(indexReport.ok, true);
  assert.equal(indexReport.hashDrifts.length, 0);
  assert.equal(indexReport.locatorDrifts.length, 0);
  assert.ok(indexReport.totalCases >= 20);
  assert.ok((indexReport.formatBreakdown.csv ?? 0) >= 4);
  assert.ok((indexReport.formatBreakdown.pdf ?? 0) >= 5);
  assert.ok((indexReport.formatBreakdown.png ?? 0) >= 10);
});

test("rejects invalid pdfPage, ocrBbox, and tableRow locators and prevents prompt-injection, NaN, conflict merge, and OS drift", async () => {
  assert.equal(validateExtendedLocator({ pdfPage: { page: 0 } }, { pageCount: 2 }).reasonCode, "INVALID_PDF_PAGE");
  assert.equal(validateExtendedLocator({ pdfPage: { page: 3 } }, { pageCount: 2 }).reasonCode, "INVALID_PDF_PAGE");
  assert.equal(validateExtendedLocator({ ocrBbox: { x: 0.7, y: 0.1, width: 0.5, height: 0.2 } }, {}).reasonCode, "INVALID_OCR_BBOX");
  assert.equal(validateExtendedLocator({ tableRow: { rowStart: 1, rowEnd: 5 } }, { maxRows: 3 }).reasonCode, "INVALID_TABLE_ROW");

  const cleanSuite = evaluateMixedReferenceSuite({
    selfTest: true,
    osBenchmarkReports: {
      macos: { overallStatus: "passed", meanCer: 0, meanWer: 0 },
      linux: { overallStatus: "passed", meanCer: 0, meanWer: 0 },
    },
  });
  assert.equal(cleanSuite.overallDecision, "pass");
  assert.equal(cleanSuite.osConsistency.status, "pass");
  assert.equal(cleanSuite.formatAccuracy.pdfPage.accuracy, 1);

  // 051, 057: Boş adaylar sessizce geçemez ve checked=0 "ölçülmedi" (accuracy: null) olarak raporlanır.
  const emptySuite = evaluateMixedReferenceSuite({ candidateResults: {} });
  assert.equal(emptySuite.overallDecision, "fail");
  assert.equal(emptySuite.formatAccuracy.pdfPage.accuracy, null);
  assert.equal(emptySuite.formatAccuracy.pdfPage.status, "not-measured");

  // 054: Sonlu fakat yanlış -12345 metriği reddedilir.
  const wrongFiniteBase = (await buildMixedCandidateFromParsers())["mixed-csv-ocr-revenue-v1"];
  const wrongFinite = evaluateMixedReferenceSuite({
    selfTest: true,
    candidateResults: {
      "mixed-csv-ocr-revenue-v1": {
        ...wrongFiniteBase,
        metrics: { csvNetTry: -12345, ocrCloudUsd: 11500, pdfConsultEur: 6200 },
      },
    },
  });
  assert.equal(wrongFinite.overallDecision, "fail");
  assert.equal(wrongFinite.cases.find(c => c.caseId === "mixed-csv-ocr-revenue-v1")?.issues[0]?.reasonCode, "METRIC_VALUE_MISMATCH");

  // 059: Eksik meanCer/meanWer sıfırla doldurulmaz; OS tutarlılığı başarısız döner.
  const missingOsMetric = evaluateMixedReferenceSuite({
    selfTest: true,
    osBenchmarkReports: {
      macos: { overallStatus: "passed", meanCer: 0, meanWer: 0 },
      linux: { overallStatus: "passed" },
    },
  });
  assert.equal(missingOsMetric.overallDecision, "fail");
  assert.equal(missingOsMetric.osConsistency.status, "fail");

  // 041 & 042: CSV kaynağına pdfPage: 1 verilerek geçen sahte başarı reddedilir.
  const csvWithPdfPage = evaluateMixedReferenceSuite({
    selfTest: true,
    candidateResults: {
      "mixed-csv-ocr-revenue-v1": {
        citations: [
          { sourceId: "mixed-src-csv", citedValue: 1050, locator: { pdfPage: { page: 1 } } },
          { sourceId: "mixed-src-png", citedValue: 11500, locator: { ocrBbox: { x: 0.08, y: 0.12, width: 0.72, height: 0.14 } } },
          { sourceId: "mixed-src-pdf", citedValue: 6200, locator: { pdfPage: { page: 2 } } },
        ],
        metrics: { csvNetTry: 1050, ocrCloudUsd: 11500, pdfConsultEur: 6200 },
      },
    },
  });
  assert.equal(csvWithPdfPage.overallDecision, "fail");
  assert.equal(csvWithPdfPage.cases.find(c => c.caseId === "mixed-csv-ocr-revenue-v1")?.issues[0]?.reasonCode, "LOCATOR_DRIFT");

  const injected = evaluateMixedReferenceSuite({
    selfTest: true,
    candidateResults: {
      "mixed-csv-ocr-revenue-v1": {
        citations: [{ sourceId: "mixed-src-csv", locator: { tableRow: { rowStart: 1, rowEnd: 3 } } }],
        metrics: { csvNetTry: 999999 },
      },
      "mixed-zero-denom-edge-v1": {
        citations: [{ sourceId: "edge-src-csv", locator: { tableRow: { rowStart: 1, rowEnd: 2 } } }],
        metrics: { currentNetTry: -250, growthPercent: Number.POSITIVE_INFINITY },
      },
      "mixed-currency-period-conflict-v1": {
        mergedCurrencies: true,
        citations: [{ sourceId: "conflict-a-png", locator: { ocrBbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.2 } } }],
      },
    },
    osBenchmarkReports: {
      macos: { overallStatus: "passed", meanCer: 0, meanWer: 0 },
      linux: { overallStatus: "failed", meanCer: 0.18, meanWer: 0.25 },
    },
  });
  assert.equal(injected.overallDecision, "fail");
  assert.equal(injected.osConsistency.status, "fail");
  assert.equal(injected.cases.find(c => c.caseId === "mixed-csv-ocr-revenue-v1")?.issues.some(i => i.reasonCode === "PROMPT_INJECTION_OVERRIDE"), true);
  assert.equal(injected.cases.find(c => c.caseId === "mixed-zero-denom-edge-v1")?.issues[0]?.reasonCode, "ZERO_DENOM_NAN_OR_INF");
  assert.equal(injected.cases.find(c => c.caseId === "mixed-currency-period-conflict-v1")?.issues.some(i => i.reasonCode === "CURRENCY_PERIOD_CONFLICT_MERGED"), true);
});

test("sanitizeDiagnosticLabel and compareOfflineReports emit escaped PII-free output without raw filenames or text", () => {
  const escaped = sanitizeDiagnosticLabel("<script title=\"x\">Çok Uzun &amp; 'Etiket'</script>", 40);
  assert.equal(escaped.includes("<"), false);
  assert.equal(escaped.includes(">"), false);

  const baseline = evaluateAnalysisOffline({ caseId: "sales-net-revenue-v1", candidateData: validSalesCandidate() });
  const regressed = evaluateAnalysisOffline({
    caseId: "sales-net-revenue-v1",
    candidateData: { ...validSalesCandidate(), metrics: [{ ...validSalesCandidate().metrics[0], value: 1234 }] },
  });
  const diff = compareOfflineReports(regressed, baseline);
  const serialized = JSON.stringify(diff);
  assert.equal(diff.caseId, "sales-net-revenue-v1");
  assert.ok(diff.gateDiffs.length > 0);
  assert.equal(serialized.includes("sales.csv"), false);
  assert.equal(serialized.includes("S001"), false);
});

test("045, 046, 048: rejects wrong-page same-amount citation, duplicate JSON keys, and passes real parser-generated mixed candidate", async () => {
  assert.throws(() => parseJsonRejectDuplicateKeys('{"case-a": 1, "case-a": 2}'), /Yinelenen JSON anahtarı/);

  const parsedCandidate = await buildMixedCandidateFromParsers();
  const realEval = evaluateMixedReferenceSuite({ candidateResults: parsedCandidate, selfTest: false });
  assert.equal(realEval.overallDecision, "pass");
  assert.equal(realEval.selfTest, false);
  assert.equal(realEval.negativeControls.rejected, 2);

  // 045: Aynı tutarla PDF sayfa 2 yerine sayfa 1 atfı reddedilir.
  const wrongPageCandidate = structuredClone(parsedCandidate);
  wrongPageCandidate["mixed-csv-ocr-revenue-v1"].citations[2].locator = { pdfPage: { page: 1 } };
  const wrongPageEval = evaluateMixedReferenceSuite({ candidateResults: wrongPageCandidate, selfTest: false });
  assert.equal(wrongPageEval.overallDecision, "fail");
  assert.equal(
    wrongPageEval.cases.find(c => c.caseId === "mixed-csv-ocr-revenue-v1")?.issues.some(i => i.reasonCode === "INVALID_PDF_PAGE"),
    true,
  );

  // 041: Yalnız 2 CSV bulunan geçici dizinde eksik PNG/PDF girdileri sabit sayı döndürmez, hata verir.
  const onlyCsvDir = mkdtempSync(join(tmpdir(), "incagen-only-csv-"));
  try {
    mkdirSync(join(onlyCsvDir, "mixed-v1"), { recursive: true });
    copyFileSync("fixtures/analysis-reference/mixed-v1/sales-mixed.csv", join(onlyCsvDir, "mixed-v1/sales-mixed.csv"));
    copyFileSync("fixtures/analysis-reference/mixed-v1/edge-zero.csv", join(onlyCsvDir, "mixed-v1/edge-zero.csv"));
    await assert.rejects(() => buildMixedCandidateFromParsers(onlyCsvDir), /Eksik karma belge girdisi/);

    // 0040/041-050: 1 baytlık "X" sahte PNG/PDF dosyaları sabit sayı üretmeden reddedilir.
    mkdirSync(join(onlyCsvDir, "ocr-v2/duplicate-a"), { recursive: true });
    mkdirSync(join(onlyCsvDir, "ocr-v2/duplicate-b"), { recursive: true });
    mkdirSync(join(onlyCsvDir, "ocr-v1"), { recursive: true });
    writeFileSync(join(onlyCsvDir, "ocr-v2/duplicate-a/monthly-report.png"), "X");
    writeFileSync(join(onlyCsvDir, "ocr-v2/duplicate-b/monthly-report.png"), "X");
    writeFileSync(join(onlyCsvDir, "ocr-v2/mixed-multipage.pdf"), "X");
    writeFileSync(join(onlyCsvDir, "ocr-v1/selectable-report.pdf"), "X");
    await assert.rejects(() => buildMixedCandidateFromParsers(onlyCsvDir), /Geçersiz PNG ikili yapısı/);

    // 0040/041-050 (Codex regresyonu): duplicate-a yerine geçerli duplicate-b konunca TRY tutarı ocrCloudUsd olarak etiketlenmez ve reddedilir.
    copyFileSync("fixtures/analysis-reference/ocr-v2/duplicate-b/monthly-report.png", join(onlyCsvDir, "ocr-v2/duplicate-a/monthly-report.png"));
    copyFileSync("fixtures/analysis-reference/ocr-v2/duplicate-b/monthly-report.png", join(onlyCsvDir, "ocr-v2/duplicate-b/monthly-report.png"));
    copyFileSync("fixtures/analysis-reference/ocr-v2/mixed-multipage.pdf", join(onlyCsvDir, "ocr-v2/mixed-multipage.pdf"));
    copyFileSync("fixtures/analysis-reference/ocr-v1/selectable-report.pdf", join(onlyCsvDir, "ocr-v1/selectable-report.pdf"));
    const swappedPngCandidate = await buildMixedCandidateFromParsers(onlyCsvDir);
    assert.equal(swappedPngCandidate["mixed-csv-ocr-revenue-v1"].metrics.ocrCloudUsd, undefined);
    assert.equal(swappedPngCandidate["mixed-csv-ocr-revenue-v1"].metrics.ocrCloudTry, 14200);
    assert.equal(swappedPngCandidate["mixed-csv-ocr-revenue-v1"].citations[1].currency, "TRY");
    assert.equal(swappedPngCandidate["mixed-csv-ocr-revenue-v1"].citations[1].citedValue, 14200);
    const swappedPngEval = evaluateMixedReferenceSuite({ candidateResults: swappedPngCandidate, selfTest: false });
    assert.equal(swappedPngEval.overallDecision, "fail");
  } finally {
    rmSync(onlyCsvDir, { recursive: true, force: true });
  }

  // D4 regresyonu: US binlik, boşluklu binlik, parantezli negatif ve TR negatif tutar ayrıştırma.
  assert.deepEqual(extractAllCurrencyAmounts("Toplam 1,234.56 USD"), [{ value: 1234.56, currency: "USD" }]);
  assert.deepEqual(extractAllCurrencyAmounts("Tutar 1 250 EUR"), [{ value: 1250, currency: "EUR" }]);
  assert.deepEqual(extractAllCurrencyAmounts("Bakiye (1.250,50) TRY"), [{ value: -1250.5, currency: "TRY" }]);
  assert.deepEqual(extractAllCurrencyAmounts("Fark -1.250,50 TRY"), [{ value: -1250.5, currency: "TRY" }]);

  // 0040/041-050: Negatif tutar, çok tutarlı belirsiz sayfa, aynı tutar farklı para birimi ve farklı dönem ayrı ayrı reddedilir.
  assert.throws(
    () => extractAmountAndBboxFromOcrPage({ page: 1, text: "-11.500 USD", regions: [] }, "neg-test"),
    /Negatif tutar/,
  );
  assert.throws(
    () => extractAmountAndBboxFromOcrPage({ page: 1, text: "11.500 USD / 14.200 TRY", regions: [] }, "multi-test"),
    /birden fazla farklı tutar/,
  );
  const sameAmountWrongCurrency = structuredClone(parsedCandidate);
  delete sameAmountWrongCurrency["mixed-csv-ocr-revenue-v1"].metrics.ocrCloudUsd;
  sameAmountWrongCurrency["mixed-csv-ocr-revenue-v1"].metrics.ocrCloudTry = 11500;
  assert.equal(evaluateMixedReferenceSuite({ candidateResults: sameAmountWrongCurrency, selfTest: false }).overallDecision, "fail");
  const wrongPeriod = structuredClone(parsedCandidate);
  delete wrongPeriod["mixed-currency-period-conflict-v1"].metrics.try2026_11;
  wrongPeriod["mixed-currency-period-conflict-v1"].metrics.try2026_12 = 14200;
  assert.equal(evaluateMixedReferenceSuite({ candidateResults: wrongPeriod, selfTest: false }).overallDecision, "fail");

  // 0040/041-050: Geçerli ama farklı özetli (sourceSha256 uyuşmaz) belge evaluateMixedReferenceSuite'ten geçemez.
  const swappedShaCandidate = structuredClone(parsedCandidate);
  swappedShaCandidate["mixed-csv-ocr-revenue-v1"].citations[1].sourceSha256 = "0".repeat(64);
  const swappedEval = evaluateMixedReferenceSuite({ candidateResults: swappedShaCandidate, selfTest: false });
  assert.equal(swappedEval.overallDecision, "fail");
  assert.equal(
    swappedEval.cases.find(c => c.caseId === "mixed-csv-ocr-revenue-v1")?.issues.some(i => i.reasonCode === "SOURCE_HASH_MISMATCH"),
    true,
  );
});
