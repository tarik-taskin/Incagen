// TASK-0045/001-100: Belge kabul masası, zincir, sipariş revizyonları, parçalı sevkiyat,
// teslim süresi, iade nedenleri, masraf dağıtımı, paket içeriği (BOM), stok sayımı ve depo transferleri.

export type ExpectedDocType = "quote" | "order" | "shipment" | "invoice" | "return" | "unknown";

export interface IntakeRow {
  fileId: string;
  row: number;
  docNumber?: string | null;
  docType?: string | null;
  amount?: number | null;
  currency?: string | null;
  cancelled?: boolean;
  lineId?: string;
}

// 0045/001-010: Dosya bazlı beklenen belge türüyle satırları kabul eder, bilinmeyen/eksik/çakışan/iptal belgeleri ayırır.
export function intakeDocuments(
  rows: readonly IntakeRow[],
  expectedTypeByFile: Record<string, ExpectedDocType>,
) {
  const unknownQueue: IntakeRow[] = [];
  let missingDocNumberCount = 0;
  const docFiles = new Map<string, Set<string>>();
  const grouped = new Map<string, {
    docNumber: string;
    docType: ExpectedDocType;
    rows: IntakeRow[];
    currencies: string[];
    cancelled: boolean;
    parentFocusId: string;
  }>();
  const rejected: Array<{ docNumber: string; reason: string }> = [];

  for (const r of rows) {
    const expected = expectedTypeByFile[r.fileId] ?? "unknown";
    const resolvedType = (r.docType as ExpectedDocType | undefined) ?? expected;
    if (resolvedType === "unknown") {
      unknownQueue.push(r);
      continue;
    }
    const num = (r.docNumber ?? "").trim();
    if (!num) {
      missingDocNumberCount += 1;
      continue;
    }
    if (!docFiles.has(num)) docFiles.set(num, new Set());
    docFiles.get(num)!.add(r.fileId);

    if (!grouped.has(num)) {
      grouped.set(num, {
        docNumber: num,
        docType: resolvedType,
        rows: [],
        currencies: [],
        cancelled: false,
        parentFocusId: `doc:${num}`,
      });
    }
    const entry = grouped.get(num)!;
    entry.rows.push(r);
    if (r.currency && !entry.currencies.includes(r.currency)) entry.currencies.push(r.currency);
    if (r.cancelled) entry.cancelled = true;
  }

  const crossFileDuplicates = [...docFiles.entries()]
    .filter(([, files]) => files.size > 1)
    .map(([docNumber, files]) => ({ docNumber, files: [...files].sort() }));

  const accepted: Array<{
    docNumber: string;
    docType: ExpectedDocType;
    rows: IntakeRow[];
    currencies: string[];
    multiCurrency: boolean;
    cancelled: boolean;
    parentFocusId: string;
  }> = [];

  for (const entry of grouped.values()) {
    if (entry.cancelled) {
      rejected.push({ docNumber: entry.docNumber, reason: "cancelled" });
      continue;
    }
    accepted.push({
      ...entry,
      multiCurrency: entry.currencies.length > 1,
    });
  }

  return {
    accepted,
    acceptedCount: accepted.length,
    rejected,
    unknownQueue,
    missingDocNumberCount,
    crossFileDuplicates,
  };
}

export interface ChainDoc {
  id: string;
  type: ExpectedDocType;
  total: number;
  lineIds?: string[];
  deleted?: boolean;
}

export interface ChainLink {
  fromId: string;
  toId: string;
  lineId?: string;
}

