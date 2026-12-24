import { describe, expect, it } from "vitest";
import { applyCategoryAliases, findCategoryVariants } from "./category-cleanup";
import { analyzeMissingValueImpact } from "./missing-values";
import { computeDiscountAnalysis } from "./discount-analysis";
import { computeReturnsTracking } from "./returns-tracking";
import { groupImportItems, suggestColumnSemantics } from "./import-semantics";

describe("Wave 4 local analytics modules", () => {
  it("0041/111-120: finds category variants, rejects alias chains, and keeps totals invariant", () => {
    const variants = findCategoryVariants(["Elektronik", "elektronik ", "Gıda"]);
    expect(variants).toHaveLength(1);
    expect(variants[0]?.hasTrailingSpaceDiff).toBe(true);
    const merged = applyCategoryAliases(
      [
        { label: "Elektronik", amount: 100 },
        { label: "elektronik ", amount: 50 },
        { label: "", amount: 25 },
      ],
      { "elektronik ": "Elektronik", A: "B", B: "C" },
    );
    expect(merged.rejectedChains).toContain("A -> B");
    expect(merged.totalInvariant).toBe(true);
    expect(merged.mergedTotals).toBe(175);
    expect(merged.mergedLabels[2]).toBe("(Etiket yok)");
  });

  it("0041/121-130: isolates blank rows, whitespace cells, custom tokens while preserving genuine zero", () => {
    const report = analyzeMissingValueImpact(
      ["Ad", "Tutar"],
      [
        ["A", 0],
        ["", "   "],
        ["B", "N/A"],
        ["C", null],
      ],
      { measureColumn: 1 },
    );
    expect(report.blankRowIndices).toEqual([1]);
    expect(report.whitespaceOnlyCells).toEqual([{ row: 1, col: 1 }]);
    expect(report.genuineZeroCount).toBe(1);
    expect(report.averageDenominatorImpact).toEqual({ validCount: 1, missingExcluded: 3, genuineZerosIncluded: 1 });
    expect(report.consecutiveMissingRanges).toEqual([{ column: "Tutar", startRow: 1, endRow: 3 }]);
  });

  it("0042/011-020: calculates 3x100 with 10% discount = 30 discount and 270 net plus receipt remainder allocation", () => {
    const basic = computeDiscountAnalysis([{ id: "L1", quantity: 3, listUnitPrice: 100, lineDiscountRate: 0.1 }]);
    expect(basic.grossTotal).toBe(300);
    expect(basic.lineDiscountTotal).toBe(30);
    expect(basic.netTotal).toBe(270);

    const distributed = computeDiscountAnalysis(
      [
        { id: "A", quantity: 1, listUnitPrice: 1 },
        { id: "B", quantity: 1, listUnitPrice: 1 },
        { id: "C", quantity: 1, listUnitPrice: 1 },
        { id: "FREE", quantity: 1, listUnitPrice: 0 },
      ],
      1.0,
    );
    expect(distributed.receiptDiscountTotal).toBe(1);
    expect(distributed.lines[3]?.allocatedReceiptDiscount).toBe(0);
    expect(distributed.netTotal).toBe(2);
  });

  it("0042/021-030: tracks 10 sold, 2 returned as 20% return rate and separates exchanges and unprocessed returns", () => {
    const res = computeReturnsTracking(
      [
        { orderId: "O1", month: "2026-01", quantity: 6, unitPrice: 100 },
        { orderId: "O2", month: "2026-01", quantity: 4, unitPrice: 50 },
      ],
      [
        { orderId: "O1", month: "2026-02", quantity: 2, reason: "Hasar", kind: "refund", processed: true },
        { orderId: "O2", month: "2026-02", quantity: 1, reason: "Beden", kind: "exchange", processed: true },
        { orderId: "O2", month: "2026-02", quantity: 1, reason: "Bekliyor", kind: "refund", processed: false },
      ],
    );
    expect(res.soldQty).toBe(10);
    expect(res.returnedQty).toBe(2);
    expect(res.remainingQty).toBe(8);
    expect(res.qtyReturnRate).toBe(0.2);
    expect(res.partialOrderIds).toEqual(["O1"]);
    expect(res.exchangeReturns).toHaveLength(1);
    expect(res.unprocessedReturns).toHaveLength(1);
    expect(res.lossByReason.Hasar).toBe(200);
  });

  it("0043/001-020: groups import items and suggests semantic column roles with header conflict detection", () => {
    const grouped = groupImportItems([
      { id: "1", name: "a.csv" },
      { id: "2", name: "b.csv", requiresDecision: true },
      { id: "3", name: "bad.bin", hasReadError: true },
    ]);
    expect(grouped.firstNeedsDecisionId).toBe("2");
    expect(grouped.interventionCount).toBe(2);

    expect(suggestColumnSemantics("Belge No", ["00123", "00124"]).suggestedRoles).toContain("document-id");
    expect(suggestColumnSemantics("KDV Oranı", ["0.20", "0.10"]).suggestedRoles).toContain("tax-rate");
    expect(suggestColumnSemantics("Tutar", ["yok", "metin"]).headerContentConflict).toBe(true);
    expect(suggestColumnSemantics("Dönem", ["2026-01-01 - 2026-01-31"]).suggestedRoles).toContain("date-range");
  });
});
