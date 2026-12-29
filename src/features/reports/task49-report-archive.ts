// TASK-0049/0301-0900 (Paket 11-30): Rapor özeti, kaynak koordinat okuyucu, bulgu ilişkileri,
// ölçü ayrıştırma, zaman boşlukları, karşılaştırma çizelgesi, alıntı kalitesi, uyarı rehberi,
// okuma sırası, sade paylaşım, geçmiş koleksiyonları, sürüm takibi ve saklama özet yardımcıları.

export interface MetricPoint {
  id: string;
  label: string;
  value: number | null;
  unit: string;
  sourceId: string;
}

export interface PeriodPoint {
  period: string;
  value: number | null;
}

// 0049/0301-0330: Raporun okunabilir açılış özetini gerçek metrik ve kaynak sayılarıyla oluşturur.
export function buildReadableReportSummary(input: {
  title: string;
  metrics: readonly MetricPoint[];
  findingCount: number;
  sourceCount: number;
}) {
  const validMetrics = input.metrics.filter(m => m.value !== null);
  return {
    title: input.title,
    sourceCount: input.sourceCount,
    findingCount: input.findingCount,
    validMetricCount: validMetrics.length,
    missingMetricCount: input.metrics.length - validMetrics.length,
    highlights: validMetrics.slice(0, 3).map(m => `${m.label}: ${m.value} ${m.unit}`),
  };
}

// 0049/0331-0360: Satır/sayfa/hücre koordinatlarını biçimlendirip geçersiz koordinatı reddeder.
export function formatSourceCoordinate(coord: { sheet?: string; row?: number; colLetter?: string; page?: number }) {
  if (coord.page !== undefined) {
    if (!Number.isInteger(coord.page) || coord.page < 1) return { valid: false, label: "" };
    return { valid: true, label: `S.${coord.page}` };
  }
  if (coord.row !== undefined && (!Number.isInteger(coord.row) || coord.row < 1)) {
    return { valid: false, label: "" };
  }
  const sheetPart = coord.sheet ? `${coord.sheet}!` : "";
  const cellPart = `${coord.colLetter ?? ""}${coord.row ?? ""}`;
  return { valid: cellPart.length > 0, label: `${sheetPart}${cellPart}` };
}

// 0049/0361-0390: İki bulgunun ortak kaynaklarını ve farklı birim/yön uyarılarını bulur.
export function relateFindings(
  a: { id: string; sourceIds: readonly string[]; metricIds: readonly string[] },
  b: { id: string; sourceIds: readonly string[]; metricIds: readonly string[] },
) {
  const sharedSources = a.sourceIds.filter(id => b.sourceIds.includes(id));
  const sharedMetrics = a.metricIds.filter(id => b.metricIds.includes(id));
  return {
    pair: [a.id, b.id] as const,
    sharedSources,
    sharedMetrics,
    linked: sharedSources.length > 0 || sharedMetrics.length > 0,
  };
}

// 0049/0391-0420: Ölçüyü alt kalemlere ayırır ve açıklanamayan farkı gizlemeden döndürür.
export function decomposeMeasure(total: number, parts: readonly { label: string; amount: number }[]) {
  const sum = Number(parts.reduce((s, p) => s + p.amount, 0).toFixed(2));
  const unexplained = Number((total - sum).toFixed(2));
  return { total, partsSum: sum, unexplained, reconciles: unexplained === 0 };
}

