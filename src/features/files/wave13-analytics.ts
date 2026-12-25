// TASK-0041/221-260: IQR aykırı değer inceleme, pay/yoğunlaşma (Pareto), rapor okuma sırası ve kanıt dizini.

// 0041/221-230: Çeyrekler arası yöntemle aykırı değerleri belirler; yetersiz örnek ve sıfır yayılımda yanlış alarm üretmez.
export function detectIqrOutliers(items: readonly { id: string; value: number; group?: string }[]) {
  const valid = items.filter(x => Number.isFinite(x.value));
  const total = Number(valid.reduce((s, x) => s + x.value, 0).toFixed(4));
  if (valid.length < 4) {
    return {
      insufficientSample: true,
      zeroSpread: false,
      lowFence: null,
      highFence: null,
      lowOutliers: [] as string[],
      highOutliers: [] as string[],
      originalTotal: total,
      excludedTotal: total,
      note: "Aykırı işareti hata iddiası değildir.",
    };
  }
  const sorted = [...valid].sort((a, b) => a.value - b.value);
  const q = (p: number) => {
    const pos = (sorted.length - 1) * p;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo].value + (sorted[hi].value - sorted[lo].value) * (pos - lo);
  };
  const q1 = q(0.25);
  const q3 = q(0.75);
  const iqr = q3 - q1;
  if (iqr === 0) {
    return {
      insufficientSample: false,
      zeroSpread: true,
      lowFence: q1,
      highFence: q3,
      lowOutliers: [] as string[],
      highOutliers: [] as string[],
      originalTotal: total,
      excludedTotal: total,
      note: "Sıfır yayılımda yanlış alarm üretilmedi.",
    };
  }
  const lowFence = Number((q1 - 1.5 * iqr).toFixed(4));
  const highFence = Number((q3 + 1.5 * iqr).toFixed(4));
  const lowOutliers = valid.filter(x => x.value < lowFence).map(x => x.id);
  const highOutliers = valid.filter(x => x.value > highFence).map(x => x.id);
  const outlierSet = new Set([...lowOutliers, ...highOutliers]);
  const excludedTotal = Number(valid.filter(x => !outlierSet.has(x.id)).reduce((s, x) => s + x.value, 0).toFixed(4));
  return {
    insufficientSample: false,
    zeroSpread: false,
    lowFence,
    highFence,
    lowOutliers,
    highOutliers,
    originalTotal: total,
    excludedTotal,
    note: "Aykırı işareti hata iddiası değildir.",
  };
}

// 0041/231-240, D3, 0044/071-080: Pay ve yoğunlaşma (%80 eşiği yuvarlanmamış ham toplama göre hesaplanır).
export function computeConcentration(items: readonly { label: string; value: number }[], topN = 3) {
  const hasNegative = items.some(i => i.value < 0);
  const total = Number(items.reduce((s, i) => s + i.value, 0).toFixed(4));
  const sorted = [...items].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const n = Math.max(1, Math.min(sorted.length, Math.floor(topN)));

  let rawCumulativeValue = 0;
  let cumulativeDisplayPct = 0;
  let groupsTo80: number | null = null;
  const rows = sorted.map((item, idx) => {
    const sharePct = !hasNegative && total > 0 ? Number(((item.value / total) * 100).toFixed(2)) : null;
    if (sharePct !== null) {
      rawCumulativeValue += item.value;
      cumulativeDisplayPct = Number((cumulativeDisplayPct + sharePct).toFixed(2));
      // Yuvarlanmış %80 yerine ham değer üzerinden kesin karşılaştırma (79996/100000 = 0.79996 < 0.80).
      if (groupsTo80 === null && rawCumulativeValue * 100 >= total * 80) groupsTo80 = idx + 1;
    }
    return { label: item.label, value: item.value, sharePct, cumulativePct: sharePct !== null ? cumulativeDisplayPct : null };
  });

  const topRows = rows.slice(0, n);
  const otherRows = rows.slice(n);
  const top3SharePct = !hasNegative && total > 0
    ? Number(rows.slice(0, 3).reduce((s, r) => s + (r.sharePct ?? 0), 0).toFixed(2))
    : null;
  const roundingDiffPct = !hasNegative && total > 0 ? Number((100 - cumulativeDisplayPct).toFixed(2)) : null;
  return { total, hasNegative, rows, topRows, otherRows, top3SharePct, groupsTo80, roundingDiffPct };
}

export interface FindingReviewItem {
  id: string;
  reviewed: boolean;
  evidenceOpened: boolean;
  requiredEvidenceCount: number;
  attachedEvidenceCount: number;
}

// 0041/241-250: İnceleme sırası, ilk okunmamış bulgu, kanıtı eksik öneriler ve hesap değişiminde sıfırlama.
export function summarizeReadingQueue(items: readonly FindingReviewItem[]) {
  const firstUnreadId = items.find(i => !i.reviewed)?.id ?? null;
  const unopenedEvidenceIds = items.filter(i => !i.evidenceOpened).map(i => i.id);
  const missingEvidenceIds = items.filter(i => i.attachedEvidenceCount < i.requiredEvidenceCount).map(i => i.id);
  const reviewedCount = items.filter(i => i.reviewed).length;
  return {
    total: items.length,
    reviewedCount,
    remainingCount: items.length - reviewedCount,
    firstUnreadId,
    unopenedEvidenceIds,
    missingEvidenceIds,
  };
}

export interface EvidenceIndexEntry {
  sourceId: string;
  fileName: string;
  page: number;
  kind: "table" | "pdf" | "ocr";
  findingId?: string;
  reachable: boolean;
}

// 0041/251-260: Dosya bazlı kanıt dizini, atıf almayan kaynaklar, sayfa sırası ve erişilemeyen dayanaklar.
export function buildEvidenceIndex(entries: readonly EvidenceIndexEntry[]) {
  const sorted = [...entries].sort((a, b) => a.fileName.localeCompare(b.fileName) || a.page - b.page);
  const byFile: Record<string, { total: number; citedFindings: number; unreachable: number }> = {};
  const unreferencedSources: string[] = [];

  for (const e of sorted) {
    const cur = byFile[e.fileName] ?? { total: 0, citedFindings: 0, unreachable: 0 };
    cur.total += 1;
    if (e.findingId) cur.citedFindings += 1;
    else unreferencedSources.push(e.sourceId);
    if (!e.reachable) cur.unreachable += 1;
    byFile[e.fileName] = cur;
  }

  return {
    ordered: sorted,
    byFile,
    unreferencedSources,
    unreachableCount: sorted.filter(e => !e.reachable).length,
  };
}
