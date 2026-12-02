import type { Report } from "../../../functions/src/contracts";
import { formatFileSize } from "../files/file-rules";
import { localeTag, t } from "../../i18n/runtime";

// Tek satır Markdown alanlarında satır sonu veya başlık kırılmalarını önler.
function inline(value: string) {
  return value.replace(/\r?\n+/g, " ").trim();
}

export interface PreparedSummaryInput {
  report: Report;
  title?: string;
  business?: string;
  objective?: string;
}

// Doğrulanmış belge hazırlık özetini ham belge içeriği kopyalamadan Markdown biçimine dönüştürür.
export function createPreparedSummaryMarkdown({ report, title, business, objective }: PreparedSummaryInput): string {
  const num = (value: number) => value.toLocaleString(localeTag());
  const lines: string[] = [
    `# ${inline(title || t("Belgelerin içeriği ayrıştırıldı"))}`,
    "",
  ];

  if (business) lines.push(`- **${t("İşletme")}:** ${inline(business)}`);
  if (objective) lines.push(`- **${t("Analiz hedefi")}:** ${inline(objective)}`);
  lines.push(
    `- **${t("Hazırlanan belge")}:** ${num(report.fileCount)}`,
    `- **${t("Toplam kaynak boyutu")}:** ${formatFileSize(report.totalBytes)}`,
    `- **${t("İçerik parçası")}:** ${num(report.totalChunks)}`,
    `- **${t("Ayrıştırılan karakter")}:** ${num(report.totalCharacters)}`,
    "",
    `## ${t("Hazırlanan belgeler")}`,
    "",
  );

  for (const source of report.sources) {
    const details = [
      t(source.category),
      formatFileSize(source.size),
      source.metadata.pages ? t("{0} sayfa", source.metadata.pages) : "",
      source.metadata.sheets ? t("{0} çalışma sayfası", source.metadata.sheets) : "",
      source.metadata.slides ? t("{0} slayt", source.metadata.slides) : "",
      source.metadata.width && source.metadata.height ? t("{0}×{1}px", source.metadata.width, source.metadata.height) : "",
    ].filter(Boolean).join(" · ");

    lines.push(
      `### ${inline(source.name)}`,
      `- **${t("Kapsam")}:** ${details}`,
      `- **${t("İçerik türü")}:** \`${inline(source.detectedMime)}\``,
      `- **${t("İçerik parçası")} / ${t("Ayrıştırılan karakter")}:** ${num(source.chunkCount)} / ${num(source.characterCount)}`,
      `- **SHA-256:** \`${source.sha256}\``,
    );
    if (source.warnings.length > 0) {
      lines.push(`- **${t("Okuma notları")}:**`);
      for (const warning of source.warnings) {
        lines.push(`  - ${inline(t(warning))}`);
      }
    }
    lines.push("");
  }

  if (report.excludedSources && report.excludedSources.length > 0) {
    lines.push(`## ${t("Kapsam dışında kalan {0} belge", report.excludedSources.length)}`, "");
    for (const excluded of report.excludedSources) {
      lines.push(`- **${inline(excluded.name)}** — ${inline(t(excluded.reason))}`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
