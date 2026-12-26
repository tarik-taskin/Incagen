// TASK-0046/101-200: Tekliften faturaya sapma, üç belge mutabakatı, eksik sevk kapatma,
// fatura düzeltme zinciri, taksit planı, ters kayıtlar, mahsup, nakit zaman farkı, tedarikçi tutarlılığı ve kapanış raporu.

// 0046/101-110: Fiyat farkını onaylı miktar değişiminden ayırır (aynı fiyat, farklı miktarda fiyat farkı 0).
export function analyzeQuoteToInvoiceVariance(quoteUnitPrice: number, quoteQty: number, invoiceUnitPrice: number, invoiceQty: number) {
  const priceVariance = Number(((invoiceUnitPrice - quoteUnitPrice) * invoiceQty).toFixed(2));
  const qtyVariance = Number(((invoiceQty - quoteQty) * quoteUnitPrice).toFixed(2));
  const totalVariance = Number((invoiceUnitPrice * invoiceQty - quoteUnitPrice * quoteQty).toFixed(2));
  const pct = quoteUnitPrice * quoteQty > 0 ? Number(((totalVariance / (quoteUnitPrice * quoteQty)) * 100).toFixed(2)) : null;
  return { priceVariance, qtyVariance, totalVariance, pct };
}

// 0046/111-120: Sipariş - teslim - fatura üçlü mutabakatı (10 / 8 / 9 -> +1 teslimi aşan fatura).
export function reconcileThreeWayMatch(input: {
  orderedQty: number;
  deliveredQty: number;
  invoicedQty: number;
  qtyTolerance?: number;
  priceDiff?: number;
  priceTolerance?: number;
}) {
  const invoicedOverDelivered = Number((input.invoicedQty - input.deliveredQty).toFixed(4));
  const unbilledDelivered = Math.max(0, Number((input.deliveredQty - input.invoicedQty).toFixed(4)));
  const qtyTol = input.qtyTolerance ?? 0;
  const priceTol = input.priceTolerance ?? 0;
  const qtyBreach = Math.abs(invoicedOverDelivered) > qtyTol;
  const priceBreach = Math.abs(input.priceDiff ?? 0) > priceTol;
  return {
    invoicedOverDelivered,
    unbilledDelivered,
    qtyBreach,
    priceBreach,
    bothBreached: qtyBreach && priceBreach,
    unmatchedOrder: input.orderedQty === 0 && input.invoicedQty > 0,
  };
}

// 0046/121-130: Eksik sevk kapatma; kalan miktarla sınırlıdır ve ters hareketle geri alınabilir (4 - 3 = 1).
export function closeShortShipment(openQty: number, closeQty: number, reason: string, reverse = false) {
  if (!reason.trim()) return { ok: false, reason: "missing-reason", remainingOpen: openQty };
  if (reverse) return { ok: true, reason: null, remainingOpen: Number((openQty + Math.abs(closeQty)).toFixed(4)) };
  const clamped = Math.min(Math.max(0, openQty), Math.max(0, closeQty));
  return { ok: true, reason: null, closedQty: clamped, remainingOpen: Number((openQty - clamped).toFixed(4)) };
}

// 0046/131-140: Tekilleştirilmiş tarih sıralı fatura düzeltme zinciri (100 - 30 + 5 = 75).
export function applyInvoiceAdjustmentChain(
  originalAmount: number,
  adjustments: readonly { id: string; date: string; amount: number; invoiceRef: string | null }[],
) {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const missingRef: string[] = [];
  let net = originalAmount;

  const sorted = [...adjustments].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const adj of sorted) {
    if (!adj.invoiceRef) {
      missingRef.push(adj.id);
      continue;
    }
    if (seen.has(adj.id)) {
      duplicates.push(adj.id);
      continue;
    }
    seen.add(adj.id);
    net = Number((net + adj.amount).toFixed(2));
  }
  return { originalAmount, netAmount: net, duplicates, missingRef };
}

