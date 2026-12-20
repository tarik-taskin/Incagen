import type { AiResult } from "../../../functions/src/analysis/result-contract";

export type ReportFindingKindFilter = "all" | "observation" | "interpretation";

export interface ReportSearchOptions {
  query: string;
  kind?: ReportFindingKindFilter;
  sourceName?: string;
}

// Türkçe noktalı/noktasız harf ve Arapça metin eşleşmesini tutarlı kılan arama normalizasyonu.
function normalizeQueryText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/\s+/g, " ")
    .trim();
}

// Rapor içinde başlık, bulgu metni, metrik etiketi, kaynak adı ve gözlem/yorum filtresini URL'e sızdırmadan uygular.
export function searchReportFindings(
  result: Pick<AiResult, "findings" | "metrics">,
  sources: readonly { sourceId: string; fileName: string }[],
  options: ReportSearchOptions,
): AiResult["findings"] {
  const needle = normalizeQueryText(options.query);
  const sourceNeedle = options.sourceName ? normalizeQueryText(options.sourceName) : "";
  const kindFilter = options.kind ?? "all";
  const metricLabels = new Map(result.metrics.map(m => [m.id, m.label]));
  const sourceNames = new Map(sources.map(s => [s.sourceId, s.fileName]));

  return result.findings.filter(finding => {
    if (kindFilter !== "all" && finding.kind !== kindFilter) return false;
    const referencedFiles = finding.statements
      .flatMap(st => st.evidence.map(ev => sourceNames.get(ev.sourceId) ?? ""))
      .filter(Boolean);
    if (sourceNeedle && !referencedFiles.some(name => normalizeQueryText(name).includes(sourceNeedle))) {
      return false;
    }
    if (!needle) return true;
    const haystack = normalizeQueryText([
      finding.title,
      ...finding.statements.map(st => st.text),
      ...finding.statements.flatMap(st => st.metricIds.map(id => metricLabels.get(id) ?? "")),
      ...referencedFiles,
    ].join(" "));
    return haystack.includes(needle);
  });
}
