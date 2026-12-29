// TASK-0050/0101-0200, 1801-2900: Analiz öncesi onay, devam eden analiz takibi,
// rapor özeti, bulgu inceleme, hesap açıklaması, dönem kıyası, dağılım, sıralı tablo,
// kaynak arama, dayanak tutarlılığı, uyarı merkezi ve baskı okuma modeli.

export interface AnchorCoordinate {
  sourceId: string;
  sheet?: string;
  row?: number;
  page?: number;
}

// 1801-1900: Analiz başlatma öncesi zorunlu alan ve kapsam onay maddelerini üretir.
export function buildPreAnalysisConfirmation(input: {
  fileCount: number;
  hasTitle: boolean;
  hasBusiness: boolean;
  hasObjective: boolean;
  hasConflict: boolean;
}) {
  const blockers: string[] = [];
  if (input.fileCount <= 0) blockers.push("no-files");
  if (!input.hasBusiness) blockers.push("missing-business");
  if (!input.hasTitle) blockers.push("missing-title");
  if (!input.hasObjective) blockers.push("missing-objective");
  if (input.hasConflict) blockers.push("unresolved-conflict");
  return { ready: blockers.length === 0, blockers };
}

// 1901-2000: Devam eden analiz aşamasını zaman aşımı ve iptal durumuyla etiketler.
export function resolveActiveAnalysisPhase(input: {
  status: "idle" | "preparing" | "uploading" | "running" | "completed" | "failed";
  elapsedMs: number;
  timeoutMs: number;
}) {
  const stalled = (input.status === "running" || input.status === "uploading") && input.elapsedMs > input.timeoutMs;
  return {
    phase: input.status,
    stalled,
    canCancel: input.status === "preparing" || input.status === "uploading",
    canRecheckReadOnly: input.status === "running" && stalled,
  };
}

// 2001-2100: Rapor açılışında gösterilecek doğrulanmış özet satırlarını üretir.
export function composeExecutiveSummary(input: {
  sourceCount: number;
  rowCount: number;
  metrics: readonly { label: string; value: number | null; unit: string }[];
  findingCount: number;
}) {
  const available = input.metrics.filter(m => m.value !== null);
  return {
    sourceCount: input.sourceCount,
    rowCount: input.rowCount,
    findingCount: input.findingCount,
    availableMetricCount: available.length,
    missingMetricCount: input.metrics.length - available.length,
    topMetrics: available.slice(0, 3),
  };
}

// 2101-2200: Bulgudan kaynağa gidip gelirken odaklanacak bulgu kimliğini ve geri dönüş rotasını korur.
export function buildFindingInspectionState(input: {
  findingId: string;
  anchor: AnchorCoordinate | null;
  availableSourceIds: readonly string[];
}) {
  const sourceAvailable = input.anchor !== null && input.availableSourceIds.includes(input.anchor.sourceId);
  return {
    returnFocusFindingId: input.findingId,
    sourceAvailable,
    targetSourceId: sourceAvailable ? input.anchor!.sourceId : null,
    targetRow: sourceAvailable ? (input.anchor!.row ?? null) : null,
    targetSheet: sourceAvailable ? (input.anchor!.sheet ?? null) : null,
    targetPage: sourceAvailable ? (input.anchor!.page ?? null) : null,
  };
}

// 2201-2300: Hesap sonucunun formülünü, kapsamını ve dışlanan boş satırlarını açıklar.
export function explainMetricCalculation(input: {
  aggregation: "sum" | "avg" | "count" | "min" | "max";
  includedRows: number;
  excludedRows: number;
  unit: string;
  value: number | null;
}) {
  return {
    aggregation: input.aggregation,
    includedRows: input.includedRows,
    excludedRows: input.excludedRows,
    unit: input.unit,
    hasValue: input.value !== null,
    explanationKey: `agg.${input.aggregation}`,
  };
}

