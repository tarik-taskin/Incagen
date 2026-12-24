// TASK-0042/001-010: Satış köprüsü (hacim ve fiyat etkisi ayrıştırması).
// Yöntem sırası: hacim etkisi eski fiyatla ((q1 - q0) * p0), fiyat etkisi yeni miktarla ((p1 - p0) * q1).

export interface SalesBridgeRowInput {
  product: string;
  baseQty: number;
  baseUnitPrice: number;
  endQty: number;
  endUnitPrice: number;
}

export interface SalesBridgeProductContribution {
  product: string;
  kind: "existing" | "new" | "discontinued";
  baseRevenue: number;
  endRevenue: number;
  delta: number;
  volumeEffect: number;
  priceEffect: number;
  newProductContribution: number;
  discontinuedContribution: number;
}

export interface SalesBridgeResult {
  methodOrder: "volume-at-old-price-then-price-at-new-qty";
  baseRevenue: number;
  endRevenue: number;
  totalDelta: number;
  volumeEffect: number;
  priceEffect: number;
  newProductContribution: number;
  discontinuedContribution: number;
  reconciledDelta: number;
  reconciles: boolean;
  products: SalesBridgeProductContribution[];
}

const round6 = (n: number) => Number(n.toFixed(6));

// 001-010: Ürün bazlı miktar ve birim fiyat değişimlerinden çift saymayan satış köprüsünü hesaplar.
export function computeSalesBridge(rows: readonly SalesBridgeRowInput[]): SalesBridgeResult {
  let baseRevenue = 0;
  let endRevenue = 0;
  let volumeEffect = 0;
  let priceEffect = 0;
  let newProductContribution = 0;
  let discontinuedContribution = 0;

  const products: SalesBridgeProductContribution[] = rows.map(item => {
    const q0 = Number.isFinite(item.baseQty) ? item.baseQty : 0;
    const p0 = Number.isFinite(item.baseUnitPrice) ? item.baseUnitPrice : 0;
    const q1 = Number.isFinite(item.endQty) ? item.endQty : 0;
    const p1 = Number.isFinite(item.endUnitPrice) ? item.endUnitPrice : 0;

    const r0 = round6(q0 * p0);
    const r1 = round6(q1 * p1);
    const delta = round6(r1 - r0);

    let kind: SalesBridgeProductContribution["kind"] = "existing";
    let vol = 0;
    let price = 0;
    let added = 0;
    let stopped = 0;

    if (q0 === 0 && q1 > 0) {
      kind = "new";
      added = r1;
    } else if (q0 > 0 && q1 === 0) {
      kind = "discontinued";
      stopped = -r0;
    } else {
      vol = round6((q1 - q0) * p0);
      price = round6((p1 - p0) * q1);
    }

    baseRevenue += r0;
    endRevenue += r1;
    volumeEffect += vol;
    priceEffect += price;
    newProductContribution += added;
    discontinuedContribution += stopped;

    return {
      product: item.product,
      kind,
      baseRevenue: r0,
      endRevenue: r1,
      delta,
      volumeEffect: vol,
      priceEffect: price,
      newProductContribution: added,
      discontinuedContribution: stopped,
    };
  });

  baseRevenue = round6(baseRevenue);
  endRevenue = round6(endRevenue);
  volumeEffect = round6(volumeEffect);
  priceEffect = round6(priceEffect);
  newProductContribution = round6(newProductContribution);
  discontinuedContribution = round6(discontinuedContribution);

  const totalDelta = round6(endRevenue - baseRevenue);
  const reconciledDelta = round6(volumeEffect + priceEffect + newProductContribution + discontinuedContribution);

  return {
    methodOrder: "volume-at-old-price-then-price-at-new-qty",
    baseRevenue,
    endRevenue,
    totalDelta,
    volumeEffect,
    priceEffect,
    newProductContribution,
    discontinuedContribution,
    reconciledDelta,
    reconciles: Math.abs(totalDelta - reconciledDelta) < 1e-6,
    products,
  };
}
