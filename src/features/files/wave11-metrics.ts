// TASK-0042/121-150: Fiziksel sayım farkları, parti/SKT vade izleme ve stokta kalma süresi / kapsama günü.

export interface StockCountItem {
  sku: string;
  bin: string;
  expectedQty: number;
  countedQty: number | null; // null = sayılmamış (sıfırdan ayrı)
}

// 0042/121-130: Beklenen ve sayılan miktarı eşler; sayılmamış ürünü sıfırdan ayırır; yalnız farkları üretir.
export function reconcilePhysicalCount(items: readonly StockCountItem[]) {
  const uncountedSkus: string[] = [];
  const overage: Array<{ sku: string; bin: string; diff: number }> = [];
  const shortage: Array<{ sku: string; bin: string; diff: number }> = [];

  for (const item of items) {
    if (item.countedQty === null) {
      uncountedSkus.push(item.sku);
      continue;
    }
    const diff = Number((item.countedQty - item.expectedQty).toFixed(4));
    if (diff > 0) overage.push({ sku: item.sku, bin: item.bin, diff });
    else if (diff < 0) shortage.push({ sku: item.sku, bin: item.bin, diff });
  }

  const varianceOnlyForm = [...overage, ...shortage].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  return { uncountedSkus, overage, shortage, varianceOnlyForm };
}

export interface BatchLotRow {
  sku: string;
  lot: string;
  warehouse: string;
  expiryDate: string | null; // YYYY-MM-DD
  qty: number;
}

// 0042/131-140: Parti+ürün anahtarı, çelişen SKT, belirsiz tarih ve 0/7/30 günlük vade kovaları.
export function inspectBatchExpiries(lots: readonly BatchLotRow[], cutoffIso: string) {
  const cutoffMs = Date.parse(cutoffIso);
  const expiryByKey = new Map<string, Set<string>>();
  const conflictingLotKeys: string[] = [];
  const uncertainDateLots: string[] = [];
  let expiredQty = 0;
  let due7DaysQty = 0;
  let due30DaysQty = 0;
  let beyond30DaysQty = 0;
  const byWarehouse: Record<string, number> = {};

  const sorted = [...lots].sort((a, b) => (a.expiryDate ?? "9999-99-99").localeCompare(b.expiryDate ?? "9999-99-99"));

  for (const lot of sorted) {
    const key = `${lot.sku}::${lot.lot}`;
    if (!lot.expiryDate || Number.isNaN(Date.parse(lot.expiryDate))) {
      uncertainDateLots.push(key);
      continue;
    }
    const set = expiryByKey.get(key) ?? new Set<string>();
    set.add(lot.expiryDate);
    expiryByKey.set(key, set);
    if (set.size > 1 && !conflictingLotKeys.includes(key)) conflictingLotKeys.push(key);

    const daysLeft = Math.floor((Date.parse(lot.expiryDate) - cutoffMs) / 86_400_000);
    if (daysLeft < 0) expiredQty += lot.qty;
    else if (daysLeft <= 7) due7DaysQty += lot.qty;
    else if (daysLeft <= 30) due30DaysQty += lot.qty;
    else beyond30DaysQty += lot.qty;

    if (daysLeft <= 30) {
      byWarehouse[lot.warehouse] = (byWarehouse[lot.warehouse] ?? 0) + lot.qty;
    }
  }

  return {
    conflictingLotKeys,
    uncertainDateLots,
    expiredQty,
    due7DaysQty,
    due30DaysQty,
    beyond30DaysQty,
    upcomingByWarehouse: byWarehouse,
    sortedSchedule: sorted,
  };
}

export interface DailyStockSnapshot {
  date: string;
  endingBalance: number;
  dailyOutflow: number;
}

// 0042/141-150: Sıfır stok günlerini, en uzun kesintisiz yokluğu ve mevcut hızla kapsama gününü hesaplar.
export function computeDaysOfCover(snapshots: readonly DailyStockSnapshot[]) {
  if (snapshots.length === 0) {
    return { stockoutDays: 0, maxStockoutStreak: 0, avgDailyOutflow: 0, daysOfCover: null };
  }
  let stockoutDays = 0;
  let currentStreak = 0;
  let maxStockoutStreak = 0;
  let totalOutflow = 0;

  for (const s of snapshots) {
    totalOutflow += Math.max(0, s.dailyOutflow);
    if (s.endingBalance <= 0) {
      stockoutDays += 1;
      currentStreak += 1;
      if (currentStreak > maxStockoutStreak) maxStockoutStreak = currentStreak;
    } else {
      currentStreak = 0;
    }
  }

  const avgDailyOutflow = Number((totalOutflow / snapshots.length).toFixed(4));
  const lastBalance = snapshots[snapshots.length - 1].endingBalance;
  const daysOfCover = avgDailyOutflow > 0 ? Number((Math.max(0, lastBalance) / avgDailyOutflow).toFixed(2)) : null;

  return { stockoutDays, maxStockoutStreak, avgDailyOutflow, daysOfCover };
}