// 2301-2400: İki dönemi karşılaştırırken sıfır/negatif tabanda yüzde üretmez.
export function comparePeriodsSafely(baseValue: number | null, nextValue: number | null) {
  if (baseValue === null || nextValue === null) {
    return { status: "missing" as const, diff: null, pct: null };
  }
  const diff = Number((nextValue - baseValue).toFixed(4));
  if (baseValue === 0) return { status: "zero-base" as const, diff, pct: null };
  if (baseValue < 0) return { status: "negative-base" as const, diff, pct: null };
  return { status: "comparable" as const, diff, pct: Number((((nextValue - baseValue) / baseValue) * 100).toFixed(2)) };
}

// 2401-2500: Sayısal dizinin min, medyan, ortalama, max ve çeyrek değerlerini hesaplar.
export function summarizeDistribution(values: readonly number[]) {
  const clean = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return { count: 0, min: null, median: null, mean: null, max: null };
  const mid = Math.floor(clean.length / 2);
  const median = clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
  const mean = clean.reduce((s, v) => s + v, 0) / clean.length;
  return {
    count: clean.length,
    min: clean[0],
    median: Number(median.toFixed(4)),
    mean: Number(mean.toFixed(4)),
    max: clean[clean.length - 1],
  };
}

// 2501-2600: Boş değerleri her zaman sona atan kararlı tablo sıralaması yapar.
export function sortReportRowsStably<T>(
  rows: readonly T[],
  getValue: (row: T) => number | string | null | undefined,
  dir: "asc" | "desc",
  locale = "tr",
) {
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((row, idx) => ({ row, idx, val: getValue(row) }))
    .sort((a, b) => {
      const aEmpty = a.val === null || a.val === undefined || a.val === "";
      const bEmpty = b.val === null || b.val === undefined || b.val === "";
      if (aEmpty && bEmpty) return a.idx - b.idx;
      if (aEmpty) return 1;
      if (bEmpty) return -1;
      if (typeof a.val === "number" && typeof b.val === "number") {
        return (a.val - b.val) * sign || a.idx - b.idx;
      }
      return String(a.val).localeCompare(String(b.val), locale) * sign || a.idx - b.idx;
    })
    .map(item => item.row);
}

// 2601-2700: Kaynak satırlarında etkin dile göre büyük/küçük harf duyarsız arama yapar.
export function searchSourceAnchors(
  rows: readonly { row: number; text: string }[],
  query: string,
  locale = "tr",
) {
  const q = query.trim().toLocaleLowerCase(locale);
  if (!q) return rows;
  return rows.filter(r => r.text.toLocaleLowerCase(locale).includes(q) || String(r.row).includes(q));
}

// 2701-2800: Her bulgunun geçerli bir kaynak kaydına işaret edip etmediğini doğrular.
export function auditCitationConsistency(
  findings: readonly { id: string; sourceIds: readonly string[] }[],
  knownSourceIds: readonly string[],
) {
  const known = new Set(knownSourceIds);
  const brokenFindingIds: string[] = [];
  for (const f of findings) {
    if (f.sourceIds.length === 0 || f.sourceIds.some(id => !known.has(id))) {
      brokenFindingIds.push(f.id);
    }
  }
  return { ok: brokenFindingIds.length === 0, brokenFindingIds };
}

// 2801-2900: Uyarıları yüksek → orta → düşük sırasına koyup tekrarları tekilleştirir.
export function buildWarningCenter(
  warnings: readonly { code: string; severity: "high" | "medium" | "low"; message: string }[],
) {
  const rank = { high: 0, medium: 1, low: 2 };
  const dedup = new Map<string, { code: string; severity: "high" | "medium" | "low"; message: string; count: number }>();
  for (const w of warnings) {
    const existing = dedup.get(w.code);
    if (existing) existing.count += 1;
    else dedup.set(w.code, { ...w, count: 1 });
  }
  const items = [...dedup.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code));
  return { items, highCount: items.filter(i => i.severity === "high").length, totalOccurrences: warnings.length };
}

// 2901-3000: Baskı görünümü için yalnız güncel ve doğrulanmış bölümleri paketler.
export function preparePrintReadModel(input: { title: string; isStale: boolean; sectionCount: number; sourceCount: number }) {
  return {
    canPrint: !input.isStale && input.sectionCount > 0,
    reason: input.isStale ? "stale-artifact" as const : input.sectionCount === 0 ? "empty-report" as const : null,
    title: input.title,
    sourceCount: input.sourceCount,
  };
}
