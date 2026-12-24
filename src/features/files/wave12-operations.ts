// TASK-0042/151-190: Satın alma siparişleri, ağırlık bazlı tedarik fiyatı, döngü korumalı reçete (BOM) ve üretim verimi.

export interface PoLine {
  poId: string;
  orderedQty: number;
  receivedQty: number;
  cancelledQty?: number;
  closed?: boolean;
}

// 0042/151-160: Sipariş/kabul fazlası, bekleyen tedarik ve kapanmış siparişte açık satır tespiti.
export function reconcilePurchaseOrders(lines: readonly PoLine[]) {
  return lines.map(l => {
    const netOrdered = Math.max(0, l.orderedQty - (l.cancelledQty ?? 0));
    const pendingQty = Math.max(0, netOrdered - l.receivedQty);
    const overReceivedQty = Math.max(0, l.receivedQty - netOrdered);
    return {
      poId: l.poId,
      netOrdered,
      pendingQty,
      overReceivedQty,
      closedWithOpenQty: Boolean(l.closed && pendingQty > 0),
    };
  });
}

export interface SupplierPriceLine {
  sku: string;
  currency: string;
  packPrice: number;
  unitsPerPack: number;
  discountPct?: number;
  weightKg?: number;
  qty: number;
}

// 0042/161-170: Koli/paket fiyatını net birim fiyata indirir; ağırlık eksikse nakliye dağıtımını durdurur.
export function allocateLandedUnitPrices(lines: readonly SupplierPriceLine[], totalFreight: number) {
  const missingWeight = lines.some(l => l.weightKg === undefined || l.weightKg <= 0);
  const currencies = [...new Set(lines.map(l => l.currency))];
  if (missingWeight && totalFreight > 0) {
    return { stoppedForMissingWeight: true, currencies, items: [] };
  }
  const totalWeight = lines.reduce((s, l) => s + (l.weightKg ?? 0), 0);
  const items = lines.map(l => {
    const rawUnit = l.packPrice / Math.max(1, l.unitsPerPack);
    const netUnit = rawUnit * (1 - (l.discountPct ?? 0) / 100);
    const freightShare = totalFreight > 0 && totalWeight > 0 ? (totalFreight * (l.weightKg ?? 0)) / totalWeight : 0;
    const freightPerUnit = freightShare / Math.max(1, l.qty);
    return {
      sku: l.sku,
      currency: l.currency,
      netUnitPrice: Number(netUnit.toFixed(4)),
      landedUnitPrice: Number((netUnit + freightPerUnit).toFixed(4)),
    };
  });
  return { stoppedForMissingWeight: false, currencies, items };
}

export interface BomEdge {
  parent: string;
  component: string;
  qtyPerParent: number;
  scrapPct?: number;
}

// 0042/171-180: Döngüsel reçeteyi reddeder ve ortak bileşenleri tek satırda toplar.
export function explodeBom(rootSku: string, rootQty: number, edges: readonly BomEdge[]) {
  const byParent = new Map<string, BomEdge[]>();
  for (const e of edges) {
    const list = byParent.get(e.parent) ?? [];
    list.push(e);
    byParent.set(e.parent, list);
  }
  const totals: Record<string, number> = {};
  const visiting = new Set<string>();
  let cycleDetected = false;

  const walk = (node: string, multiplier: number) => {
    if (visiting.has(node)) {
      cycleDetected = true;
      return;
    }
    const children = byParent.get(node);
    if (!children || children.length === 0) {
      if (node !== rootSku) {
        totals[node] = Number(((totals[node] ?? 0) + multiplier).toFixed(4));
      }
      return;
    }
    visiting.add(node);
    for (const c of children) {
      const scrapFactor = 1 + (c.scrapPct ?? 0) / 100;
      walk(c.component, multiplier * c.qtyPerParent * scrapFactor);
    }
    visiting.delete(node);
  };

  walk(rootSku, rootQty);
  return { cycleDetected, components: cycleDetected ? {} : totals };
}

// 0042/181-190: Üretim ilk geçiş verimi (FPY), çakışan duruş tekilleştirme ve net saat başına çıktı.
export function computeProductionYield(input: {
  goodQty: number;
  defectQty: number;
  reworkQty: number;
  shiftMinutes: number;
  downtimes: readonly { startMin: number; endMin: number; planned?: boolean }[];
}) {
  const totalOut = input.goodQty + input.defectQty + input.reworkQty;
  const fpy = totalOut > 0 ? Number((input.goodQty / totalOut).toFixed(4)) : 0;

  const sorted = [...input.downtimes].sort((a, b) => a.startMin - b.startMin);
  const merged: Array<{ startMin: number; endMin: number }> = [];
  for (const d of sorted) {
    const last = merged[merged.length - 1];
    if (last && d.startMin <= last.endMin) last.endMin = Math.max(last.endMin, d.endMin);
    else merged.push({ startMin: d.startMin, endMin: d.endMin });
  }
  const uniqueDowntimeMin = merged.reduce((s, m) => s + Math.max(0, m.endMin - m.startMin), 0);
  const netRunHours = Math.max(0, (input.shiftMinutes - uniqueDowntimeMin) / 60);
  const unitsPerNetHour = netRunHours > 0 ? Number((input.goodQty / netRunHours).toFixed(2)) : 0;
  return { fpy, uniqueDowntimeMin, netRunHours: Number(netRunHours.toFixed(2)), unitsPerNetHour };
}
