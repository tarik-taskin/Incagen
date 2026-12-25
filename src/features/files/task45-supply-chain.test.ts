import { describe, expect, it } from "vitest";
import {
  allocateLandedCost,
  analyzeReturnReasons,
  buildDocumentChain,
  evaluateInventoryCount,
  evaluateLeadTimes,
  explodeKitBom,
  intakeDocuments,
  reconcileOrderRevisions,
  reconcilePartialShipments,
  reconcileWarehouseTransfers,
} from "./task45-supply-chain";

describe("TASK-0045/001-100 supply chain modules", () => {
  it("001-010: intakes 3 files, flags cross-file duplicates, keeps multi-currency intact, separates unknown/missing/cancelled", () => {
    const res = intakeDocuments([
      { fileId: "f1", row: 2, docNumber: "SIP-1", amount: 100, currency: "TRY" },
      { fileId: "f1", row: 3, docNumber: "SIP-1", amount: 50, currency: "USD" },
      { fileId: "f2", row: 2, docNumber: "SIP-1", amount: 100, currency: "TRY" },
      { fileId: "f2", row: 3, docNumber: "SIP-2", cancelled: true },
      { fileId: "f2", row: 4, docNumber: "" },
      { fileId: "f3", row: 2, docNumber: "X-1" },
    ], { f1: "order", f2: "order", f3: "unknown" });

    expect(res.acceptedCount).toBe(1);
    expect(res.accepted[0].multiCurrency).toBe(true);
    expect(res.crossFileDuplicates).toEqual([{ docNumber: "SIP-1", files: ["f1", "f2"] }]);
    expect(res.rejected).toEqual([{ docNumber: "SIP-2", reason: "cancelled" }]);
    expect(res.missingDocNumberCount).toBe(1);
    expect(res.unknownQueue).toHaveLength(1);
  });

  it("011-020: links quote-order-shipment-invoice, blocks self-link, reverse link, drops deleted, previews delta", () => {
    const chain = buildDocumentChain([
      { id: "Q1", type: "quote", total: 100 },
      { id: "O1", type: "order", total: 120 },
      { id: "O2", type: "order", total: 150 },
      { id: "I1", type: "invoice", total: 120 },
      { id: "DEL", type: "shipment", total: 120, deleted: true },
    ], [
      { fromId: "Q1", toId: "O1" },
      { fromId: "O1", toId: "O1" },
      { fromId: "I1", toId: "Q1" },
      { fromId: "O1", toId: "DEL" },
      { fromId: "O1", toId: "I1" },
      { fromId: "O2", toId: "I1" },
    ]);

    expect(chain.selfLinksBlocked).toHaveLength(1);
    expect(chain.reverseLinks).toHaveLength(1);
    expect(chain.droppedDeletedLinks).toHaveLength(1);
    expect(chain.invoicesWithoutDelivery).toEqual(["I1"]);
    expect(chain.ambiguousMultiParent[0].candidateParents).toEqual(["O1", "O2"]);
    expect(chain.previewLinkChangeImpact("O1", "O2").deltaTotal).toBe(30);
  });

  it("021-030: orders V1, V2, V10 naturally, detects conflicts, removed/added lines, price changes, and missing versions", () => {
    const res = reconcileOrderRevisions([
      { orderNumber: "S1", revisionLabel: "V10", lines: [{ sku: "A", qty: 5, unitPrice: 12 }, { sku: "C", qty: 1, unitPrice: 5 }] },
      { orderNumber: "S1", revisionLabel: "V1", lines: [{ sku: "A", qty: 2, unitPrice: 10 }, { sku: "B", qty: 3, unitPrice: 4 }] },
      { orderNumber: "S1", revisionLabel: "V2", cancelled: true, lines: [{ sku: "A", qty: 4, unitPrice: 10 }] },
    ]);
    expect(res.orderedLabels).toEqual(["V1", "V2", "V10"]);
    expect(res.removedSkus).toEqual(["B"]);
    expect(res.addedSkus).toEqual(["C"]);
    expect(res.priceChanges).toEqual([{ sku: "A", from: 10, to: 12 }]);
    expect(res.reopenedAfterCancel).toBe(true);

    expect(reconcileOrderRevisions([{ orderNumber: "S1", revisionLabel: null, lines: [] }]).stoppedMissingVersion).toBe(true);
  });

  it("031-040: balances 10 order = 4+7 shipped - 1 returned = 0 pending", () => {
    const res = reconcilePartialShipments(
      [{ lineId: "L1", orderedQty: 10, unit: "pcs" }],
      [
        { shipmentId: "SH1", lineId: "L1", shipDate: "2026-01-05", deliveryDate: "2026-01-04", qty: 4, unit: "pcs" },
        { shipmentId: "SH2", lineId: "L1", shipDate: "2026-01-05", qty: 7, unit: "pcs" },
        { shipmentId: "RT1", lineId: "L1", shipDate: "2026-01-06", qty: 1, unit: "pcs", isReturn: true },
      ],
    );
    expect(res.lines[0]).toMatchObject({ grossShipped: 11, returned: 1, netShipped: 10, overShipped: 0, pendingQty: 0, shipmentCount: 2 });
    expect(res.earlyDeliveryWarnings).toEqual(["SH1"]);
  });

  it("041-050: handles weekend spillover and deduplicated holidays in business-day lead time", () => {
    const res = evaluateLeadTimes([
      { orderId: "O1", supplier: "S1", promisedDate: "2026-01-02", fullDeliveryDate: "2026-01-05" }, // Fri -> Mon = 1 business day
    ], ["2026-01-05", "2026-01-05"], { businessDaysOnly: true });
    expect(res.uniqueHolidayCount).toBe(1);
    expect(res.rows[0].fullDelay).toBe(0);
    expect(res.supplierOtif.S1).toBe(100);
  });

  it("051-060: preserves multi-reason single return without double counting totals", () => {
    const res = analyzeReturnReasons([
      { returnId: "R1", lineId: "L1", saleDate: "2026-01-01", returnDate: "2026-01-11", qty: 2, amount: 100, reasonCodes: ["DMG", "UNKNOWN"] },
      { returnId: "R2", returnDate: "2026-01-12", qty: 1, amount: 50, reasonCodes: ["DMG"] },
    ], { DMG: "Damaged" });
    expect(res.uniqueReturnCount).toBe(2);
    expect(res.validReturnCount).toBe(1);
    expect(res.unmatchedCodes).toEqual(["UNKNOWN"]);
    expect(res.noDoubleCounting).toBe(true);
    expect(res.items[0].daysSinceSale).toBe(10);
  });

  it("061-070: splits 100 cents across 3 equal items deterministically with zero loss", () => {
    const split = allocateLandedCost(100, [
      { id: "A", qty: 1, weight: 1, volume: 1, value: 1 },
      { id: "B", qty: 1, weight: 1, volume: 1, value: 1 },
      { id: "C", qty: 1, weight: 1, volume: 1, value: 1 },
    ], "weight");
    expect(split.allocations.map(a => a.cents)).toEqual([34, 33, 33]);
    expect(split.totalAllocatedCents).toBe(100);

    expect(allocateLandedCost(100, [{ id: "A", qty: 1, weight: 0, volume: 0, value: 0 }], "weight").stopped).toBe(true);
  });

  it("071-080: aggregates shared components across 2 kits and rejects BOM cycles", () => {
    const ok = explodeKitBom(
      { K1: [{ child: "P1", qty: 2 }], K2: [{ child: "P1", qty: 3 }, { child: "MISSING", qty: 1 }] },
      [{ code: "K1", qty: 2 }, { code: "K2", qty: 1 }],
      ["P1"],
    );
    expect(ok.requiredByPart.P1).toBe(7);
    expect(ok.missingChildren).toEqual(["MISSING"]);

    const cyc = explodeKitBom({ A: [{ child: "B", qty: 1 }], B: [{ child: "A", qty: 1 }] }, [{ code: "A", qty: 1 }], []);
    expect(cyc.stoppedCycle).toBe(true);
  });

  it("081-090: keeps opposite-sign warehouse variances separate and distinguishes uncounted vs zero", () => {
    const inv = evaluateInventoryCount({
      cutoffIso: "2026-01-10T12:00:00Z",
      moves: [{ id: "M1", timestampIso: "2026-01-10T13:00:00Z" }],
      expectedByLocSku: { "W1::A": 10, "W2::A": 10, "W2::B": 5 },
      round1: { "W1::A": 12, "W2::A": 8 },
      locations: ["L1", "L2"],
      countedLocations: ["L1", "L1"],
    });
    expect(inv.afterCutoffMoves).toEqual(["M1"]);
    expect(inv.uncountedKeys).toEqual(["W2::B"]);
    expect(inv.hasOppositeSignWarehouses).toBe(true);
    expect(inv.completionPct).toBe(50);
  });

  it("091-100: flags one-sided transfers and paper-closed shortfalls without inflating global stock", () => {
    const tr = reconcileWarehouseTransfers([
      { transferId: "T1", fromWarehouse: "W1", toWarehouse: "W2", outQty: 10, inQty: null, shipDate: "2026-01-01" },
      { transferId: "T2", fromWarehouse: "W1", toWarehouse: "W2", outQty: 10, inQty: 7, shipDate: "2026-01-02", closedOnPaper: true, lossReason: "damaged" },
    ], "2026-01-10");
    expect(tr.oneSided).toEqual(["T1"]);
    expect(tr.paperClosedShortfalls).toEqual([{ transferId: "T2", missingQty: 3, lossReason: "damaged" }]);
    expect(tr.items.every(i => i.globalStockDelta === 0)).toBe(true);
  });
});
