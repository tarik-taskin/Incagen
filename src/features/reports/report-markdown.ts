import type { AiArtifact } from "../../../functions/src/analysis/tabular-storage";
import { languages, translateForLocale } from "../../i18n/runtime";
import { markdownLiteral as literal } from "./markdown-literal";
import type { Evidence } from "./source-dialog";
import { matchesEvidence } from "./source-view";

// 055-058: Seçili bulguların izinli metrik, özet ve öneri kapsamını tek noktadan hesaplar.
export function computeSelectedReportScope(
  result: AiArtifact["result"],
  findingIds: readonly string[],
) {
  if (findingIds.length === 0) throw new Error("invalid-report-finding-selection");
  const uniqueRequested = [...new Set(findingIds)];
  const findingById = new Map(result.findings.map(finding => [finding.id, finding]));
  for (const reqId of uniqueRequested) {
    if (!findingById.has(reqId)) throw new Error("invalid-report-finding-selection");
  }
  const selectedFindings = uniqueRequested.map(reqId => findingById.get(reqId)!);
  const selectedFindingIdSet = new Set(selectedFindings.map(f => f.id));
  const allowedMetricIds = new Set(
    selectedFindings.flatMap(finding => finding.statements.flatMap(statement => statement.metricIds)),
  );
  // 056: Kısmen seçili çok metrikli özet cümleleri dışarıda bırakılır (her metrik seçili kümede olmalı).
  const visibleSummary = result.summary.filter(
    statement => statement.metricIds.length > 0 && statement.metricIds.every(id => allowedMetricIds.has(id)),
  );
  // 057: Eksik dayanaklı önerilerde seçilmeyen tutar/öneri sızdırılmaz.
  const visibleRecommendations = result.recommendations.filter(
    rec => rec.basisFindingIds.length > 0 && rec.basisFindingIds.every(id => selectedFindingIdSet.has(id)),
  );
  const visibleMetrics = result.metrics.filter(metric => allowedMetricIds.has(metric.id));
  return {
    selectedFindings,
    allowedMetricIds,
    visibleMetrics,
    visibleSummary,
    visibleRecommendations,
  };
}