// 0046/141-150: Taksit planı; kalan kuruş son taksite aktarılır ve toplam belgeye eşitlenir.
export function buildInstallmentPlan(totalAmount: number, count: number, firstDueDate: string) {
  const safeCount = Math.max(1, Math.floor(count));
  const totalCents = Math.round(totalAmount * 100);
  const baseCents = Math.floor(totalCents / safeCount);
  const remainder = totalCents - baseCents * safeCount;
  const [y, m, d] = firstDueDate.split("-").map(Number);

  const installments = Array.from({ length: safeCount }, (_, i) => {
    const cents = i === safeCount - 1 ? baseCents + remainder : baseCents;
    const totalMonths = y * 12 + (m - 1) + i;
    const ty = Math.floor(totalMonths / 12);
    const tm = (totalMonths % 12) + 1;
    const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
    const due = `${String(ty).padStart(4, "0")}-${String(tm).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
    return { index: i + 1, dueDate: due, amount: Number((cents / 100).toFixed(2)) };
  });
  return {
    installments,
    sumAmount: Number(installments.reduce((s, it) => s + it.amount, 0).toFixed(2)),
    lastDueDate: installments.at(-1)?.dueDate ?? firstDueDate,
  };
}

// 0046/151-160: Ödeme ters kayıtlarını uygular; orijinal ödemeyi aşanı durdurur ve faturayı yeniden açar.
export function applyPaymentReversals(originalPayment: number, reversals: readonly { id: string; amount: number; matched: boolean }[]) {
  const unmatched = reversals.filter(r => !r.matched).map(r => r.id);
  const reversedTotal = Number(reversals.filter(r => r.matched).reduce((s, r) => s + Math.abs(r.amount), 0).toFixed(2));
  if (reversedTotal > originalPayment) {
    return { stopped: true, reason: "reversal-exceeds-payment", remainingPayment: null, invoiceReopened: false, unmatched };
  }
  const remainingPayment = Number((originalPayment - reversedTotal).toFixed(2));
  return { stopped: false, reason: null, remainingPayment, invoiceReopened: remainingPayment < originalPayment, unmatched };
}

// 0046/161-170: Para birimi izoleli mahsup taslağı (80 alacak / 50 borç -> 30 net kalan).
export function draftPartyNetting(receivable: number, payable: number, recCurrency: string, payCurrency: string, customAmount?: number) {
  if (recCurrency.toUpperCase() !== payCurrency.toUpperCase()) {
    return { stopped: true, reason: "currency-mismatch", maxApplicable: 0, applied: 0, remainingReceivable: receivable, remainingPayable: payable };
  }
  const maxApplicable = Math.min(Math.max(0, receivable), Math.max(0, payable));
  const applied = customAmount !== undefined ? Math.min(maxApplicable, Math.max(0, customAmount)) : maxApplicable;
  return {
    stopped: false,
    reason: null,
    maxApplicable,
    applied: Number(applied.toFixed(2)),
    remainingReceivable: Number((receivable - applied).toFixed(2)),
    remainingPayable: Number((payable - applied).toFixed(2)),
  };
}

// 0046/171-180: Parçalı tahsilat günlerini tutarla ağırlıklandırır (eşit tutarlı 10 ve 20 gün -> 15).
export function computeWeightedCollectionDays(payments: readonly { amount: number; days: number | null }[]) {
  const valid = payments.filter(p => p.days !== null && Number.isFinite(p.days) && p.amount > 0);
  const missingDateCount = payments.length - valid.length;
  const totalAmt = valid.reduce((s, p) => s + p.amount, 0);
  const weightedDays = totalAmt > 0 ? Number((valid.reduce((s, p) => s + p.amount * (p.days as number), 0) / totalAmt).toFixed(2)) : null;
  return { weightedDays, missingDateCount, validCount: valid.length };
}

// 0046/181-190: Para birimini ayırır ve tek örneğe sıralama üstünlüğü vermez.
export function compareSupplierOffers(offers: readonly { supplier: string; currency: string; unitPrice: number; samples: number }[]) {
  const byCurrency: Record<string, Array<{ supplier: string; unitPrice: number; samples: number; rankable: boolean }>> = {};
  for (const o of offers) {
    const cur = o.currency.toUpperCase();
    if (!byCurrency[cur]) byCurrency[cur] = [];
    byCurrency[cur].push({ supplier: o.supplier, unitPrice: o.unitPrice, samples: o.samples, rankable: o.samples > 1 });
  }
  for (const list of Object.values(byCurrency)) {
    list.sort((a, b) => Number(b.rankable) - Number(a.rankable) || a.unitPrice - b.unitPrice);
  }
  return byCurrency;
}

// 0046/191-200: Belge zinciri kapanış özeti (ortak satırları çift saymadan tekil açık zincir sayar).
export function buildChainClosingSummary(chains: readonly { id: string; unlinkedAmount: number; badDateOrder: boolean; reasons: string[] }[]) {
  const unlinkedTotal = Number(chains.reduce((s, c) => s + Math.max(0, c.unlinkedAmount), 0).toFixed(2));
  const badDateIds = chains.filter(c => c.badDateOrder).map(c => c.id);
  const cleanIds = chains.filter(c => c.unlinkedAmount === 0 && !c.badDateOrder && c.reasons.length === 0).map(c => c.id);
  return { unlinkedTotal, badDateIds, cleanIds, uniqueOpenCount: chains.length - cleanIds.length };
}
