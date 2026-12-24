import { describe, expect, it } from "vitest";
import { computeInventoryLedger, reconcileWarehouseTransfers } from "./inventory-ledger";
import { evaluateFilterGroup, suggestLocalMetrics } from "./exploration-and-filters";
import { buildPeriodCalendar, reconcileOrdersAndPayments } from "./order-reconciliation-and-calendar";

describe("Wave 10 modules (0042/101-120, 0043/101-120)", () => {
  it("0042/101-110: computes 100 + 35 - 42 = 93, quarantines duplicates and unitless rows, flags negative balance and missing opening", () => {
    const ledger = computeInventoryLedger([
      { rowId: "r1", warehouse: "W1", sku: "A", date: "2026-01-01", type: "opening", qty: 100, unit: "pcs" },
      { rowId: "r2", warehouse: "W1", sku: "A", date: "2026-01-02", type: "in", qty: 35, unit: "pcs", deliveryNoteId: "N1", hasTimestamp: false },
      { rowId: "r3", warehouse: "W1", sku: "A", date: "2026-01-02", type: "in", qty: 35, unit: "pcs", deliveryNoteId: "N1", hasTimestamp: false },
      { rowId: "r4", warehouse: "W1", sku: "A", date: "2026-01-03", type: "out", qty: 42, unit: "pcs" },
      { rowId: "r5", warehouse: "W1", sku: "A", date: "2026-01-04", type: "out", qty: 5, unit: "" },
      { rowId: "r6", warehouse: "W2", sku: "B", date: "2026-01-01", type: "out", qty: 10, unit: "pcs" },
      { rowId: "r7", warehouse: "W1", sku: "C", date: "2026-01-01", type: "opening", qty: 5, unit: "pcs" },
      { rowId: "r8", warehouse: "W1", sku: "C", date: "2026-01-02", type: "out", qty: 8, unit: "pcs" },
    ]);

    expect(ledger.warehouseSkuBalances["W1::A"]).toBe(93);
    expect(ledger.warehouseSkuBalances["W2::B"]).toBeNull();
    expect(ledger.missingOpeningKeys).toEqual(["W2::B"]);
    expect(ledger.quarantinedDuplicateNoteIds).toEqual(["r3"]);
    expect(ledger.quarantinedUnitlessRowIds).toEqual(["r5"]);
    expect(ledger.firstNegativeTransitions).toEqual([
      { key: "W1::C", rowId: "r8", date: "2026-01-02", balance: -3 },
    ]);
  });

  it("0042/111-120: reconciles in-transit, partial, over-receipt, same-warehouse, missing-leg, and cross-period transfers", () => {
    const t0 = Date.UTC(2026, 0, 10);
    const t3 = Date.UTC(2026, 0, 13);
    const rec = reconcileWarehouseTransfers(
      [
        { transferId: "T1", direction: "dispatch", fromWarehouse: "W1", toWarehouse: "W2", qty: 50, dateMs: t0, period: "2026-01" },
        { transferId: "T1", direction: "receipt", fromWarehouse: "W1", toWarehouse: "W2", qty: 50, dateMs: t3, period: "2026-01" },
        { transferId: "T2", direction: "dispatch", fromWarehouse: "W1", toWarehouse: "W2", qty: 20, dateMs: t0, period: "2026-01" },
        { transferId: "T2", direction: "receipt", fromWarehouse: "W1", toWarehouse: "W2", qty: 12, dateMs: t3, period: "2026-01" },
        { transferId: "T3", direction: "dispatch", fromWarehouse: "W1", toWarehouse: "W2", qty: 10, dateMs: t0, period: "2026-01" },
        { transferId: "T4", direction: "dispatch", fromWarehouse: "W1", toWarehouse: "W1", qty: 5, dateMs: t0, period: "2026-01" },
      ],
      "2026-01",
    );
    expect(rec.internalEliminatedQty).toBe(62);
    expect(rec.inTransitTotal).toBe(18);
    expect(rec.carryOverIds).toEqual(["T3"]);
    expect(rec.items.find(i => i.transferId === "T1")?.transitDays).toBe(3);
    expect(rec.items.find(i => i.transferId === "T2")?.status).toBe("partial");
    expect(rec.items.find(i => i.transferId === "T4")?.status).toBe("same-warehouse");
  });

  it("0043/101-120: suggests local metrics with zero paid jobs and evaluates AND/OR/negated/conflicting filter rules", () => {
    const m = suggestLocalMetrics(
      [
        { name: "Bölge", kind: "category" },
        { name: "Tutar", kind: "numeric" },
      ],
      [["Ege", 100], ["Ege", 50], ["Marmara", 200]],
      ["trend-by-date"],
    );
    expect(m.paidJobsTriggered).toBe(0);
    expect(m.suggestions.find(s => s.id === "total-by-group")?.sampleSummary).toBe("Ege: 150");
    expect(m.suggestions.find(s => s.id === "trend-by-date")?.missingKinds).toEqual(["date"]);
    expect(m.invalidatedFavorites).toEqual(["trend-by-date"]);

    const f = evaluateFilterGroup(
      [["Ege", 100], ["Marmara", 20], ["", 80]],
      [
        { id: "r1", columnIndex: 0, columnName: "Bölge", operator: "contains", value: "ege" },
        { id: "r2", columnIndex: 1, columnName: "Tutar", operator: "between", min: 50, max: 150 },
        { id: "r3", columnIndex: 1, columnName: "Tutar", operator: "between", min: 90, max: 10, disabled: true },
      ],
      "all",
    );
    expect(f.matchedIndices).toEqual([0]);
    expect(f.droppedPerRule).toEqual({ r1: 2, r2: 1 });
    expect(f.conflicts).toEqual([]);
  });

  it("0041/161-180: reconciles partial payments/refunds excluding currency mismatch and builds calendar with missing months & leap-day note", () => {
    const tDue = Date.UTC(2026, 0, 1);
    const tPay = Date.UTC(2026, 0, 5);
    const tCutoff = Date.UTC(2026, 1, 10); // 40 days overdue

    const rec = reconcileOrdersAndPayments(
      [
        { orderId: "O1", amount: 100, currency: "TRY", dueDateMs: tDue },
        { orderId: "O2", amount: 200, currency: "TRY", dueDateMs: tDue },
        { orderId: "O3", amount: 50, currency: "USD", dueDateMs: tDue },
      ],
      [
        { paymentId: "P1", orderId: "O1", amount: 60, currency: "TRY", paidDateMs: tPay },
        { paymentId: "P2", orderId: "O1", amount: 20, currency: "TRY", paidDateMs: tPay, isRefund: true },
        { paymentId: "P3", orderId: "O2", amount: 250, currency: "TRY", paidDateMs: tPay },
        { paymentId: "P4", orderId: "O3", amount: 50, currency: "TRY", paidDateMs: tPay },
      ],
      tCutoff,
    );
    expect(rec.excludedCurrencyOrderIds).toEqual(["O3"]);
    expect(rec.reconciles).toBe(true);
    expect(rec.rows.find(r => r.orderId === "O1")).toMatchObject({ netPaid: 40, openBalance: 60, status: "underpaid", agingBucket: "31-60" });
    expect(rec.rows.find(r => r.orderId === "O2")).toMatchObject({ netPaid: 250, openBalance: -50, status: "overpaid", agingBucket: "current" });

    const cal = buildPeriodCalendar(
      [
        { date: "2024-01-01", value: 10 },
        { date: "2024-02-29", value: 20 },
        { date: "2024-04-02", value: 30 },
        { date: "2024-12-31", value: 40 },
      ],
      { weekStartsOn: 1, fiscalYearStartMonth: 4, todayIso: "2024-12-31" },
    );
    expect(cal.missingMonths).toEqual([
      "2024-03",
      "2024-05",
      "2024-06",
      "2024-07",
      "2024-08",
      "2024-09",
      "2024-10",
      "2024-11",
    ]);
    expect(cal.incompleteMonths).toEqual(["2024-12"]);
    expect(cal.hasLeapDay).toBe(true);
    expect(cal.quarterTotals["FY2023-Q4"]).toBe(30);
    expect(cal.quarterTotals["FY2024-Q1"]).toBe(30);
    expect(Object.keys(cal.weekTotals).some(k => k.includes("yıl-geçişi"))).toBe(true);
  });
});
