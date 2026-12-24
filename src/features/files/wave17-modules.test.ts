import { describe, expect, it } from "vitest";
import {
  canExecuteActionOffline,
  checkDeletionPreflight,
  classifyNumericRanges,
  evaluateRentalCalendar,
  maskSensitiveColumns,
  reconcileExpenseSheet,
  reconcileMarketplacePayout,
  splitTextField,
  summarizeBulkSelection,
  summarizeQuotaStatus,
} from "./wave17-modules";

describe("Wave 17 modules (0041/361-400, 0042/361-400, 0043/371-400)", () => {
  it("0041/361-400: summarizes bulk selection, deletion preflight, and quota status", () => {
    expect(summarizeBulkSelection(["a", "b"], ["a", "c"], { a: 10, c: 25 })).toMatchObject({
      selectedCount: 2,
      hiddenSelectedIds: ["c"],
      totalBytes: 35,
      invertedIds: ["b"],
    });
    expect(checkDeletionPreflight({ selectedIds: ["a"], activeJobIds: ["a"], snapshotVersion: 1, currentVersion: 2 })).toMatchObject({
      runningSelected: ["a"],
      staleSnapshot: true,
      canProceed: false,
    });
    expect(summarizeQuotaStatus({ prepUsed: 1, prepLimit: 5, analysisUsed: 1, analysisReserved: 1, analysisLimit: 3, offline: true, fetchedAgeMs: 90_000 })).toMatchObject({
      prepRemaining: 4,
      analysisRemaining: 1,
      isUncertainOffline: true,
      isStale: true,
    });
  });

  it("0042/361-400: classifies numeric ranges, splits Unicode safely, masks deterministically, blocks offline paid actions", () => {
    const cls = classifyNumericRanges([-5, 10, 25, 100], [
      { label: "neg", min: -10, max: 0 },
      { label: "mid", min: 10, max: 50 },
      { label: "high", min: 50, max: null },
    ]);
    expect(cls.gaps).toEqual([[0, 10]]);
    expect(cls.counts).toEqual({ neg: 1, mid: 2, high: 1 });
    expect(cls.outOfRange).toEqual([]);

    expect(splitTextField("Şehir-İlçe-Mahalle", "-", 2).parts).toEqual(["Şehir", "İlçe-Mahalle"]);
    expect(splitTextField("A-B-C", "-", 2, true).parts).toEqual(["A-B", "C"]);

    const masked = maskSensitiveColumns([{ email: "a@x.test" }, { email: "a@x.test" }], ["email"]);
    expect(masked.maskedRows[0].email).toBe(masked.maskedRows[1].email);
    expect(masked.disclaimer).toContain("garantisi vermez");

    expect(canExecuteActionOffline("start-analysis")).toEqual({ allowedOffline: false, queuedPaidRequest: false });
    expect(canExecuteActionOffline("local-filter")).toEqual({ allowedOffline: true, queuedPaidRequest: false });
  });

  it("0043/371-400: reconciles expense sheets, marketplace payouts, and rental calendar conflicts", () => {
    const exp = reconcileExpenseSheet(
      [
        { receiptId: "R1", amount: 120, currency: "TRY", personalAmount: 20, fxRate: 1 },
        { receiptId: "R1", amount: 120, currency: "TRY", fxRate: 1 },
        { receiptId: "R2", amount: 50, currency: "USD" },
      ],
      [60, 40],
    );
    expect(exp).toMatchObject({ duplicateReceiptIds: ["R1"], combinedTotal: null, splitValid: true });

    const pay = reconcileMarketplacePayout({
      grossSales: 1000,
      commission: 100,
      serviceFee: 50,
      campaignCredit: 20,
      refunds: 100,
      heldAmount: 70,
      receivedPayout: 700.02,
    });
    expect(pay).toMatchObject({ expectedNet: 700, diff: 0.02, isRoundingOnly: true });

    const rent = evaluateRentalCalendar(10, 2, [
      { id: "K1", asset: "A1", startH: 0, endH: 4 },
      { id: "K2", asset: "A1", startH: 3, endH: 5 },
    ]);
    expect(rent).toMatchObject({ availableHours: 8, usedHours: 6, idleHours: 2, conflicts: [["K1", "K2"]], reconciles: true });
  });
});
