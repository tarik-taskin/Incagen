import type { Analysis } from "../../../functions/src/contracts";
import { analysisDisplayStatus } from "../reports/analysis-status";
import { localeTag, t } from "../../i18n/runtime";

const FORMULA_PREFIX = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠\t\r\n]/u;

// RFC 4180 uyumlu kaçış uygular ve elektronik tablo formül enjeksiyonunu (CSV injection) etkisizleştirir.
function escapeCsvCell(value: string) {
  const safe = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// Kayıttan doğrulanmış belge adedini türetir; tamamlanmamış kayıtlarda inceleme/hata listesini sayar.
function analysisDocumentCount(analysis: Partial<Analysis>): number {
  if (typeof analysis.report?.fileCount === "number") return analysis.report.fileCount;
  if (Array.isArray(analysis.report?.sources)) return analysis.report.sources.length;
  if (analysis.preparationReview) {
    return analysis.preparationReview.ready.length + analysis.preparationReview.rejected.length;
  }
  return analysis.preparationFailures?.length ?? 0;
}

// Yalnız görünür arşiv kayıtlarının meta verilerini yerel UTF-8 BOM CSV olarak serileştirir; ham dosya içeriği eklemez.
export function buildHistoryCsv(rows: readonly Analysis[], now = Date.now(), locale = localeTag()): string {
  const header = [
    t("Başlık"),
    t("İşletme"),
    t("Durum"),
    t("Tarih"),
    t("Belge sayısı"),
    t("Analiz hedefi"),
  ].map(escapeCsvCell).join(",");

  const lines = rows.map(analysis => {
    const statusLabel = t(analysisDisplayStatus(analysis, now).label);
    const date = new Date(analysis.createdAt);
    const createdAt = Number.isFinite(analysis.createdAt) && Number.isFinite(date.getTime()) ? date.toLocaleString(locale) : "";
    const fileCount = analysisDocumentCount(analysis);
    return [
      analysis.title ?? "",
      analysis.business ?? "",
      statusLabel,
      createdAt,
      String(fileCount),
      analysis.objective ?? "",
    ].map(escapeCsvCell).join(",");
  });

  return `\uFEFF${[header, ...lines].join("\r\n")}\r\n`;
}
