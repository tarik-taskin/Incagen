// TASK-0042/101-120: Stok hareket defteri (açılış + giriş − çıkış) ve depolar arası transfer uzlaştırması.
export type InventoryMovementType = "opening" | "in" | "out" | "adjustment";

export interface InventoryMovementRow {
  rowId: string;
  warehouse: string;
  sku: string;
  date: string; // YYYY-MM-DD
  type: InventoryMovementType;
  qty: number;
  unit?: string;
  deliveryNoteId?: string;
  hasTimestamp?: boolean;
  conversionFactor?: number;
}

export interface InventoryLedgerSummary {
  warehouseSkuBalances: Record<string, number | null>;
  quarantinedDuplicateNoteIds: string[];
  quarantinedUnitlessRowIds: string[];
  firstNegativeTransitions: Array<{ key: string; rowId: string; date: string; balance: number }>;
  intradayAmbiguousKeys: string[];
  missingOpeningKeys: string[];
  invalidConversionRowIds: string[];
}

// 0042/101-110: Açılış, giriş, çıkış ve sayım düzeltmelerinden depo bazlı bakiye ve istisna listesini üretir.
export function computeInventoryLedger(
  movements: readonly InventoryMovementRow[],
  options?: { codeMap?: Record<string, InventoryMovementType> },
): InventoryLedgerSummary {
  const seenNoteKeys = new Set<string>();
  const quarantinedDuplicateNoteIds: string[] = [];
  const quarantinedUnitlessRowIds: string[] = [];
  const invalidConversionRowIds: string[] = [];
  const openingPresent = new Set<string>();
  const balances = new Map<string, number>();
  const firstNegativeTransitions: Array<{ key: string; rowId: string; date: string; balance: number }> = [];
  const negativeFlagged = new Set<string>();
  const dateCounts = new Map<string, number>();
  const dateUntimed = new Set<string>();
  const allKeys = new Set<string>();

  for (const raw of movements) {
    const type = options?.codeMap?.[raw.type] ?? raw.type;
    const key = `${raw.warehouse}::${raw.sku}`;
    allKeys.add(key);

    if (!raw.unit || raw.unit.trim() === "") {
      quarantinedUnitlessRowIds.push(raw.rowId);
      continue;
    }

    if (raw.deliveryNoteId) {
      const noteKey = `${key}::${raw.deliveryNoteId}::${type}`;
      if (seenNoteKeys.has(noteKey)) {
        quarantinedDuplicateNoteIds.push(raw.rowId);
        continue;
      }
      seenNoteKeys.add(noteKey);
    }

    const factor = raw.conversionFactor ?? 1;
    if (!Number.isFinite(factor) || factor <= 0) {
      invalidConversionRowIds.push(raw.rowId);
      continue;
    }

    const dateKey = `${key}::${raw.date}`;
    dateCounts.set(dateKey, (dateCounts.get(dateKey) ?? 0) + 1);
    if (raw.hasTimestamp === false) dateUntimed.add(dateKey);

    const qty = raw.qty * factor;
    if (type === "opening") {
      openingPresent.add(key);
      balances.set(key, (balances.get(key) ?? 0) + qty);
      continue;
    }

    const delta = type === "out" ? -Math.abs(qty) : qty;
    const next = Number(((balances.get(key) ?? 0) + delta).toFixed(4));
    balances.set(key, next);
    if (openingPresent.has(key) && next < 0 && !negativeFlagged.has(key)) {
      negativeFlagged.add(key);
      firstNegativeTransitions.push({ key, rowId: raw.rowId, date: raw.date, balance: next });
    }
  }

  const intradayAmbiguousKeys: string[] = [];
  for (const [dateKey, count] of dateCounts.entries()) {
    if (count > 1 && dateUntimed.has(dateKey)) intradayAmbiguousKeys.push(dateKey);
  }

  const warehouseSkuBalances: Record<string, number | null> = {};
  const missingOpeningKeys: string[] = [];
  for (const key of allKeys) {
    if (!openingPresent.has(key)) {
      missingOpeningKeys.push(key);
      warehouseSkuBalances[key] = null;
    } else {
      warehouseSkuBalances[key] = balances.get(key) ?? 0;
    }
  }

  return {
    warehouseSkuBalances,
    quarantinedDuplicateNoteIds,
    quarantinedUnitlessRowIds,
    firstNegativeTransitions,
    intradayAmbiguousKeys,
    missingOpeningKeys,
    invalidConversionRowIds,
  };
}

