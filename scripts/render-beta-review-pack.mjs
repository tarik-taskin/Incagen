#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { readEvidenceJson, verifyAcceptanceEvidence } from "./accept-tabular-cloud.mjs";
import { writePrivateText } from "./acceptance-resources.mjs";
import { summarizeSingleRun } from "./summarize-usage-acceptance.mjs";

const COMMIT_SHA = /^[a-f0-9]{40}$/;
export const DOSSIER_FILENAME = "human-review-dossier.md";

// Rapor metnini Markdown yapısı, HTML veya tablo ayıracı olarak yorumlatmaz.
function inlineText(value) {
  return String(value ?? "").replace(/[\r\n\t\u2028\u2029]+/g, " ").trim()
    .replace(/[\\`*_{}\[\]<>()#+.!|>&~-]/g, "\\$&");
}

// Bash komutundaki yolu tek bir bağımsız argüman olarak gösterir.
function shellArg(value) {
  return "$'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r/g, "\\r").replace(/\n/g, "\\n") + "'";
}

// Dayanak konumlarını okunabilir fiziksel satır / sayfa özetine çevirir.
function formatEvidenceList(evidence = []) {
  return evidence.map(item => {
    const loc = item.locator ?? {};
    const parts = [];
    if (loc.sheet) parts.push(`sayfa:${inlineText(loc.sheet)}`);
    if (loc.rowStart !== undefined && loc.rowEnd !== undefined) {
      parts.push(loc.rowStart === loc.rowEnd ? `satır:${loc.rowStart}` : `satır:${loc.rowStart}-${loc.rowEnd}`);
    }
    const source = inlineText(item.sourceId);
    return parts.length ? `${source} (${parts.join(", ")})` : source;
  }).join("; ");
}

// Doğrulanmış kabul klasöründeki raporları tek bir Türkçe insan incelemesi dosyasına dönüştürür.
export function renderBetaReviewDossier({ input, expectedCommit, write = true }) {
  assert.ok(typeof input === "string" && input.trim().length > 0, "Kanıt dizini (--input) gereklidir.");
  assert.ok(typeof expectedCommit === "string" && COMMIT_SHA.test(expectedCommit), "Tam 40 karakterlik Git SHA (--expected-commit) gereklidir.");
  const root = resolve(input);
  assert.ok(lstatSync(root).isDirectory(), "Kanıt dizini normal bir dizin olmalıdır.");

  const evidence = verifyAcceptanceEvidence(root, { expectedCommit });
  assert.ok(evidence.verified, "Koşu kanıtı beklenen revizyon için doğrulanamadı.");
  assert.ok(evidence.verifiedReports.length > 0, "İnceleme dosyası üretmek için en az bir doğrulanmış rapor gereklidir.");

  const lines = [
    "# Incagen — Canlı Tablo Kabulü İnsan İncelemesi Dosyası",
    "",
    `- **Commit SHA:** \`${evidence.gitCommit}\``,
    `- **Kabul Modu / Rota:** \`${evidence.mode}\` / \`${evidence.route ?? "default"}\``,
    `- **Kabul Manifest SHA-256:** \`${evidence.acceptanceSha256}\``,
    `- **Rapor Sayısı:** ${evidence.verifiedReports.length}`,
    "",
    "> Bu dosya yalnızca inceleme kolaylığı için üretilmiştir; tek başına insan onayı yerine geçmez. Her vaka için ilgili `human-review-*.draft.json` dosyasını doldurup aşağıdaki `npm run acceptance:review` komutuyla kaydedin.",
    "",
    "## Hızlı Özet Tablosu",
    "",
    "| # | Dil | Format | Durum | Hesaplama (ms) | Model (ms) | Toplam (ms) | Token | Rapor Dosyası |",
    "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |",
  ];

  const cases = [];
  for (const [index, entry] of evidence.verifiedReports.entries()) {
    const review = evidence.reviews.find(item => item.caseId === entry.caseId);
    const run = evidence.runs.find(item => item.caseId === entry.caseId);
    const usage = run ? summarizeSingleRun(run) : null;
    const { bytes, value: report } = readEvidenceJson(root, entry.reportFile, `Rapor (${entry.caseId})`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), entry.reportSha256, "Rapor inceleme dosyası hazırlanırken değişti.");
    const reviewStatus = review?.status ?? "pending";
    const draftFile = `${entry.humanReviewFile.slice(0, -5)}.draft.json`;

    lines.push(
      `| ${index + 1} | \`${entry.locale}\` | \`${entry.format}\` | \`${reviewStatus}\` | ${usage?.calculationMs ?? "—"} | ${usage?.modelMs ?? "—"} | ${usage?.totalDurationMs ?? "—"} | ${usage?.usage?.totalTokens ?? "—"} | \`${entry.reportFile}\` |`,
    );

    cases.push({ entry, reviewStatus, draftFile, usage, report });
  }

  for (const [index, item] of cases.entries()) {
    const { entry, reviewStatus, draftFile, usage, report } = item;
    lines.push(
      "",
      "---",
      "",
      `## ${index + 1}. \`${entry.locale}\` (${entry.format.toUpperCase()}) — \`${entry.caseId}\``,
      "",
      `- **İnceleme Durumu:** \`${reviewStatus}\``,
      `- **Rapor SHA-256:** \`${entry.reportSha256}\``,
      `- **Ölçüm:** Hesap \`${usage?.calculationMs ?? "—"} ms\` · Model \`${usage?.modelMs ?? "—"} ms\` · Toplam \`${usage?.totalDurationMs ?? "—"} ms\` · Token \`${usage?.usage?.totalTokens ?? "—"}\` (girdi \`${usage?.usage?.promptTokens ?? "—"}\` / çıktı \`${usage?.usage?.outputTokens ?? "—"}\`)`,
      `- **Amaç:** ${inlineText(report.objective)}`,
      "",
      "### Deterministik Metrikler (Python)",
      "",
      "| Kimlik | Etiket | Değer | Birim | Dayanak |",
      "| :--- | :--- | :---: | :---: | :--- |",
    );

    for (const metric of report.metrics ?? []) {
      const valueText = metric.value === null || metric.value === undefined ? "—" : String(metric.value);
      lines.push(`| \`${metric.id}\` | ${inlineText(metric.label)} | \`${valueText}\` | \`${inlineText(metric.unit)}\` | ${formatEvidenceList(metric.evidence)} |`);
    }

    lines.push("", "### Model Özeti (Gemini 3.8 Flash)", "");
    for (const stmt of report.summary ?? []) {
      lines.push(`- ${inlineText(stmt.text)} *(dayanak: ${formatEvidenceList(stmt.evidence)})*`);
    }

    lines.push("", "### Bulgular", "");
    for (const finding of report.findings ?? []) {
      lines.push(`- **${inlineText(finding.title)}** (\`${finding.kind}\`)`);
      for (const stmt of finding.statements ?? []) {
        lines.push(`  - ${inlineText(stmt.text)} *(dayanak: ${formatEvidenceList(stmt.evidence)})*`);
      }
    }

    if (Array.isArray(report.recommendations) && report.recommendations.length > 0) {
      lines.push("", "### Öneriler", "");
      for (const rec of report.recommendations) {
        lines.push(`- ${inlineText(rec.action)} *(dayanak bulgular: ${(rec.basisFindingIds ?? []).join(", ")})*`);
      }
    }

    if (Array.isArray(report.limitations) && report.limitations.length > 0) {
      lines.push("", "### Sınırlamalar", "");
      for (const lim of report.limitations) {
        lines.push(`- ${inlineText(lim)}`);
      }
    }

    lines.push(
      "",
      "### Karar Kayıt Komutu",
      "",
      "```bash",
      `npm run acceptance:review -- --input ${shellArg(root)} --expected-commit ${evidence.gitCommit} --case ${shellArg(entry.caseId)} --decision-file ${shellArg(join(root, draftFile))}`,
      "```",
    );
  }

  const markdown = `${lines.join("\n")}\n`;
  let outputPath = null;
  if (write) {
    outputPath = join(root, DOSSIER_FILENAME);
    try {
      const stat = lstatSync(outputPath);
      assert.ok(stat.isFile() && !stat.isSymbolicLink(), "İnceleme dosyası hedefi sembolik bağlantı olamaz.");
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    writePrivateText(outputPath, markdown);
  }

  return {
    status: "rendered",
    gitCommit: evidence.gitCommit,
    mode: evidence.mode,
    caseCount: cases.length,
    outputPath,
    markdown,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({
      options: {
        input: { type: "string" },
        "expected-commit": { type: "string" },
        "stdout-only": { type: "boolean", default: false },
      },
      strict: true,
    });
    const result = renderBetaReviewDossier({
      input: values.input,
      expectedCommit: values["expected-commit"],
      write: !values["stdout-only"],
    });
    if (values["stdout-only"]) {
      process.stdout.write(result.markdown);
    } else {
      console.log(JSON.stringify({
        status: result.status,
        gitCommit: result.gitCommit,
        mode: result.mode,
        caseCount: result.caseCount,
        outputPath: result.outputPath,
      }, null, 2));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "İnceleme dosyası üretilemedi.");
    process.exitCode = 1;
  }
}
