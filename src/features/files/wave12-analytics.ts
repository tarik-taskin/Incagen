// TASK-0041/201-220, 0043/171-200: Hesap defteri, dağılım/IQR, gün içi desenler, referans dönemi ve açıklanabilir senaryo.

export interface LedgerEntry {
  rowRef: number;
  value: number | null;
  weight?: number;
  excludedReason?: string;
}

// 0041/201-210: Dahil/dışlanan satırları ayırır, sayfa devreden ara toplamları ve ağırlıklı/basit ortalamayı üretir.
export function buildAuditLedger(entries: readonly LedgerEntry[], pageSize = 5) {
  const included: Array<LedgerEntry & { value: number }> = [];
  const excluded: LedgerEntry[] = [];
  let rawSum = 0;
  let weightSum = 0;
  let weightedSum = 0;

  for (const e of entries) {
    if (e.excludedReason || e.value === null || !Number.isFinite(e.value)) {
      excluded.push({ ...e, excludedReason: e.excludedReason ?? "missing-or-invalid" });
      continue;
    }
    included.push({ ...e, value: e.value });
    rawSum += e.value;
    const w = e.weight ?? 1;
    weightSum += w;
    weightedSum += e.value * w;
  }

  const size = Math.max(1, pageSize);
  const pages: Array<{ page: number; pageTotal: number; carriedTotal: number; rowRefs: number[] }> = [];
  let running = 0;
  for (let i = 0; i < included.length; i += size) {
    const slice = included.slice(i, i + size);
    const pageTotal = Number(slice.reduce((s, r) => s + r.value, 0).toFixed(4));
    running = Number((running + pageTotal).toFixed(4));
    pages.push({ page: Math.floor(i / size) + 1, pageTotal, carriedTotal: running, rowRefs: slice.map(r => r.rowRef) });
  }

  return {
    includedCount: included.length,
    excluded,
    rawSum,
    roundedSum: Number(rawSum.toFixed(2)),
    roundingRule: "round-2dp",
    simpleAvg: included.length > 0 ? Number((rawSum / included.length).toFixed(4)) : null,
    weightedAvg: weightSum > 0 ? Number((weightedSum / weightSum).toFixed(4)) : null,
    pages,
  };
}