export interface WarehouseTransferLeg {
  transferId: string;
  direction: "dispatch" | "receipt";
  fromWarehouse: string;
  toWarehouse: string;
  qty: number;
  dateMs: number;
  period: string; // YYYY-MM
}

export interface TransferReconciliationItem {
  transferId: string;
  status: "balanced" | "in-transit" | "partial" | "over-receipt" | "missing-leg" | "same-warehouse";
  dispatchedQty: number;
  receivedQty: number;
  inTransitQty: number;
  overReceiptQty: number;
  transitDays: number | null;
  carriesOverToNextPeriod: boolean;
}

// 0042/111-120: Transfer numarasıyla sevk ve teslim bacaklarını eşler, yoldaki/kısmi/fazla ve dönem aşan miktarları ayırır.
export function reconcileWarehouseTransfers(legs: readonly WarehouseTransferLeg[], reportPeriod: string) {
  const grouped = new Map<string, WarehouseTransferLeg[]>();
  for (const leg of legs) {
    const arr = grouped.get(leg.transferId) ?? [];
    arr.push(leg);
    grouped.set(leg.transferId, arr);
  }

  const items: TransferReconciliationItem[] = [];
  let internalEliminatedQty = 0;

  for (const [transferId, group] of grouped.entries()) {
    const dispatches = group.filter(g => g.direction === "dispatch");
    const receipts = group.filter(g => g.direction === "receipt");
    const dispatchedQty = dispatches.reduce((sum, g) => sum + g.qty, 0);
    const receivedQty = receipts.reduce((sum, g) => sum + g.qty, 0);
    const sameWarehouse = group.some(g => g.fromWarehouse === g.toWarehouse);
    const dispatchPeriod = dispatches[0]?.period;
    const receiptPeriod = receipts[0]?.period;
    const carriesOverToNextPeriod = Boolean(
      !sameWarehouse && dispatchPeriod && dispatchPeriod <= reportPeriod && (!receiptPeriod || receiptPeriod > reportPeriod)
    );
    const transitDays =
      dispatches.length > 0 && receipts.length > 0
        ? Number(((Math.max(...receipts.map(r => r.dateMs)) - Math.min(...dispatches.map(d => d.dateMs))) / 86_400_000).toFixed(2))
        : null;

    let status: TransferReconciliationItem["status"] = "balanced";
    if (sameWarehouse) status = "same-warehouse";
    else if (dispatches.length === 0 || (receipts.length === 0 && !carriesOverToNextPeriod)) status = "missing-leg";
    else if (receivedQty === 0) status = "in-transit";
    else if (receivedQty < dispatchedQty) status = "partial";
    else if (receivedQty > dispatchedQty) status = "over-receipt";

    if (!sameWarehouse && dispatches.length > 0 && receipts.length > 0) {
      internalEliminatedQty += Math.min(dispatchedQty, receivedQty);
    }

    items.push({
      transferId,
      status,
      dispatchedQty,
      receivedQty,
      inTransitQty: sameWarehouse ? 0 : Math.max(0, dispatchedQty - receivedQty),
      overReceiptQty: Math.max(0, receivedQty - dispatchedQty),
      transitDays,
      carriesOverToNextPeriod,
    });
  }

  return {
    items,
    internalEliminatedQty,
    inTransitTotal: items.reduce((sum, i) => sum + i.inTransitQty, 0),
    missingLegIds: items.filter(i => i.status === "missing-leg").map(i => i.transferId),
    carryOverIds: items.filter(i => i.carriesOverToNextPeriod).map(i => i.transferId),
  };
}
