import { describe, expect, it } from "vitest";
import {
  calculateTieredCost,
  classifyIdentifierValues,
  computeWeightedUnitPrice,
  escapeSpreadsheetCellSafe,
  evaluateBudgetUsage,
  flattenTwoLevelHeaders,
  inspectCsvRawProfile,
  inspectWorkbookMeta,
  reconcileDocumentLineTotals,
} from "./task44-domains";

describe("TASK-0044 domain modules (221-400)", () => {
  it("221-300: verifies weighted price 1*10 + 9*20 = 19, tiered pricing, line reconciliation, and budget usage", () => {
    expect(computeWeightedUnitPrice([{ qty: 1, totalAmount: 10 }, { qty: 9, totalAmount: 180 }, { qty: 2, totalAmount: 50, isReturn: true }]).weightedUnitPrice).toBe(19);

    const tiers = [
      { min: 1, max: 10, unitPrice: 10, unit: "pcs" },
      { min: 11, max: null, unitPrice: 8, unit: "pcs" },
    ];
    expect(calculateTieredCost(10, tiers).total).toBe(100);
    expect(calculateTieredCost(11, tiers).total).toBe(108);
    expect(calculateTieredCost(12, [{ min: 1, max: 10, unitPrice: 2, unit: "kg" }])).toEqual({
      stopped: true,
      reason: "incomplete-tiers",
      total: null,
      uncoveredUnits: 2,
      gaps: [[11, 12]],
    });
    expect(calculateTieredCost(5, [])).toMatchObject({ stopped: true, reason: "empty-tiers", total: null, uncoveredUnits: 5 });
    expect(calculateTieredCost(5, [{ min: 1, max: 5, unitPrice: 2, unit: "kg" }, { min: 5, max: 10, unitPrice: 3, unit: "kg" }])).toMatchObject({
      stopped: true,
      reason: "overlapping-tiers",
      total: null,
    });
    expect(calculateTieredCost(12, [{ min: 1, max: 5, unitPrice: 2, unit: "kg" }, { min: 8, max: null, unitPrice: 3, unit: "kg" }])).toMatchObject({
      stopped: true,
      reason: "tier-gap",
      total: null,
      uncoveredUnits: 2,
      gaps: [[6, 7]],
    });
    expect(calculateTieredCost(5, [{ min: 1, max: 5, unitPrice: 1, unit: "kg" }, { min: 6, max: null, unitPrice: 1, unit: "pcs" }]).stopped).toBe(true);

    expect(reconcileDocumentLineTotals([
      { qty: 2, unitPrice: 50, lineDiscount: 10, writtenTotal: 90 },
      { qty: 0, unitPrice: 0, writtenTotal: 90, isSubtotal: true },
    ], 5)).toMatchObject({ netComputed: 85, subtotalExcluded: 1, mismatchedLines: [] });

    expect(evaluateBudgetUsage({ initialBudget: 1000, adjustments: 200, spent: 500, committed: 300 })).toMatchObject({
      revisedBudget: 1200,
      remainingAfterSpent: 700,
      remainingAfterCommitted: 400,
    });
    expect(evaluateBudgetUsage({ initialBudget: 0, adjustments: 0, spent: 10, committed: 0 }).spentRatioPct).toBeNull();
  });

  it("301-400: inspects CSV BOM/NUL/CRLF, XLSX visibility/serial-60, ID merge risk, two-level headers, and safe spreadsheet escaping", () => {
    const csvProfile = inspectCsvRawProfile(new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x00, 0x62]));
    expect(csvProfile).toMatchObject({ hasUtf8Bom: true, hasNulByte: true, rejectForTextApproval: true });

    expect(inspectWorkbookMeta({
      sheets: [{ name: "Secret", visibility: "veryHidden" }],
      dateSystem: 1900,
      serials: [60],
    })).toMatchObject({ stoppedNoVisibleSheet: true, veryHiddenCount: 1, invalidSerial60: true });

    const idCheck = classifyIdentifierValues(["001", "1"]);
    expect(idCheck).toMatchObject({ excludeFromAutoSum: true, leadingZeroMergeRisk: true });

    expect(flattenTwoLevelHeaders(["2025/Q1", ""], ["Ocak", "Not"])).toEqual(["2025\\/Q1 / Ocak", "Not"]);

    expect(escapeSpreadsheetCellSafe(-42.5)).toEqual({ cell: "-42.5", protected: false });
    expect(escapeSpreadsheetCellSafe("\t=1+1")).toEqual({ cell: "'\t=1+1", protected: true });
    expect(escapeSpreadsheetCellSafe("\u00A0=CMD()")).toEqual({ cell: "'\u00A0=CMD()", protected: true });
    expect(escapeSpreadsheetCellSafe("'=1+1")).toEqual({ cell: "'=1+1", protected: true });
  });
});