// 0045/011-020: Teklif -> Sipariş -> Teslim -> Fatura zincirini kurar; döngü, ters bağ, silinen kaynak ve çoklu üst belgeyi yönetir.
export function buildDocumentChain(docs: readonly ChainDoc[], links: readonly ChainLink[]) {
  const activeDocs = new Map(docs.filter(d => !d.deleted).map(d => [d.id, d]));
  const selfLinksBlocked: ChainLink[] = [];
  const droppedDeletedLinks: ChainLink[] = [];
  const reverseLinks: ChainLink[] = [];
  const validLinks: ChainLink[] = [];
  const childrenByParent = new Map<string, ChainLink[]>();
  const parentsByChild = new Map<string, string[]>();

  const rank: Record<ExpectedDocType, number> = {
    quote: 1,
    order: 2,
    shipment: 3,
    invoice: 4,
    return: 5,
    unknown: 0,
  };

  for (const link of links) {
    if (link.fromId === link.toId) {
      selfLinksBlocked.push(link);
      continue;
    }
    const fromDoc = activeDocs.get(link.fromId);
    const toDoc = activeDocs.get(link.toId);
    if (!fromDoc || !toDoc) {
      droppedDeletedLinks.push(link);
      continue;
    }
    if (rank[fromDoc.type] > rank[toDoc.type]) {
      reverseLinks.push(link);
      continue;
    }
    validLinks.push(link);
    if (!childrenByParent.has(link.fromId)) childrenByParent.set(link.fromId, []);
    childrenByParent.get(link.fromId)!.push(link);
    if (!parentsByChild.has(link.toId)) parentsByChild.set(link.toId, []);
    parentsByChild.get(link.toId)!.push(link.fromId);
  }

  const ambiguousMultiParent = [...parentsByChild.entries()]
    .filter(([, parents]) => parents.length > 1)
    .map(([childId, parents]) => ({ childId, candidateParents: [...new Set(parents)] }));

  const invoicesWithoutDelivery = [...activeDocs.values()]
    .filter(d => d.type === "invoice" && !(parentsByChild.get(d.id) ?? []).some(pid => activeDocs.get(pid)?.type === "shipment"))
    .map(d => d.id);

  // Değişiklik etki önizlemesi: bir bağlantıyı değiştirince etkilenen toplam farkı hesaplar.
  const previewLinkChangeImpact = (oldParentId: string | null, newParentId: string) => {
    const oldTotal = oldParentId ? activeDocs.get(oldParentId)?.total ?? 0 : 0;
    const newTotal = activeDocs.get(newParentId)?.total ?? 0;
    return { oldParentId, newParentId, deltaTotal: Number((newTotal - oldTotal).toFixed(2)) };
  };

  return {
    validLinks,
    selfLinksBlocked,
    droppedDeletedLinks,
    reverseLinks,
    ambiguousMultiParent,
    invoicesWithoutDelivery,
    childrenByParent: Object.fromEntries(childrenByParent.entries()),
    previewLinkChangeImpact,
  };
}

export interface OrderRevisionLine {
  sku: string;
  qty: number;
  unitPrice: number;
  cancelled?: boolean;
}

export interface OrderRevision {
  orderNumber: string;
  revisionLabel: string | null;
  cancelled?: boolean;
  lines: OrderRevisionLine[];
}

// 0045/021-030: Revizyonu doğal sayı sırasıyla (V1 < V2 < V10) sıralar; çakışma, kaldırılan/eklenen kalem ve fiyat değişimini ayırır.
export function reconcileOrderRevisions(revisions: readonly OrderRevision[]) {
  if (revisions.some(r => !r.revisionLabel || r.revisionLabel.trim() === "")) {
    return { stoppedMissingVersion: true, reason: "missing-revision-version", activeRevision: null, conflicts: [] as string[], removedSkus: [] as string[], addedSkus: [] as string[], priceChanges: [] as Array<{ sku: string; from: number; to: number }>, reopenedAfterCancel: false };
  }

  const parseRev = (label: string) => {
    const m = /(\d+)/.exec(label);
    return m ? Number(m[1]) : Number.NaN;
  };
  const sorted = [...revisions].sort((a, b) => parseRev(a.revisionLabel!) - parseRev(b.revisionLabel!));

  const seenByRev = new Map<string, string>();
  const conflicts: string[] = [];
  for (const r of sorted) {
    const sig = JSON.stringify(r.lines.map(l => ({ sku: l.sku, qty: l.qty, unitPrice: l.unitPrice })).sort((a, b) => a.sku.localeCompare(b.sku)));
    const key = r.revisionLabel!.trim().toUpperCase();
    if (seenByRev.has(key) && seenByRev.get(key) !== sig) {
      conflicts.push(key);
    }
    seenByRev.set(key, sig);
  }

  let sawCancel = false;
  let reopenedAfterCancel = false;
  for (const r of sorted) {
    if (r.cancelled) sawCancel = true;
    else if (sawCancel) reopenedAfterCancel = true;
  }

  const active = sorted.at(-1)!;
  const previous = sorted.length > 1 ? sorted[sorted.length - 2] : null;
  const prevMap = new Map((previous?.lines ?? []).map(l => [l.sku, l]));
  const activeMap = new Map(active.lines.map(l => [l.sku, l]));

  const allHistoricalSkus = new Set(sorted.flatMap(r => r.lines.map(l => l.sku)));
  const removedSkus = [...allHistoricalSkus].filter(sku => !activeMap.has(sku));
  const addedSkus = previous ? [...activeMap.keys()].filter(sku => !prevMap.has(sku)) : [];
  const priceChanges = [...activeMap.entries()]
    .filter(([sku, line]) => prevMap.has(sku) && prevMap.get(sku)!.unitPrice !== line.unitPrice)
    .map(([sku, line]) => ({ sku, from: prevMap.get(sku)!.unitPrice, to: line.unitPrice }));

  return {
    stoppedMissingVersion: false,
    reason: null,
    orderedLabels: sorted.map(r => r.revisionLabel!),
    activeRevision: active,
    activeTotalQty: active.lines.reduce((s, l) => s + l.qty, 0),
    conflicts,
    removedSkus,
    addedSkus,
    priceChanges,
    reopenedAfterCancel,
  };
}

