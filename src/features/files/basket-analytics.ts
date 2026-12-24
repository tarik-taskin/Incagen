// TASK-0042/031-040: Çok satırlı fiş bazlı sepet analizi.
export interface ReceiptLineInput {
  store: string;
  receiptId: string;
  sku: string;
  quantity: number;
  netAmount: number;
  hour?: number;
  cancelled?: boolean;
}

export interface BasketAnalyticsResult {
  lineCount: number;
  totalItemQty: number;
  validBasketCount: number;
  cancelledBasketCount: number;
  averageBasketRevenue: number;
  averageDistinctSkus: number;
  singleItemBasketRatio: number;
  negativeNetBasketIds: string[];
  basketsByHour: Record<number, number>;
  weightedBranchAverage: number;
}

const round2 = (n: number) => Number(n.toFixed(2));
const round4 = (n: number) => Number(n.toFixed(4));

// 031-040: Fiş kimliğini mağaza ile birlikte kurarak tekil sepet, iptal ve ağırlıklı şube ortalamalarını hesaplar.
export function computeBasketAnalytics(lines: readonly ReceiptLineInput[]): BasketAnalyticsResult {
  const byBasket = new Map<string, { store: string; cancelled: boolean; revenue: number; skus: Set<string>; hour?: number }>();
  let totalItemQty = 0;

  for (const line of lines) {
    const key = `${line.store}::${line.receiptId}`;
    const existing = byBasket.get(key) ?? { store: line.store, cancelled: false, revenue: 0, skus: new Set<string>(), hour: line.hour };
    existing.cancelled = existing.cancelled || line.cancelled === true;
    existing.revenue += line.netAmount;
    existing.skus.add(line.sku);
    if (existing.hour === undefined && line.hour !== undefined) existing.hour = line.hour;
    byBasket.set(key, existing);
    totalItemQty += line.quantity;
  }

  let validBasketCount = 0;
  let cancelledBasketCount = 0;
  let totalValidRevenue = 0;
  let totalDistinctSkus = 0;
  let singleItemCount = 0;
  const negativeNetBasketIds: string[] = [];
  const basketsByHour: Record<number, number> = {};

  for (const [key, b] of byBasket.entries()) {
    if (b.cancelled) {
      cancelledBasketCount += 1;
      continue;
    }
    validBasketCount += 1;
    totalValidRevenue += b.revenue;
    totalDistinctSkus += b.skus.size;
    if (b.skus.size === 1) singleItemCount += 1;
    if (b.revenue < 0) negativeNetBasketIds.push(key);
    if (typeof b.hour === "number") {
      basketsByHour[b.hour] = (basketsByHour[b.hour] ?? 0) + 1;
    }
  }

  const averageBasketRevenue = validBasketCount > 0 ? round2(totalValidRevenue / validBasketCount) : 0;
  return {
    lineCount: lines.length,
    totalItemQty,
    validBasketCount,
    cancelledBasketCount,
    averageBasketRevenue,
    averageDistinctSkus: validBasketCount > 0 ? round2(totalDistinctSkus / validBasketCount) : 0,
    singleItemBasketRatio: validBasketCount > 0 ? round4(singleItemCount / validBasketCount) : 0,
    negativeNetBasketIds,
    basketsByHour,
    weightedBranchAverage: averageBasketRevenue,
  };
}
