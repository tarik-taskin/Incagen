// TASK-0046/201-300: Dönem tablosu dönüşümü, hareketli zaman penceresi, dönem içi birikim, karşılaştırılabilir dönemler,
// hareket sıklığı, dönemsel hedef dağıtımı, aralık bazlı fiyat listesi, dağılım karşılaştırması, eksik zaman ve zaman çizelgesi.

// 0046/201-210: Çoklu ay sütunlarını hücre koordinatını koruyarak uzun tarih satırlarına açar; boşlukları sıfırlamaz.
export function unpivotMonthColumns(
  rows: readonly { row: number; entity: string; valuesByMonth: Record<string, number | null> }[],
  months: readonly string[],
) {
  const ordered = [...months].sort();
  const records: Array<{ row: number; entity: string; month: string; value: number | null }> = [];
  for (const r of rows) {
    for (const m of ordered) {
      records.push({ row: r.row, entity: r.entity, month: m, value: m in r.valuesByMonth ? r.valuesByMonth[m] : null });
    }
  }
  return { orderedMonths: ordered, rowExpansionCount: records.length, records };
}

// 0046/211-220: Grup izolasyonlu hareketli pencere (7 günlük örnekte 8. gün ilk günü düşürür).
export function computeRollingWindow(
  entries: readonly { group: string; date: string; value: number }[],
  windowSize: number,
) {
  const safeWin = Math.max(1, Math.floor(windowSize));
  const byGroup = new Map<string, Array<{ date: string; value: number }>>();
  for (const e of entries) {
    if (!byGroup.has(e.group)) byGroup.set(e.group, []);
    byGroup.get(e.group)!.push({ date: e.date, value: e.value });
  }
  const output: Array<{ group: string; date: string; windowStart: string; sum: number; incomplete: boolean }> = [];
  for (const [group, list] of byGroup.entries()) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 0; i < sorted.length; i += 1) {
      const startIdx = Math.max(0, i - safeWin + 1);
      const slice = sorted.slice(startIdx, i + 1);
      output.push({
        group,
        date: sorted[i].date,
        windowStart: slice[0].date,
        sum: Number(slice.reduce((s, x) => s + x.value, 0).toFixed(2)),
        incomplete: slice.length < safeWin,
      });
    }
  }
  return output;
}

// 0046/221-230: Ay geçişinde sıfırlanan kararlı dönem içi birikim (ters kayıtta düşer).
export function computePeriodAccumulation(entries: readonly { date: string; id: string; amount: number }[]) {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  let curMonth = "";
  let running = 0;
  let firstNegativeDate: string | null = null;
  let peakDate: string | null = null;
  let peakValue = Number.NEGATIVE_INFINITY;

  const rows = sorted.map(e => {
    const month = e.date.slice(0, 7);
    if (month !== curMonth) {
      curMonth = month;
      running = 0;
    }
    running = Number((running + e.amount).toFixed(2));
    if (running < 0 && !firstNegativeDate) firstNegativeDate = e.date;
    if (running > peakValue) {
      peakValue = running;
      peakDate = e.date;
    }
    return { ...e, month, running };
  });
  return { rows, firstNegativeDate, peakDate, peakValue };
}

// 0046/231-240: 28 ve 29 günlük Şubat gibi dönemleri artık gün farkıyla ve ortak mağaza kümesiyle kıyaslar.
export function compareCalendarPeriods(
  base: { label: string; days: number; stores: Record<string, number> },
  next: { label: string; days: number; stores: Record<string, number> },
) {
  const commonStores = Object.keys(base.stores).filter(s => s in next.stores);
  const newStores = Object.keys(next.stores).filter(s => !(s in base.stores));
  const baseTotal = Number(commonStores.reduce((s, k) => s + base.stores[k], 0).toFixed(2));
  const nextTotal = Number(commonStores.reduce((s, k) => s + next.stores[k], 0).toFixed(2));
  return {
    dayDiff: next.days - base.days,
    commonStores,
    newStores,
    baseTotal,
    nextTotal,
    delta: Number((nextTotal - baseTotal).toFixed(2)),
    dailyAvgBase: base.days > 0 ? Number((baseTotal / base.days).toFixed(2)) : null,
    dailyAvgNext: next.days > 0 ? Number((nextTotal / next.days).toFixed(2)) : null,
  };
}

