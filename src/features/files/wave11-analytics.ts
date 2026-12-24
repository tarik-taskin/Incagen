// TASK-0041/181-200, 0043/121-160: Hareketli ölçümler, hedef gerçekleşme, koşullu ölçümler, oranlar, yüzdelik sıralama ve 2B yoğunluk tablosu.

export interface DailyMetricRow {
  date: string; // YYYY-MM-DD
  value: number;
  rowRef: number;
}

// 0041/181-190: Günlük birden çok kaydı birleştirir, 7/30 günlük hareketli toplam/ortalama ve yıl sıfırlamalı YTD üretir.
export function computeRollingMetrics(entries: readonly DailyMetricRow[], windowDays = 7) {
  const safeWindow = Math.max(1, Math.min(90, Math.floor(windowDays)));
  const dailyMap = new Map<string, { sum: number; rowRefs: number[] }>();
  for (const e of entries) {
    const cur = dailyMap.get(e.date) ?? { sum: 0, rowRefs: [] };
    cur.sum = Number((cur.sum + e.value).toFixed(4));
    cur.rowRefs.push(e.rowRef);
    dailyMap.set(e.date, cur);
  }
  const dates = [...dailyMap.keys()].sort();
  const points: Array<{
    date: string;
    dailyTotal: number;
    rollingSum: number | null;
    rollingAvg: number | null;
    incompleteWindow: boolean;
    hasGap: boolean;
    ytd: number;
    sourceRefs: number[];
  }> = [];

  let currentYear = "";
  let ytd = 0;

  for (let i = 0; i < dates.length; i += 1) {
    const date = dates[i];
    const year = date.slice(0, 4);
    if (year !== currentYear) {
      currentYear = year;
      ytd = 0;
    }
    const day = dailyMap.get(date)!;
    ytd = Number((ytd + day.sum).toFixed(4));

    const startIdx = Math.max(0, i - safeWindow + 1);
    const sliceDates = dates.slice(startIdx, i + 1);
    const incompleteWindow = sliceDates.length < safeWindow;
    const spanDays =
      sliceDates.length >= 2
        ? Math.round((Date.parse(date) - Date.parse(sliceDates[0])) / 86_400_000) + 1
        : 1;
    const hasGap = spanDays > sliceDates.length;

    const rollingSum = Number(sliceDates.reduce((s, d) => s + dailyMap.get(d)!.sum, 0).toFixed(4));
    const sourceRefs = sliceDates.flatMap(d => dailyMap.get(d)!.rowRefs);
    points.push({
      date,
      dailyTotal: day.sum,
      rollingSum: incompleteWindow || hasGap ? null : rollingSum,
      rollingAvg: incompleteWindow || hasGap ? null : Number((rollingSum / safeWindow).toFixed(4)),
      incompleteWindow,
      hasGap,
      ytd,
      sourceRefs,
    });
  }
  return { windowDays: safeWindow, points };
}

export interface TargetInput {
  group: string;
  actual: number;
  target: number | null;
  unit: string;
  lowerIsBetter?: boolean;
  partialPeriod?: boolean;
}

// 0041/191-200: Sıfır hedefte yüzde üretmez; çelişen grup hedeflerini reddeder; kayıtlı sonucu değiştirmez.
export function evaluateTargets(inputs: readonly TargetInput[]) {
  const seen = new Map<string, number | null>();
  const conflictingGroups: string[] = [];
  const rows: Array<{
    group: string;
    actual: number;
    target: number | null;
    unit: string;
    variance: number | null;
    attainmentPct: number | null;
    favorable: boolean | null;
    partialPeriod: boolean;
  }> = [];

  for (const item of inputs) {
    if (seen.has(item.group) && seen.get(item.group) !== item.target) {
      conflictingGroups.push(item.group);
      continue;
    }
    seen.set(item.group, item.target);
    if (item.target === null) {
      rows.push({
        group: item.group,
        actual: item.actual,
        target: null,
        unit: item.unit,
        variance: null,
        attainmentPct: null,
        favorable: null,
        partialPeriod: Boolean(item.partialPeriod),
      });
      continue;
    }
    const variance = Number((item.actual - item.target).toFixed(2));
    const attainmentPct = item.target === 0 ? null : Number(((item.actual / item.target) * 100).toFixed(2));
    const favorable = item.lowerIsBetter ? item.actual <= item.target : item.actual >= item.target;
    rows.push({
      group: item.group,
      actual: item.actual,
      target: item.target,
      unit: item.unit,
      variance,
      attainmentPct,
      favorable,
      partialPeriod: Boolean(item.partialPeriod),
    });
  }
  return {
    rows,
    untargetedGroups: rows.filter(r => r.target === null).map(r => r.group),
    conflictingGroups,
    mutatesStoredResult: false,
  };
}

// 0043/121-130: Koşullu toplam/ortalama ve değerlendirilemeyen (bilinmeyen) satır sayımı.
export function computeConditionalMetric<T>(
  rows: readonly T[],
  valueOf: (row: T) => number | null | undefined,
  predicate: (row: T) => boolean | null,
) {
  let allCount = 0;
  let allSum = 0;
  let matchedCount = 0;
  let matchedSum = 0;
  let unknownCount = 0;

  for (const row of rows) {
    const v = valueOf(row);
    const hasVal = typeof v === "number" && Number.isFinite(v);
    if (hasVal) {
      allCount += 1;
      allSum += v;
    }
    const cond = predicate(row);
    if (cond === null) {
      unknownCount += 1;
      continue;
    }
    if (cond && hasVal) {
      matchedCount += 1;
      matchedSum += v;
    }
  }
  return {
    allCount,
    allSum: Number(allSum.toFixed(4)),
    matchedCount,
    matchedSum: Number(matchedSum.toFixed(4)),
    matchedAvg: matchedCount > 0 ? Number((matchedSum / matchedCount).toFixed(4)) : null,
    unknownCount,
  };
}