// Kayıtlı, doğrulanmış raporu belge içeriğinin tamamını almadan okunabilir bir dosyaya dönüştürür.
export function createReportMarkdown(
  { result, sources, scope, locale, meta }: AiArtifact,
  options: { preparationAttempt?: string; aiAttemptId?: string; findingIds?: readonly string[] } = {},
) {
  const label = (key: string, ...values: unknown[]) => translateForLocale(locale ?? "tr", key, ...values);
  const sourceById = new Map(sources.map(source => [source.sourceId, source]));
  const references = new Map<string, { number: number; description: string }>();
  const computedScope = options.findingIds !== undefined ? computeSelectedReportScope(result, options.findingIds) : null;
  const selectedFindings = computedScope ? computedScope.selectedFindings : result.findings;
  const visibleMetrics = computedScope ? computedScope.visibleMetrics : result.metrics;
  const visibleSummary = computedScope ? computedScope.visibleSummary : result.summary;
  const findingNumbers = new Map(selectedFindings.map((finding, index) => [finding.id, index + 1]));
  const metrics = new Map(result.metrics.map(metric => [metric.id, metric.label]));

  // Aynı konum bir kez listelenir. Katılımcı metninden veya dosya adından kaynak kimliği türetilmez.
  function cite(evidence: Evidence) {
    const numbers = evidence.map(item => {
      const source = sourceById.get(item.sourceId);
      if (!source || !matchesEvidence(source, item)) throw new Error("invalid-report-evidence");
      const { page, sheet, slide, section, rowStart, rowEnd } = item.locator;
      const key = JSON.stringify([item.sourceId, page, sheet, slide, section, rowStart, rowEnd]);
      const previous = references.get(key);
      if (previous) return previous.number;
      const location = [literal(source.fileName)];
      if (sheet) location.push(literal(sheet));
      if (page) location.push(label("Sayfa {0}", page));
      if (slide) location.push(label("Slayt {0}", slide));
      if (rowStart !== undefined && rowEnd !== undefined) {
        // Başlıktan önce başlayan eski CSV koordinatları fiziksel dosya satırı olarak sunulmaz.
        const fileLines = source.extension === "xlsx" || source.chunks.every(chunk => (chunk.locator.rowStart ?? 0) > 1);
        const range = rowStart === rowEnd ? String(rowStart) : rowStart + "–" + rowEnd;
        location.push(label(fileLines ? "Dosya satırı" : "Kayıt sırası") + " " + range);
      } else if (section) {
        location.push(literal(section));
      }
      const number = references.size + 1;
      references.set(key, { number, description: location.join(" · ") });
      return number;
    });
    return "(" + [...new Set(numbers)].join(", ") + ")";
  }

  // Bulgu ve özet, metrik adlarını ve dosya konumlarını aynı satırda gösterir.
  function statementLine(statement: AiArtifact["result"]["summary"][number]) {
    const names = statement.metricIds.map(id => {
      const name = metrics.get(id);
      if (!name) throw new Error("invalid-report-metric");
      return literal(name);
    });
    return "- " + literal(statement.text) + (names.length ? " · " + names.join(", ") : "") + " " + cite(statement.evidence);
  }

  const languageName = languages.find(item => item.code === locale)?.name;
  const aggregationLabel = scope.selection.aggregation === "sum" ? "Toplam" : scope.selection.aggregation === "mean" ? "Ortalama" : "Kayıt sayısı";
  const unitLabel = scope.selection.unit === "count" ? label("kayıt", 2)
    : scope.selection.unit === "number" ? label("Sayı")
    : scope.selection.unit === "percent" ? "%"
    : scope.selection.unit;
  const emptyRowsLine = scope.emptyRows > 0
    ? label("{0} boş satır hesaplama dışında bırakıldı", scope.emptyRows)
    : label("0 boş satır; tüm satırlar kapsama dahil edildi");
  const primarySource = sources[0];
  const sourceScope = primarySource ? `${primarySource.fileName}${scope.sheet ? ` · ${scope.sheet}` : ""}` : null;
  const preparationAttempt = options.preparationAttempt ?? meta?.preparationAttempt;
  const aiAttemptId = options.aiAttemptId ?? meta?.attemptId;

  const lines = [
    "# " + label("Analiz raporu"),
    "",
    "## " + label("Analiz hedefi"),
    "",
    literal(result.objective),
    "",
    "## " + label("Kapsam ve hesap yöntemleri"),
    "",
    ...(sourceScope ? ["- " + label("Kaynak") + " · " + literal(sourceScope)] : []),
    "- " + label("{0} kayıt", scope.rows),
    "- " + label("Hesaplama") + " · " + label(aggregationLabel) + " (" + literal(unitLabel) + ")",
    ...(scope.measure ? ["- " + label("Ölçüm alanı") + " · " + literal(scope.measure)] : []),
    ...(scope.group ? ["- " + label("Gruplama") + " · " + literal(scope.group)] : []),
    "- " + label("Boş satır etkisi") + " · " + emptyRowsLine,
    ...(languageName ? ["- " + label("Kayıtlı rapor dili") + " · " + label(languageName)] : []),
    ...(preparationAttempt ? ["- " + label("Hazırlık sürümü") + " · " + literal(preparationAttempt)] : []),
    ...(aiAttemptId ? ["- " + label("Analiz denemesi") + " · " + literal(aiAttemptId)] : []),
    "",
    "## " + label("Özet"),
    "",
    ...visibleSummary.map(statementLine),
  ];

  if (visibleMetrics.length) {
    lines.push("", "## " + label("Rapor metrikleri"), "");
    for (const metric of visibleMetrics) {
      const value = metric.status === "available" ? String(metric.value) : "—";
      lines.push("- " + literal(metric.label) + " · " + value + " · " + literal(metric.unit) + " " + cite(metric.evidence));
      lines.push("  - " + literal(metric.method));
      if (metric.status === "unavailable") lines.push("  - " + literal(metric.reason));
    }
  }

  lines.push("", "## " + label("Bulgular"));
  for (const [index, finding] of selectedFindings.entries()) {
    lines.push("", "### " + (index + 1) + ". " + literal(finding.title) + " · " + label(finding.kind === "observation" ? "Gözlem" : "Yorum"), "");
    lines.push(...finding.statements.map(statementLine));
  }

  const visibleRecommendations = options.findingIds
    ? result.recommendations.filter(rec => rec.basisFindingIds.some(id => findingNumbers.has(id)))
    : result.recommendations;
  if (visibleRecommendations.length) {
    lines.push("", "## " + label("Sonraki adımlar"), "");
    for (const recommendation of visibleRecommendations) {
      const basis = recommendation.basisFindingIds
        .map(id => findingNumbers.get(id))
        .filter((num): num is number => num !== undefined);
      const missingCount = recommendation.basisFindingIds.length - basis.length;
      if (options.findingIds === undefined && missingCount > 0) {
        throw new Error("invalid-report-finding");
      }
      // 038: Çok bulgulu öneride dışarıda kalan dayanak sayısı açıkça belirtilir.
      const basisText = missingCount > 0
        ? `${basis.join(", ")} (+${missingCount} ${label("seçili değil")})`
        : basis.join(", ");
      lines.push("- " + literal(recommendation.action) + " · " + label("Bulgular") + " " + basisText);
    }
  }

  lines.push("", "## " + label("Rapor sınırlamaları"), "", ...result.limitations.map(item => "- " + literal(item)));
  lines.push("", "## " + label("Kaynaklar"), "");
  for (const { number, description } of references.values()) lines.push(number + ". " + description);
  return lines.join("\n") + "\n";
}
