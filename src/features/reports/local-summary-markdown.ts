import type { LocalSummaryArtifact, LocalSummaryCitation } from "../../../functions/src/analysis/local-summary";
import { t } from "../../i18n/runtime";

// Konum bilgisini seçili arayüz dilinde kısa metne çevirir.
function formatCitationLocation(citation: LocalSummaryCitation): string {
  const parts: string[] = [`${citation.fileName} (${citation.sourceId} · ${citation.sha256.slice(0, 8)})`];
  if (typeof citation.locator.page === "number") parts.push(t("Sayfa {0}", citation.locator.page));
  else if (typeof citation.locator.slide === "number") parts.push(t("Slayt {0}", citation.locator.slide));
  else if (citation.locator.section === "tam-görsel") parts.push(t("Tam görsel"));
  else if (citation.locator.section) parts.push(citation.locator.section);
  if (citation.textRange) parts.push(`${citation.textRange.start}–${citation.textRange.end}`);
  return parts.join(" · ");
}

// Yerel emülatör belge özetini tüm kaynak atıfları ve çelişki konumlarıyla Markdown olarak dışa aktarır.
export function createLocalSummaryMarkdown(artifact: LocalSummaryArtifact): string {
  const lines = [
    `# ${t("Kaynaklı belge özeti")}`,
    "",
    `- ${t("Analiz hedefi")}: ${artifact.objective}`,
    `- ${t("Motor: {0}", artifact.engine)}`,
    ...(artifact.preparationAttempt ? [`- ${t("Hazırlık sürümü")}: ${artifact.preparationAttempt}`] : []),
    "",
    `## ${t("Özet cümleleri")}`,
    "",
  ];

  if (artifact.summary.length === 0) {
    lines.push(`- ${t("Yüklenen belgelerden doğrulanabilir metin çıkarılamadı.")}`);
  } else {
    for (const sentence of artifact.summary) {
      const refs = (sentence.sources.length ? sentence.sources : [sentence]).map(formatCitationLocation);
      lines.push(`- ${sentence.text}`);
      for (const ref of refs) lines.push(`  - ${ref}`);
    }
  }

  if (artifact.conflicts.length > 0) {
    lines.push("", `## ${t("Kaynaklar arası çelişkiler")}`, "");
    for (const conflict of artifact.conflicts) {
      const heading = conflict.kind === "currency-mismatch" ? t("Farklı para birimleri") : t("Farklı dönem veya tarihler");
      lines.push(`- ${heading}: ${conflict.values.join(" · ")}`);
      lines.push(`  - ${t(conflict.note)}`);
      const entries = conflict.entries?.length ? conflict.entries : conflict.sources.map((source, idx) => ({ value: conflict.values[idx] ?? "", source }));
      for (const entry of entries) {
        lines.push(`  - ${entry.value ? `${entry.value}: ` : ""}${formatCitationLocation(entry.source)}`);
      }
    }
  }

  if (artifact.omittedSources.length > 0) {
    lines.push("", `## ${t("Okunamayan veya kapsam dışı kaynaklar")}`, "");
    for (const omitted of artifact.omittedSources) {
      lines.push(`- ${omitted.fileName} (${omitted.sourceId}) — ${t(omitted.reason)}`);
    }
  }

  return `${lines.join("\n")}\n`;
}
