// TASK-0043/321-370: Bakım listeleri, depo toplama, aynı şube karşılaştırma (LFL), tahmin hatası ve dönem kapanış kontrolü.

// 0043/341-350: Aynı şube kümesi (like-for-like) karşılaştırması ve yeni şube etkisini ayırma.
export function compareLikeForLikeStores(
  stores: readonly { storeId: string; openInBoth: boolean; areaSqm?: number; prevSales: number; currSales: number }[],
) {
  const lfl = stores.filter(s => s.openInBoth);
  const newStores = stores.filter(s => !s.openInBoth);
  const lflPrev = lfl.reduce((s, x) => s + x.prevSales, 0);
  const lflCurr = lfl.reduce((s, x) => s + x.currSales, 0);
  const newCurr = newStores.reduce((s, x) => s + x.currSales, 0);
  const missingAreaIds = stores.filter(s => !s.areaSqm || s.areaSqm <= 0).map(s => s.storeId);
  return {
    lflCount: lfl.length,
    lflGrowthPct: lflPrev > 0 ? Number((((lflCurr - lflPrev) / lflPrev) * 100).toFixed(2)) : null,
    newStoreSales: Number(newCurr.toFixed(2)),
    missingAreaIds,
  };
}

// 0043/351-360: Tahmin-gerçekleşen hatası (MAE, WAPE, sıfır gerçekleşmede MAPE atlama ve düşük tahmin sayısı).
export function evaluateForecastAccuracy(pairs: readonly { period: string; forecast: number; actual: number }[]) {
  if (pairs.length === 0) return { mae: null, wapePct: null, underForecastPeriods: 0, zeroActualSkippedForMape: 0 };
  let absErrSum = 0;
  let actualSum = 0;
  let underForecastPeriods = 0;
  let zeroActualSkippedForMape = 0;
  for (const p of pairs) {
    absErrSum += Math.abs(p.forecast - p.actual);
    actualSum += Math.abs(p.actual);
    if (p.forecast < p.actual) underForecastPeriods += 1;
    if (p.actual === 0) zeroActualSkippedForMape += 1;
  }
  return {
    mae: Number((absErrSum / pairs.length).toFixed(2)),
    wapePct: actualSum > 0 ? Number(((absErrSum / actualSum) * 100).toFixed(2)) : null,
    underForecastPeriods,
    zeroActualSkippedForMape,
  };
}

// 0043/361-370: Dönem kapanış kontrol listesi (eksik dosya, yanlış ay satırı ve tüm zorunlular geçmeden hazır engeli).
export function evaluatePeriodCloseChecklist(
  checks: readonly { id: string; required: boolean; passed: boolean; reason?: string }[],
  wrongPeriodRowCount = 0,
  unexplainedVariance = 0,
) {
  const failedRequired = checks.filter(c => c.required && !c.passed).map(c => c.id);
  const ready = failedRequired.length === 0 && wrongPeriodRowCount === 0 && unexplainedVariance === 0;
  return {
    ready,
    failedRequired,
    wrongPeriodRowCount,
    unexplainedVariance,
    totalChecks: checks.length,
    passedChecks: checks.filter(c => c.passed).length,
  };
}