export interface ShipmentEvent {
  shipmentId: string;
  lineId: string;
  shipDate: string;
  deliveryDate?: string;
  qty: number;
  unit?: string;
  isReturn?: boolean;
}

// 0045/031-040: Parçalı sevkiyat, aynı gün ayrı sevk, iade netleme, fazla sevk, dönüşüm kaynağı ve teslim-sevk tarih uyarısı.
export function reconcilePartialShipments(
  orderLines: readonly { lineId: string; orderedQty: number; unit?: string }[],
  shipments: readonly ShipmentEvent[],
  conversions: Record<string, number> = {},
) {
  const missingMultiplierLines: string[] = [];
  const earlyDeliveryWarnings: string[] = [];
  const results = orderLines.map(ol => {
    const events = shipments.filter(s => s.lineId === ol.lineId);
    let grossShipped = 0;
    let returned = 0;
    let lastClosingShipmentId: string | null = null;
    for (const ev of events) {
      if (ev.deliveryDate && ev.deliveryDate < ev.shipDate) {
        earlyDeliveryWarnings.push(ev.shipmentId);
      }
      let mult = 1;
      if (ev.unit && ol.unit && ev.unit !== ol.unit) {
        const key = `${ev.unit}->${ol.unit}`;
        if (!(key in conversions)) {
          missingMultiplierLines.push(ol.lineId);
          continue;
        }
        mult = conversions[key];
      }
      const normQty = ev.qty * mult;
      if (ev.isReturn) returned += Math.abs(normQty);
      else grossShipped += normQty;
      if (grossShipped - returned >= ol.orderedQty && !lastClosingShipmentId) {
        lastClosingShipmentId = ev.shipmentId;
      }
    }
    const netShipped = Number((grossShipped - returned).toFixed(4));
    const overShipped = Math.max(0, Number((netShipped - ol.orderedQty).toFixed(4)));
    const pendingQty = Math.max(0, Number((ol.orderedQty - netShipped).toFixed(4)));
    return {
      lineId: ol.lineId,
      orderedQty: ol.orderedQty,
      grossShipped,
      returned,
      netShipped,
      overShipped,
      pendingQty,
      shipmentCount: events.filter(e => !e.isReturn).length,
      closedByShipmentId: pendingQty === 0 ? lastClosingShipmentId : null,
    };
  });

  return {
    lines: results,
    missingMultiplierLines: [...new Set(missingMultiplierLines)],
    earlyDeliveryWarnings: [...new Set(earlyDeliveryWarnings)],
  };
}

// İki ISO takvim günü arasındaki gün (veya yalnız iş günü + tekilleştirilmiş tatil) sayısını hesaplar.
function countCalendarOrBusinessDays(startIso: string, endIso: string, holidays: Set<string>, businessDaysOnly: boolean): number {
  const start = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  if (end.getTime() === start.getTime()) return 0;
  const sign = end > start ? 1 : -1;
  const cur = new Date(sign > 0 ? start : end);
  const stop = sign > 0 ? end : start;
  let count = 0;
  while (cur < stop) {
    cur.setUTCDate(cur.getUTCDate() + 1);
    const dow = cur.getUTCDay();
    const iso = cur.toISOString().slice(0, 10);
    if (businessDaysOnly && (dow === 0 || dow === 6 || holidays.has(iso))) continue;
    count += 1;
  }
  return count * sign;
}

