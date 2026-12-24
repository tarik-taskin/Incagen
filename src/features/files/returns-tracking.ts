// TASK-0042/021-030: İade takibi (kısmi/tam iade, adet sınırı, ayrı satış/iade ayı, iade oranı ve stok denkleştirmesi).
export interface SaleRecord {
  orderId: string;
  month: string;
  quantity: number;
  unitPrice: number;
}

export interface ReturnRecord {
  orderId: string;
  month: string;
  quantity: number;
  reason: string;
  kind: "refund" | "exchange";
  processed: boolean;
}

export interface ReturnsTrackingResult {
  soldQty: number;
  returnedQty: number;
  remainingQty: number;
  qtyReturnRate: number;
  soldRevenue: number;
  refundedRevenue: number;
  revenueReturnRate: number;
  partialOrderIds: string[];
  fullOrderIds: string[];
  cappedOrderIds: string[];
  unprocessedReturns: ReturnRecord[];
  exchangeReturns: ReturnRecord[];
  lossByReason: Record<string, number>;
  byMonth: { salesByMonth: Record<string, number>; returnsByMonth: Record<string, number> };
}

const round4 = (n: number) => Number(n.toFixed(4));
const round2 = (n: number) => Number(n.toFixed(2));

// 021-030: Satış ve iade kayıtlarını miktar sınırı, iade türü ve aya göre denkleştirir.
export function computeReturnsTracking(
  sales: readonly SaleRecord[],
  returns: readonly ReturnRecord[],
): ReturnsTrackingResult {
  const saleMap = new Map<string, SaleRecord>();
  const salesByMonth: Record<string, number> = {};
  let soldQty = 0;
  let soldRevenue = 0;

  for (const sale of sales) {
    saleMap.set(sale.orderId, sale);
    soldQty += sale.quantity;
    const rev = round2(sale.quantity * sale.unitPrice);
    soldRevenue += rev;
    salesByMonth[sale.month] = (salesByMonth[sale.month] ?? 0) + sale.quantity;
  }

  const returnedByOrder = new Map<string, number>();
  const returnsByMonth: Record<string, number> = {};
  const lossByReason: Record<string, number> = {};
  const unprocessedReturns: ReturnRecord[] = [];
  const exchangeReturns: ReturnRecord[] = [];
  const cappedOrderIds: string[] = [];
  let returnedQty = 0;
  let refundedRevenue = 0;

  for (const ret of returns) {
    if (!ret.processed) {
      unprocessedReturns.push(ret);
      continue;
    }
    if (ret.kind === "exchange") {
      exchangeReturns.push(ret);
      continue;
    }
    const sale = saleMap.get(ret.orderId);
    if (!sale) continue;
    const prior = returnedByOrder.get(ret.orderId) ?? 0;
    const allowed = Math.max(0, sale.quantity - prior);
    const effective = Math.min(ret.quantity, allowed);
    if (ret.quantity > allowed) cappedOrderIds.push(ret.orderId);
    returnedByOrder.set(ret.orderId, prior + effective);
    returnedQty += effective;
    const loss = round2(effective * sale.unitPrice);
    refundedRevenue += loss;
    lossByReason[ret.reason] = round2((lossByReason[ret.reason] ?? 0) + loss);
    returnsByMonth[ret.month] = (returnsByMonth[ret.month] ?? 0) + effective;
  }

  const partialOrderIds: string[] = [];
  const fullOrderIds: string[] = [];
  for (const [orderId, qty] of returnedByOrder.entries()) {
    const sale = saleMap.get(orderId);
    if (!sale || qty <= 0) continue;
    if (qty >= sale.quantity) fullOrderIds.push(orderId);
    else partialOrderIds.push(orderId);
  }

  return {
    soldQty,
    returnedQty,
    remainingQty: soldQty - returnedQty,
    qtyReturnRate: soldQty > 0 ? round4(returnedQty / soldQty) : 0,
    soldRevenue: round2(soldRevenue),
    refundedRevenue: round2(refundedRevenue),
    revenueReturnRate: soldRevenue > 0 ? round4(refundedRevenue / soldRevenue) : 0,
    partialOrderIds,
    fullOrderIds,
    cappedOrderIds,
    unprocessedReturns,
    exchangeReturns,
    lossByReason,
    byMonth: { salesByMonth, returnsByMonth },
  };
}
