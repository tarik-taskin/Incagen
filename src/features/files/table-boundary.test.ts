import { describe, expect, it } from "vitest";
import {
  compareTwoSheetBlocks,
  computeScopeRowDelta,
  countCellsOutsideBlock,
  detectHorizontalAdjacentBlocks,
  detectSubtotalRows,
  excludeFootnoteRows,
  parseCellRangeBounds,
  sliceBlockWithOriginalAddresses,
  suggestBlankRowBlocks,
} from "./table-boundary";

describe("table-boundary (TASK-0041/061-070)", () => {
  it("061-062: suggests blank-row separated and horizontally adjacent blocks", () => {
    const vertical = [
      ["Grup", "Tutar"],
      ["A", 10],
      ["", ""],
      ["B", 20],
      ["C", 30],
    ];
    expect(suggestBlankRowBlocks(vertical)).toEqual([
      { startRow: 1, endRow: 2, startCol: 1, endCol: 2 },
      { startRow: 4, endRow: 5, startCol: 1, endCol: 2 },
    ]);

    const horizontal = [
      ["A", 10, "", "B", 20],
      ["A2", 15, "", "B2", 25],
    ];
    expect(detectHorizontalAdjacentBlocks(horizontal)).toEqual([
      { startRow: 1, endRow: 2, startCol: 1, endCol: 2 },
      { startRow: 1, endRow: 2, startCol: 4, endCol: 5 },
    ]);
  });

  it("063-065: parses A1 bounds, rejects reversed/malformed ranges, and counts outside cells", () => {
    expect(parseCellRangeBounds("B2:D5")).toEqual({ startRow: 2, endRow: 5, startCol: 2, endCol: 4 });
    expect(() => parseCellRangeBounds("D5:B2")).toThrow(/Ters hücre aralığı/);
    expect(() => parseCellRangeBounds("bad")).toThrow(/Geçersiz hücre aralığı/);

    const grid = [
      ["Not", "", ""],
      ["", "Ad", "Tutar"],
      ["", "A", 10],
    ];
    expect(countCellsOutsideBlock(grid, parseCellRangeBounds("B2:C3"))).toBe(1);
  });

  it("066-070: detects subtotals, excludes footnotes, preserves addresses, and compares two blocks independently", () => {
    const grid = [
      ["Ad", "Tutar", "", "Ad2", "Tutar2"],
      ["A", 10, "", "X", 100],
      ["Toplam", 10, "", "Y", 200],
      ["*Dipnot", "", "", "", ""],
    ];
    const blockA = parseCellRangeBounds("A1:B4");
    const blockB = parseCellRangeBounds("D1:E3");
    expect(detectSubtotalRows(grid, blockA)).toEqual([3]);
    const cleaned = excludeFootnoteRows(grid, blockA, [4]);
    expect(cleaned.map(r => r.physicalRow)).toEqual([1, 2, 3]);
    expect(computeScopeRowDelta(4, 3)).toEqual({ fullCount: 4, narrowedCount: 3, delta: -1, excludedCount: 1 });

    const sliced = sliceBlockWithOriginalAddresses(grid, parseCellRangeBounds("D2:E2"));
    expect(sliced[0].cells.map(c => c.address)).toEqual(["D2", "E2"]);
    expect(compareTwoSheetBlocks(grid, parseCellRangeBounds("A2:B2"), blockB)).toEqual({
      blockA: { rowCount: 1, numericCount: 1, sum: 10 },
      blockB: { rowCount: 3, numericCount: 2, sum: 300 },
    });
  });
});