// 0046/241-250: Sırasız tarih dizisinden değişmeyen ardışık işlem aralığı ve ortanca sıklık.
export function analyzeEventFrequency(dates: readonly string[], dedupeSameDay = false) {
  const sorted = [...(dedupeSameDay ? new Set(dates) : dates)].sort();
  if (sorted.length <= 1) return { gaps: [] as number[], medianGap: null, maxGap: null, singleEvent: sorted.length === 1 };
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    gaps.push(Math.round((Date.parse(`${sorted[i]}T00:00:00Z`) - Date.parse(`${sorted[i - 1]}T00:00:00Z`)) / 86_400_000));
  }
  const sGaps = [...gaps].sort((a, b) => a - b);
  const mid = Math.floor(sGaps.length / 2);
  const medianGap = sGaps.length % 2 === 0 ? (sGaps[mid - 1] + sGaps[mid]) / 2 : sGaps[mid];
  return { gaps, medianGap, maxGap: sGaps.at(-1) ?? null, singleEvent: false };
}

// 0046/251-260: Hedefi açık iş günlerine dağıtır; tüm günler kapalıysa durur, hedefte aşım varsa negatif plan üretmez.
export function allocatePeriodTarget(target: number, achieved: number, openDays: readonly string[]) {
  if (openDays.length === 0) return { stopped: true, reason: "no-open-days", dailyPlan: [] as Array<{ date: string; amount: number }> };
  const remaining = Math.max(0, Number((target - achieved).toFixed(2)));
  const totalCents = Math.round(remaining * 100);
  const base = Math.floor(totalCents / openDays.length);
  const rem = totalCents - base * openDays.length;
  const dailyPlan = openDays.map((date, idx) => ({
    date,
    amount: Number(((base + (idx === openDays.length - 1 ? rem : 0)) / 100).toFixed(2)),
  }));
  return { stopped: false, reason: null, remainingTarget: remaining, dailyPlan };
}

// 0046/261-270: Gece yarısı geçişi ve açık uçlu bitiş destekli tarih aralığı fiyat listesi.
export function lookupEffectivePrice(
  prices: readonly { startDate: string; endDate: string | null; price: number }[],
  txnDate: string,
) {
  const matches = prices.filter(p => p.startDate <= txnDate && (p.endDate === null || txnDate <= p.endDate));
  if (matches.length === 0) return { found: false, conflict: false, price: null };
  if (matches.length > 1) return { found: false, conflict: true, price: null };
  return { found: true, conflict: false, price: matches[0].price };
}

// 0046/271-280: İki dönem için sabit sınırlı dağılım kovaları (tüm sınıfların toplamı geçerli satırla eşit).
export function buildDistributionBuckets(values: readonly number[], min: number, max: number, binWidth: number) {
  const countBins = Math.max(1, Math.ceil((max - min) / binWidth));
  const counts = new Array<number>(countBins).fill(0);
  let belowMin = 0;
  let aboveMax = 0;
  for (const v of values) {
    if (v < min) { belowMin += 1; continue; }
    if (v > max) { aboveMax += 1; continue; }
    const idx = Math.min(countBins - 1, Math.floor((v - min) / binWidth));
    counts[idx] += 1;
  }
  const bucketSum = counts.reduce((a, b) => a + b, 0);
  return { counts, belowMin, aboveMax, totalAccounted: bucketSum + belowMin + aboveMax, reconciles: bucketSum + belowMin + aboveMax === values.length };
}

// 0046/281-290: Ardışık eksik gün aralıklarını (ör. iki kayıt arasındaki 3 gün) tekilleştirilmiş tarih kümesinden bulur.
export function findMissingDateRanges(dates: readonly string[], startIso: string, endIso: string, excludedDays: readonly string[] = []) {
  const present = new Set(dates);
  const excluded = new Set(excludedDays);
  const cur = new Date(`${startIso}T00:00:00Z`);
  const stop = new Date(`${endIso}T00:00:00Z`);
  const missingDays: string[] = [];

  while (cur <= stop) {
    const iso = cur.toISOString().slice(0, 10);
    if (!present.has(iso) && !excluded.has(iso)) missingDays.push(iso);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return { missingDays, missingCount: missingDays.length };
}

// 0046/291-300: Özel notları dışlayarak ve tarihsiz olayları alta alarak kararlı zaman çizelgesi önizlemesi üretir.
export function buildTimelinePreview(events: readonly { id: string; timestamp: string | null; label: string; privateNote?: string; estimated?: boolean }[]) {
  const dated = events.filter(e => e.timestamp).sort((a, b) => a.timestamp!.localeCompare(b.timestamp!) || a.id.localeCompare(b.id));
  const undated = events.filter(e => !e.timestamp);
  return [...dated, ...undated].map(e => ({
    id: e.id,
    timestamp: e.timestamp,
    label: e.label,
    estimated: Boolean(e.estimated),
  }));
}
