import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  expectedAcceptanceCases,
  finalizeAcceptanceEvidence,
  fixture,
  usageRecord,
  writePendingHumanReviewFile,
  writeVerifiedReportFile,
} from "./accept-tabular-cloud.mjs";
import { DOSSIER_FILENAME, renderBetaReviewDossier } from "./render-beta-review-pack.mjs";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const COMMIT = "c".repeat(40);

// Resmi kabul yardımcılarını kullanarak doğrulanmış sentetik bir smoke kanıt klasörü oluşturur.
async function createSyntheticEvidenceDir() {
  const dir = mkdtempSync(join(tmpdir(), "incagen dossier's evidence-"));
  const spec = expectedAcceptanceCases("smoke")[0];
  const expected = await fixture("csv");
  const sourceSha = sha256(expected.bytes);
  const evidence = (rowStart, rowEnd) => [{ sourceId: "file-0", sha256: sourceSha, chunkId: "c1", locator: { rowStart, rowEnd } }];
  const allRows = [2, expected.rows + 1];
  const unit = expected.selection.unit;
  const points = expected.points.map(([label, value], index) => ({ metricId: `group-${index + 1}`, label, value }));
  const report = {
    schemaVersion: 1,
    analysisId: "00000000-0000-4000-8000-000000000001",
    objective: "Hizmet | gelirini <yıl>\r\niçin hesapla.",
    summary: [{ text: "Toplam tutar ve grup kırılımı kaynak satırlarından hesaplandı.", evidence: evidence(allRows[0], allRows[1]), metricIds: ["aggregate"] }],
    metrics: [
      { id: "rows", label: "Satırlar", value: expected.rows, unit: "count", method: "count", status: "available", evidence: evidence(allRows[0], allRows[1]) },
      { id: "aggregate", label: "Toplam", value: expected.total, unit, method: "sum", status: "available", evidence: evidence(allRows[0], allRows[1]) },
      ...points.map(point => ({
        id: point.metricId,
        label: point.label,
        value: point.value,
        unit,
        method: "sum",
        status: "available",
        evidence: expected.groupRows[point.label].map(row => ({ sourceId: "file-0", sha256: sourceSha, chunkId: "c1", locator: { rowStart: row, rowEnd: row } })),
      })),
    ],
    datasets: [{ id: "d1", label: "Gruplar", unit, points }],
    charts: [{ id: "ch1", title: "Gelir", type: "horizontal-bar", datasetId: "d1" }],
    findings: [{ id: "f1", kind: "observation", title: "Öne çıkan grup", statements: [{ text: "Grup kırılımı kaynak satırlarına bağlandı.", evidence: evidence(allRows[0], allRows[1]), metricIds: ["aggregate"] }] }],
    recommendations: [{ id: "r1", action: "Öne çıkan grubu izleyin.", basisFindingIds: ["f1"] }],
    limitations: [
      "Yalnız seçili tablo satırları kapsandı.",
      "Boş satırlar toplama dahil edilmedi.",
      "Diğer belgeler bu hesaba eklenmedi.",
      "Yorum yalnızca doğrulanmış hesaplara dayanır.",
    ],
  };

  const writtenReport = writeVerifiedReportFile(dir, "tr-csv-result.json", report);
  const writtenReview = writePendingHumanReviewFile(dir, "human-review-tr-csv.json", {
    reportId: report.analysisId,
    reportSha256: writtenReport.reportSha256,
    sourceSha256: sourceSha,
    locale: "tr",
    gitCommit: COMMIT,
  });
  const run = usageRecord({
    runId: "run-1",
    gitCommit: COMMIT,
    caseId: spec.caseId,
    locale: "tr",
    format: "csv",
    sourceSha256: sourceSha,
    reportFile: writtenReport.reportFile,
    reportSha256: writtenReport.reportSha256,
    job: {
      model: "gemini-3.8-flash",
      pythonMs: 2100,
      modelMs: 8400,
      durationMs: 11200,
      inputBytes: 640,
      usage: { promptTokens: 550, outputTokens: 310, totalTokens: 860 },
    },
    passed: true,
  });
  const finalized = finalizeAcceptanceEvidence({
    outputDirectory: dir,
    mode: "smoke",
    gitCommit: COMMIT,
    failure: undefined,
    results: [run],
    reports: [{
      runId: "run-1",
      gitCommit: COMMIT,
      caseId: spec.caseId,
      format: "csv",
      locale: "tr",
      sourceSha256: sourceSha,
      reportId: report.analysisId,
      reportFile: writtenReport.reportFile,
      reportSha256: writtenReport.reportSha256,
      humanReviewFile: writtenReview.humanReviewFile,
      status: "completed",
    }],
    cleanupStatus: "verified",
  });
  assert.equal(finalized.verification.verified, true, JSON.stringify(finalized.verification.errors));
  return { dir, expected };
}

test("renders a verified Markdown review dossier with metrics, narrative and review CLI command", async () => {
  const { dir, expected } = await createSyntheticEvidenceDir();
  try {
    const result = renderBetaReviewDossier({ input: dir, expectedCommit: COMMIT });
    assert.equal(result.status, "rendered");
    assert.equal(result.caseCount, 1);
    assert.equal(result.outputPath, join(dir, DOSSIER_FILENAME));
    const written = readFileSync(result.outputPath, "utf8");
    assert.ok(written.includes(COMMIT));
    assert.ok(written.includes(String(expected.total)));
    assert.ok(written.includes(`satır:2-${expected.rows + 1}`));
    assert.ok(written.includes("Hizmet \\| gelirini \\<yıl\\> için hesapla"));
    assert.ok(written.includes("npm run acceptance:review -- --input $'"));
    assert.ok(written.includes("incagen dossier\\'s evidence-"));
    chmodSync(result.outputPath, 0o644);
    renderBetaReviewDossier({ input: dir, expectedCommit: COMMIT });
    assert.equal(statSync(result.outputPath).mode & 0o777, 0o600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects commit mismatch and symlink output targets", async () => {
  const { dir } = await createSyntheticEvidenceDir();
  try {
    assert.throws(
      () => renderBetaReviewDossier({ input: dir, expectedCommit: "d".repeat(40) }),
      /doğrulanamadı/,
    );
    const external = join(dir, "outside.txt");
    writeFileSync(external, "keep");
    symlinkSync(external, join(dir, DOSSIER_FILENAME));
    assert.throws(
      () => renderBetaReviewDossier({ input: dir, expectedCommit: COMMIT }),
      /sembolik bağlantı/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