// 0045/041-050: İlk ve tam teslim gecikmesini, hafta sonu/tatil hariç iş günlerini ve tedarikçi OTIF oranını çıkarır.
export function evaluateLeadTimes(
  orders: readonly {
    orderId: string;
    supplier: string;
    promisedDate: string;
    firstDeliveryDate?: string | null;
    fullDeliveryDate?: string | null;
  }[],
  holidayRanges: readonly string[],
  options: { businessDaysOnly?: boolean; cutoffDate?: string } = {},
) {
  const holidays = new Set(holidayRanges); // Örtüşen/yinelenen tatiller tek gün sayılır
  const bySupplier = new Map<string, { onTime: number; total: number }>();

  const rows = orders.map(o => {
    const firstDelay = o.firstDeliveryDate
      ? countCalendarOrBusinessDays(o.promisedDate, o.firstDeliveryDate, holidays, Boolean(options.businessDaysOnly))
      : null;
    const endDate = o.fullDeliveryDate ?? options.cutoffDate ?? null;
    const fullDelay = endDate
      ? countCalendarOrBusinessDays(o.promisedDate, endDate, holidays, Boolean(options.businessDaysOnly))
      : null;
    const classification = !o.fullDeliveryDate
      ? "open"
      : fullDelay !== null && fullDelay < 0
        ? "early"
        : fullDelay === 0
          ? "on-time"
          : "late";

    if (!bySupplier.has(o.supplier)) bySupplier.set(o.supplier, { onTime: 0, total: 0 });
    const sup = bySupplier.get(o.supplier)!;
    if (o.fullDeliveryDate) {
      sup.total += 1;
      if (classification === "on-time" || classification === "early") sup.onTime += 1;
    }

    return { orderId: o.orderId, supplier: o.supplier, firstDelay, fullDelay, classification };
  });

  const supplierOtif = Object.fromEntries(
    [...bySupplier.entries()].map(([sup, stat]) => [
      sup,
      stat.total > 0 ? Number(((stat.onTime / stat.total) * 100).toFixed(2)) : null,
    ]),
  );

  return { uniqueHolidayCount: holidays.size, rows, supplierOtif };
}

// 0045/051-060: İade neden sözlüğü, çoklu nedende çift sayım engeli, satıştan geçen gün ve kaynak eksikliği ayrımı.
export function analyzeReturnReasons(
  returns: readonly {
    returnId: string;
    lineId?: string;
    saleDate?: string | null;
    returnDate: string;
    qty: number;
    amount: number;
    reasonCodes: string[];
  }[],
  dictionary: Record<string, string>,
  overrides: Record<string, string[]> = {},
) {
  const unmatchedCodes = new Set<string>();
  const excludedMissingSource: string[] = [];
  const groupTotals: Record<string, { qty: number; amount: number; uniqueReturns: number }> = {};
  let validReturnCount = 0;

  const items = returns.map(r => {
    const activeCodes = overrides[r.returnId] ?? r.reasonCodes;
    const labels = activeCodes.map(code => {
      if (!(code in dictionary)) {
        unmatchedCodes.add(code);
        return `unmatched:${code}`;
      }
      return dictionary[code];
    });
    const daysSinceSale = r.saleDate
      ? Math.round((Date.parse(`${r.returnDate}T00:00:00Z`) - Date.parse(`${r.saleDate}T00:00:00Z`)) / 86_400_000)
      : null;

    if (!r.saleDate || !r.lineId) {
      excludedMissingSource.push(r.returnId);
    } else {
      validReturnCount += 1;
    }

    const shareQty = activeCodes.length > 0 ? r.qty / activeCodes.length : r.qty;
    const shareAmt = activeCodes.length > 0 ? r.amount / activeCodes.length : r.amount;
    for (const label of new Set(labels)) {
      if (!groupTotals[label]) groupTotals[label] = { qty: 0, amount: 0, uniqueReturns: 0 };
      groupTotals[label].qty = Number((groupTotals[label].qty + shareQty).toFixed(4));
      groupTotals[label].amount = Number((groupTotals[label].amount + shareAmt).toFixed(2));
      groupTotals[label].uniqueReturns += 1;
    }

    return { returnId: r.returnId, labels, daysSinceSale, includedInRate: Boolean(r.saleDate && r.lineId) };
  });

  const allocatedSum = Number(Object.values(groupTotals).reduce((s, g) => s + g.amount, 0).toFixed(2));
  const rawSum = Number(returns.reduce((s, r) => s + r.amount, 0).toFixed(2));

  return {
    items,
    uniqueReturnCount: returns.length,
    validReturnCount,
    excludedMissingSource,
    unmatchedCodes: [...unmatchedCodes],
    groupTotals,
    noDoubleCounting: Math.abs(allocatedSum - rawSum) <= 0.01,
  };
}