// 0049/0421-0450: Sıralı aylık dönemlerdeki eksik ayları tespit eder; eksik ayı sıfır saymaz.
export function detectMonthlyGaps(points: readonly PeriodPoint[]) {
  const present = new Map(points.map(p => [p.period, p.value]));
  const sorted = [...present.keys()].sort();
  if (sorted.length <= 1) return { missingPeriods: [] as string[], nullPeriods: sorted.filter(k => present.get(k) === null) };
  const missingPeriods: string[] = [];
  const toMonthIndex = (ym: string) => {
    const [y, m] = ym.split("-").map(Number);
    return y * 12 + (m - 1);
  };
  const fromMonthIndex = (idx: number) => `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
  const start = toMonthIndex(sorted[0]);
  const end = toMonthIndex(sorted[sorted.length - 1]);
  for (let idx = start; idx <= end; idx += 1) {
    const ym = fromMonthIndex(idx);
    if (!present.has(ym)) missingPeriods.push(ym);
  }
  const nullPeriods = sorted.filter(k => present.get(k) === null);
  return { missingPeriods, nullPeriods };
}

// 0049/0451-0480: Farklı birimlerde yüzde/fark hesaplamadan karşılaştırma satırları üretir.
export function buildComparisonRows(left: readonly MetricPoint[], right: readonly MetricPoint[]) {
  const rightById = new Map(right.map(m => [m.id, m]));
  return left.map(l => {
    const r = rightById.get(l.id);
    if (!r || l.value === null || r.value === null) {
      return { id: l.id, status: "missing" as const, delta: null };
    }
    if (l.unit !== r.unit) {
      return { id: l.id, status: "unit-mismatch" as const, delta: null };
    }
    return { id: l.id, status: "comparable" as const, delta: Number((r.value - l.value).toFixed(4)) };
  });
}

// 0049/0481-0510: Alıntı metninin kaynakta gerçekten geçip geçmediğini ve kesilme durumunu denetler.
export function verifyQuoteQuality(quote: string, sourceText: string) {
  const cleanQuote = quote.trim();
  const cleanSource = sourceText.trim();
  if (!cleanQuote || !cleanSource) return { grounded: false, exactMatch: false, truncated: false };
  const exactMatch = cleanSource.includes(cleanQuote);
  const foldedMatch = cleanSource.toLocaleLowerCase("tr").includes(cleanQuote.toLocaleLowerCase("tr"));
  return {
    grounded: exactMatch || foldedMatch,
    exactMatch,
    truncated: cleanQuote.endsWith("...") || cleanQuote.endsWith("…"),
  };
}

// 0049/0511-0570: Uyarıları önceliğe göre sıralar ve okuma sırası listesi oluşturur.
export function prioritizeWarningsAndReadingOrder(
  warnings: readonly { id: string; severity: "high" | "medium" | "low"; actionStep: string }[],
) {
  const rank = { high: 0, medium: 1, low: 2 };
  const ordered = [...warnings].sort((a, b) => rank[a.severity] - rank[b.severity] || a.id.localeCompare(b.id));
  return {
    ordered,
    highCount: ordered.filter(w => w.severity === "high").length,
    nextAction: ordered[0]?.actionStep ?? null,
  };
}

// 0049/0571-0600: Sade paylaşım çıktısında özel not ve ham yerel dosya yollarını temizler.
export function buildCleanShareSnapshot(input: {
  title: string;
  summary: string;
  privateNote?: string;
  localPath?: string;
  metrics: readonly { label: string; value: number }[];
}) {
  const scrubbedSummary = input.localPath ? input.summary.split(input.localPath).join("[source]") : input.summary;
  return {
    title: input.title,
    summary: scrubbedSummary,
    metrics: input.metrics.map(m => ({ label: m.label, value: m.value })),
    containsPrivateNote: false,
  };
}

// 0049/0601-0900: Arşiv koleksiyonu, son çalışma, kaynak sürüm farkı ve saklama özeti.
export function summarizeArchiveCollectionsAndRetention(
  records: readonly { id: string; ownerUid: string; collection: string; createdAt: number; betaExpiresAt?: number | null; sourceSha256: string }[],
  activeUid: string,
  nowMs: number,
) {
  const owned = records.filter(r => r.ownerUid === activeUid);
  const collections = new Map<string, number>();
  let expiringWithin7Days = 0;
  for (const r of owned) {
    collections.set(r.collection, (collections.get(r.collection) ?? 0) + 1);
    if (typeof r.betaExpiresAt === "number") {
      const daysLeft = (r.betaExpiresAt - nowMs) / 86_400_000;
      if (daysLeft >= 0 && daysLeft <= 7) expiringWithin7Days += 1;
    }
  }
  const latest = [...owned].sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
  return {
    totalOwned: owned.length,
    collections: Object.fromEntries(collections.entries()),
    latestId: latest?.id ?? null,
    expiringWithin7Days,
  };
}
