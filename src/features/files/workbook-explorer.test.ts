import { describe, expect, it } from "vitest";
import {
  computeSheetUsedRange,
  countExcelErrorValues,
  countFormulaVsConstantCells,
  detectDateFormattedNumbers,
  explainFilteredRowImpact,
  flagUncachedMeasureFormulas,
  labelHiddenSheets,
  listMergedHeaderRanges,
  refreshSheetRangeSummary,
  searchSheetsByName,
  type ExplorerSheetMeta,
} from "./workbook-explorer";

const sheets: ExplorerSheetMeta[] = [
  { name: "İstanbul Satış", state: "visible", rowCount: 12, columnCount: 4, usedRange: "A1:D12" },
  { name: "Gizli Hesap", state: "hidden", rowCount: 5, columnCount: 2 },
  { name: "Sistem", state: "veryHidden", rowCount: 3, columnCount: 1 },
];

describe("workbook-explorer (TASK-0041/051-060)", () => {
  it("051-053: searches sheets locale-safely, computes used range, and labels hidden sheets", () => {
    expect(searchSheetsByName(sheets, "istanbul", "tr").map(s => s.name)).toEqual(["İstanbul Satış"]);
    expect(computeSheetUsedRange([
      { row: 2, col: 2, value: "Ad" },
      { row: 10, col: 5, value: 42 },
      { row: 15, col: 9, value: "" },
    ])).toBe("B2:E10");
    expect(computeSheetUsedRange([{ row: 1, col: 1, value: "  " }])).toBeNull();

    const labeled = labelHiddenSheets(sheets);
    expect(labeled.map(s => [s.isHidden, s.visibilityLabel])).toEqual([
      [false, "görünür"],
      [true, "gizli"],
      [true, "çok gizli"],
    ]);
  });

  it("054-057: explains filtered rows, lists merged headers, counts formulas vs constants, and flags uncached measure formulas", () => {
    expect(explainFilteredRowImpact(100, 25)).toMatchObject({ visibleRows: 75, hiddenRatio: 0.25 });
    expect(listMergedHeaderRanges([
      { startRow: 1, endRow: 1, startCol: 1, endCol: 3 },
      { startRow: 10, endRow: 10, startCol: 1, endCol: 2 },
    ])).toEqual(["A1:C1"]);

    const cells = [
      { row: 2, col: 2, value: 100, formula: null },
      { row: 3, col: 2, value: 200, formula: "=SUM(B1:B2)", hasCachedResult: true },
      { row: 4, col: 2, value: null, formula: "=B2*2", hasCachedResult: false },
      { row: 5, col: 2, value: "", formula: null },
    ];
    expect(countFormulaVsConstantCells(cells)).toEqual({ formulas: 2, constants: 1, empty: 1 });
    expect(flagUncachedMeasureFormulas(cells, 2)).toEqual([{ address: "B4", formula: "=B2*2" }]);
  });

  it("058-060: counts Excel error tokens, detects date-formatted numbers, and refreshes active sheet summary", () => {
    expect(countExcelErrorValues([
      { value: "#DIV/0!" },
      { value: "#DIV/0!" },
      { value: "#N/A" },
      { value: "ok" },
    ])).toEqual({ total: 3, byType: { "#DIV/0!": 2, "#N/A": 1 } });

    expect(detectDateFormattedNumbers([
      { row: 2, col: 1, value: 45658, numFmt: "yyyy-mm-dd" },
      { row: 2, col: 2, value: 45658, numFmt: "#,##0.00" },
    ])).toEqual([{ address: "A2", serial: 45658, numFmt: "yyyy-mm-dd" }]);

    expect(refreshSheetRangeSummary(sheets, "Gizli Hesap")).toEqual({
      name: "Gizli Hesap",
      isHidden: true,
      rowCount: 5,
      columnCount: 2,
      usedRange: "A1:B5",
    });
    expect(refreshSheetRangeSummary(sheets, "Yok")).toBeNull();
  });
});