// 0045/061-070: Ağırlık, hacim veya değere göre masraf/indirim dağıtımı; artık kuruşlar sabit sırayla dağıtılır.
export function allocateLandedCost(
  totalCents: number,
  items: readonly { id: string; qty: number; weight: number; volume: number; value: number; unitCostBefore?: number }[],
  method: "weight" | "volume" | "value",
  pinnedCents: Record<string, number> = {},
) {
  let pool = totalCents;
  const freeItems = items.filter(it => {
    if (it.id in pinnedCents) {
      pool -= pinnedCents[it.id];
      return false;
    }
    return true;
  });

  const basisSum = freeItems.reduce((s, it) => s + Math.max(0, it[method]), 0);
  if (freeItems.length > 0 && basisSum === 0) {
    return { stopped: true, reason: "zero-allocation-basis", allocations: [] as Array<{ id: string; cents: number; unitCostAfter: number | null }> };
  }

  const sign = pool < 0 ? -1 : 1;
  const absPool = Math.abs(pool);
  const rawShares = freeItems.map(it => (absPool * Math.max(0, it[method])) / basisSum);
  const floored = rawShares.map(v => Math.floor(v));
  let remainder = absPool - floored.reduce((a, b) => a + b, 0);

  // Sabit deterministik sıra: en büyük kesir, eşitlikte girdi sırası (100 kuruş / 3 = [34, 33, 33])
  const order = rawShares
    .map((v, idx) => ({ idx, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
  for (let i = 0; i < order.length && remainder > 0; i += 1) {
    floored[order[i].idx] += 1;
    remainder -= 1;
  }

  const freeMap = new Map(freeItems.map((it, i) => [it.id, floored[i] * sign]));
  const allocations = items.map(it => {
    const cents = it.id in pinnedCents ? pinnedCents[it.id] : freeMap.get(it.id) ?? 0;
    const unitCostAfter = it.unitCostBefore !== undefined && it.qty > 0
      ? Number((it.unitCostBefore + cents / 100 / it.qty).toFixed(4))
      : null;
    return { id: it.id, cents, unitCostAfter };
  });

  return {
    stopped: false,
    reason: null,
    totalAllocatedCents: allocations.reduce((s, a) => s + a.cents, 0),
    allocations,
  };
}

// 0045/071-080: İç içe paket/set ağacını açar, döngüyü reddeder, eksik alt ürünü listeler ve ortak bileşenleri toplar.
export function explodeKitBom(
  kits: Record<string, Array<{ child: string; qty: number }>>,
  orders: readonly { code: string; qty: number; disassembled?: boolean }[],
  knownParts: readonly string[],
) {
  const known = new Set(knownParts);
  const requiredByPart: Record<string, number> = {};
  const parentLinksByChild: Record<string, string[]> = {};
  const missingChildren = new Set<string>();
  let cycleDetected: string | null = null;

  const visit = (code: string, mult: number, path: string[]) => {
    if (path.includes(code)) {
      cycleDetected = [...path, code].join(" -> ");
      return;
    }
    const children = kits[code];
    if (!children) {
      if (!known.has(code)) missingChildren.add(code);
      requiredByPart[code] = (requiredByPart[code] ?? 0) + mult;
      return;
    }
    for (const c of children) {
      if (!parentLinksByChild[c.child]) parentLinksByChild[c.child] = [];
      if (!parentLinksByChild[c.child].includes(code)) parentLinksByChild[c.child].push(code);
      visit(c.child, mult * c.qty, [...path, code]);
      if (cycleDetected) return;
    }
  };

  for (const ord of orders) {
    visit(ord.code, ord.disassembled ? -Math.abs(ord.qty) : ord.qty, []);
    if (cycleDetected) {
      return { stoppedCycle: true, cyclePath: cycleDetected, requiredByPart: {}, missingChildren: [] as string[], parentLinksByChild };
    }
  }

  return {
    stoppedCycle: false,
    cyclePath: null,
    requiredByPart,
    missingChildren: [...missingChildren],
    parentLinksByChild,
  };
}

// 0045/081-090: Kesim saati sonrası hareketleri ayırır, sayılmayanla sıfır stoku ayırır, depo farklarının birbirini silmesini önler.
export function evaluateInventoryCount(input: {
  cutoffIso: string;
  moves: readonly { id: string; timestampIso: string }[];
  expectedByLocSku: Record<string, number>; // `${warehouse}::${sku}`
  round1: Record<string, number>;
  round2?: Record<string, number>;
  toleranceByLocSku?: Record<string, number>;
  locations: readonly string[];
  countedLocations: readonly string[];
}) {
  const afterCutoffMoves = input.moves.filter(m => m.timestampIso > input.cutoffIso).map(m => m.id);
  const recountKeys: string[] = [];
  const uncountedKeys: string[] = [];
  const varianceByWarehouse: Record<string, number> = {};
  const details: Array<{ key: string; warehouse: string; expected: number; counted: number | null; diff: number | null; exceedsTolerance: boolean }> = [];

  for (const [key, expected] of Object.entries(input.expectedByLocSku)) {
    const warehouse = key.split("::")[0];
    const counted = key in (input.round2 ?? {}) ? input.round2![key] : key in input.round1 ? input.round1[key] : null;
    if (counted === null) {
      uncountedKeys.push(key);
      details.push({ key, warehouse, expected, counted: null, diff: null, exceedsTolerance: false });
      continue;
    }
    const diff = counted - expected;
    const tol = input.toleranceByLocSku?.[key] ?? 0;
    const exceedsTolerance = Math.abs(diff) > tol;
    if (exceedsTolerance) recountKeys.push(key);
    varianceByWarehouse[warehouse] = (varianceByWarehouse[warehouse] ?? 0) + diff;
    details.push({ key, warehouse, expected, counted, diff, exceedsTolerance });
  }

  const uniqueLocations = new Set(input.locations);
  const uniqueCounted = new Set(input.countedLocations.filter(l => uniqueLocations.has(l)));
  const completionPct = uniqueLocations.size > 0
    ? Number(((uniqueCounted.size / uniqueLocations.size) * 100).toFixed(2))
    : 0;

  return {
    afterCutoffMoves,
    uncountedKeys,
    recountKeys,
    varianceByWarehouse,
    hasOppositeSignWarehouses: Object.values(varianceByWarehouse).some(v => v > 0) && Object.values(varianceByWarehouse).some(v => v < 0),
    completionPct,
    details,
  };
}

// 0045/091-100: Depolar arası transfer zinciri; tek taraflı, kısmi, aynı depo, kağıt üzerinde kapanan eksik transfer ve çift sayım engeli.
export function reconcileWarehouseTransfers(
  transfers: readonly {
    transferId: string;
    fromWarehouse: string;
    toWarehouse: string;
    outQty: number;
    inQty: number | null;
    shipDate: string;
    closedOnPaper?: boolean;
    lossReason?: string;
    orderRevision?: string;
  }[],
  cutoffIso: string,
) {
  const cutoffMs = Date.parse(`${cutoffIso.slice(0, 10)}T00:00:00Z`);
  const oneSided: string[] = [];
  const sameWarehouseReturns: string[] = [];
  const paperClosedShortfalls: Array<{ transferId: string; missingQty: number; lossReason: string | null }> = [];
  let totalInTransit = 0;

  const items = transfers.map(tr => {
    if (tr.fromWarehouse === tr.toWarehouse) sameWarehouseReturns.push(tr.transferId);
    const received = tr.inQty ?? 0;
    const remaining = Math.max(0, tr.outQty - received);
    if (tr.inQty === null) oneSided.push(tr.transferId);
    if (tr.closedOnPaper && remaining > 0) {
      paperClosedShortfalls.push({ transferId: tr.transferId, missingQty: remaining, lossReason: tr.lossReason ?? null });
    }
    if (!tr.closedOnPaper) totalInTransit += remaining;
    const ageDays = Math.max(0, Math.round((cutoffMs - Date.parse(`${tr.shipDate}T00:00:00Z`)) / 86_400_000));
    return {
      transferId: tr.transferId,
      remaining,
      ageDays,
      orderRevision: tr.orderRevision ?? null,
      globalStockDelta: 0, // Depolar arası transfer genel stoku artırmaz
    };
  });

  return { items, oneSided, sameWarehouseReturns, paperClosedShortfalls, totalInTransit };
}