// 0043/131-140: Oranların ortalaması ile toplamların oranını karşılaştırır (1/2 ve 9/10 örneği dahil).
export function computeRatioComparison(
  pairs: readonly { num: number | null; den: number | null; numUnit?: string; denUnit?: string }[],
) {
  let sumNum = 0;
  let sumDen = 0;
  let zeroDenRows = 0;
  let negativeDenRows = 0;
  let missingNumRows = 0;
  let unitMismatch = false;
  const rowRatios: number[] = [];

  for (const p of pairs) {
    if (p.numUnit && p.denUnit && p.numUnit !== p.denUnit) {
      unitMismatch = true;
    }
    if (p.num === null || !Number.isFinite(p.num)) {
      missingNumRows += 1;
      continue;
    }
    if (p.den === null || !Number.isFinite(p.den)) continue;
    if (p.den === 0) {
      zeroDenRows += 1;
      continue;
    }
    if (p.den < 0) negativeDenRows += 1;
    sumNum += p.num;
    sumDen += p.den;
    rowRatios.push(p.num / p.den);
  }

  if (unitMismatch) {
    return {
      stoppedForUnitMismatch: true,
      ratioOfTotals: null,
      averageOfRatios: null,
      zeroDenRows,
      negativeDenRows,
      missingNumRows,
    };
  }

  const ratioOfTotals = sumDen !== 0 ? Number((sumNum / sumDen).toFixed(4)) : null;
  const averageOfRatios =
    rowRatios.length > 0 ? Number((rowRatios.reduce((a, b) => a + b, 0) / rowRatios.length).toFixed(4)) : null;

  return {
    stoppedForUnitMismatch: false,
    ratioOfTotals,
    averageOfRatios,
    ratioOfTotalsPct: ratioOfTotals !== null ? Number((ratioOfTotals * 100).toFixed(2)) : null,
    zeroDenRows,
    negativeDenRows,
    missingNumRows,
  };
}

// 0043/141-150: Eş sıralı yüzdelik hesaplama; tek gözlemde tanımsız durum ve negatif değer desteği.
export function computePercentileRanks(values: readonly { id: string; value: number }[], thresholdPct = 50) {
  const n = values.length;
  if (n <= 1) {
    return {
      method: "average-rank",
      undefinedSingleObservation: n === 1,
      thresholdValue: n === 1 ? values[0].value : null,
      ranked: values.map(v => ({ id: v.id, value: v.value, rank: n === 1 ? 1 : 0, percentile: null })),
      belowCount: 0,
      aboveOrEqualCount: n,
    };
  }
  const sorted = [...values].sort((a, b) => a.value - b.value);
  const ranked: Array<{ id: string; value: number; rank: number; percentile: number }> = [];
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && sorted[j + 1].value === sorted[i].value) j += 1;
    const avgRank = (i + j) / 2 + 1;
    const pct = Number((((avgRank - 1) / (n - 1)) * 100).toFixed(2));
    for (let k = i; k <= j; k += 1) {
      ranked.push({ id: sorted[k].id, value: sorted[k].value, rank: avgRank, percentile: pct });
    }
    i = j + 1;
  }
  const clamped = Math.max(0, Math.min(100, thresholdPct));
  const idx = Math.round((clamped / 100) * (n - 1));
  const thresholdValue = sorted[idx].value;
  const belowCount = sorted.filter(v => v.value < thresholdValue).length;
  return {
    method: "average-rank",
    undefinedSingleObservation: false,
    thresholdValue,
    ranked,
    belowCount,
    aboveOrEqualCount: n - belowCount,
  };
}

// 0043/151-160: İki sayısal alan için eş aralıklı 2B yoğunluk tablosu; eksik tek eksenli kayıtları ayırır.
export function buildDensityGrid2D(
  pairs: readonly { x: number | null | undefined; y: number | null | undefined }[],
  xBins = 3,
  yBins = 3,
) {
  const bx = Math.max(1, Math.min(10, Math.floor(xBins)));
  const by = Math.max(1, Math.min(10, Math.floor(yBins)));
  const valid: Array<{ x: number; y: number }> = [];
  let singleAxisMissingCount = 0;

  for (const p of pairs) {
    const hasX = typeof p.x === "number" && Number.isFinite(p.x);
    const hasY = typeof p.y === "number" && Number.isFinite(p.y);
    if (hasX && hasY) valid.push({ x: p.x!, y: p.y! });
    else if (hasX || hasY) singleAxisMissingCount += 1;
  }

  const matrix = Array.from({ length: by }, () => Array.from({ length: bx }, () => 0));
  if (valid.length === 0) {
    return { validPairs: 0, singleAxisMissingCount, matrix, totalInCells: 0, reconciles: true };
  }
  const xs = valid.map(v => v.x);
  const ys = valid.map(v => v.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  for (const v of valid) {
    const cx = maxX === minX ? 0 : Math.min(bx - 1, Math.floor(((v.x - minX) / (maxX - minX)) * bx));
    const cy = maxY === minY ? 0 : Math.min(by - 1, Math.floor(((v.y - minY) / (maxY - minY)) * by));
    matrix[cy][cx] += 1;
  }
  const totalInCells = matrix.flat().reduce((a, b) => a + b, 0);
  return {
    validPairs: valid.length,
    singleAxisMissingCount,
    matrix,
    totalInCells,
    reconciles: totalInCells === valid.length,
  };
}