// 0041/211-220: Min/max, medyan, Q1/Q3/IQR ve eşit aralıklı histogram frekans mutabakatı.
export function inspectDistribution(values: readonly number[], binCount = 4) {
  const valid = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
  const n = valid.length;
  if (n === 0) {
    return { count: 0, min: null, max: null, median: null, q1: null, q3: null, iqr: null, constantValue: false, bins: [], reconciles: true };
  }
  const quantile = (q: number) => {
    const pos = (n - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return Number((valid[lo] + (valid[hi] - valid[lo]) * (pos - lo)).toFixed(4));
  };
  const min = valid[0];
  const max = valid[n - 1];
  const q1 = quantile(0.25);
  const median = quantile(0.5);
  const q3 = quantile(0.75);
  const iqr = Number((q3 - q1).toFixed(4));
  const constantValue = min === max;

  const k = constantValue ? 1 : Math.max(1, Math.min(12, Math.floor(binCount)));
  const width = constantValue ? 1 : (max - min) / k;
  const bins = Array.from({ length: k }, (_, i) => ({
    index: i,
    from: Number((min + i * width).toFixed(4)),
    to: Number((min + (i + 1) * width).toFixed(4)),
    count: 0,
  }));
  for (const v of valid) {
    const idx = constantValue ? 0 : Math.min(k - 1, Math.floor((v - min) / width));
    bins[idx].count += 1;
  }
  const totalInBins = bins.reduce((s, b) => s + b.count, 0);
  return { count: n, min, max, median, q1, q3, iqr, constantValue, method: "linear-interpolation", bins, reconciles: totalInBins === n };
}

// 0043/171-180: Saatlik yoğunluk ve en yoğun kesintisiz 3 saatlik pencere (sıfır saat ile veri boşluğu ayrı).
export function analyzeIntradayHours(events: readonly { hour: number; count: number }[], observedHours?: readonly number[]) {
  const counts = Array.from({ length: 24 }, () => 0);
  const observed = new Set(observedHours ?? events.map(e => e.hour));
  for (const e of events) {
    if (e.hour >= 0 && e.hour <= 23) counts[e.hour] += e.count;
  }
  let bestSum = -1;
  let peakStartHours: number[] = [];
  for (let h = 0; h <= 21; h += 1) {
    const s = counts[h] + counts[h + 1] + counts[h + 2];
    if (s > bestSum) {
      bestSum = s;
      peakStartHours = [h];
    } else if (s === bestSum) {
      peakStartHours.push(h);
    }
  }
  const gapHours = Array.from({ length: 24 }, (_, h) => h).filter(h => !observed.has(h));
  return {
    counts,
    totalEvents: counts.reduce((a, b) => a + b, 0),
    peak3HourSum: Math.max(0, bestSum),
    peakStartHours,
    gapHours,
  };
}

// 0043/181-190: Referans dönemi seçimi, çakışma kontrolü ve ters çevrilmiş değişim oranı.
export function compareReferencePeriods(
  current: { startMs: number; endMs: number; total: number; holidayCount?: number; hasSource?: boolean },
  baseline: { startMs: number; endMs: number; total: number; holidayCount?: number; hasSource?: boolean },
) {
  const dayMs = 86_400_000;
  const currentDays = Math.max(1, Math.round((current.endMs - current.startMs) / dayMs) + 1);
  const baselineDays = Math.max(1, Math.round((baseline.endMs - baseline.startMs) / dayMs) + 1);
  const overlaps = current.startMs <= baseline.endMs && baseline.startMs <= current.endMs;
  const missingSource = current.hasSource === false || baseline.hasSource === false;
  const delta = Number((current.total - baseline.total).toFixed(2));
  const changePct = baseline.total !== 0 && !missingSource ? Number(((delta / baseline.total) * 100).toFixed(2)) : null;
  return {
    currentDays,
    baselineDays,
    overlaps,
    missingSource,
    holidayDiff: (current.holidayCount ?? 0) - (baseline.holidayCount ?? 0),
    delta,
    changePct,
  };
}

// 0043/191-200: Sabit/değişken gider ayrımı ve sınır korumalı açıklanabilir senaryo.
export function evaluateScenario(input: {
  revenue: number;
  fixedCost: number;
  variableCost: number;
  revenueDeltaPct: number;
  variableDeltaPct: number;
  minPct?: number;
  maxPct?: number;
}) {
  const lo = input.minPct ?? -50;
  const hi = input.maxPct ?? 50;
  const revPct = Math.max(lo, Math.min(hi, input.revenueDeltaPct));
  const varPct = Math.max(lo, Math.min(hi, input.variableDeltaPct));
  const baseProfit = Number((input.revenue - input.fixedCost - input.variableCost).toFixed(2));
  const scenarioRevenue = Number((input.revenue * (1 + revPct / 100)).toFixed(2));
  const scenarioVarCost = Number((input.variableCost * (1 + varPct / 100)).toFixed(2));
  const scenarioProfit = Number((scenarioRevenue - input.fixedCost - scenarioVarCost).toFixed(2));
  return {
    isSyntheticScenario: true,
    appliedRevPct: revPct,
    appliedVarPct: varPct,
    baseProfit,
    scenarioProfit,
    profitDelta: Number((scenarioProfit - baseProfit).toFixed(2)),
    steps: [
      `baseProfit=${baseProfit}`,
      `rev=${scenarioRevenue}`,
      `fixed=${input.fixedCost}`,
      `var=${scenarioVarCost}`,
      `scenarioProfit=${scenarioProfit}`,
    ],
  };
}
