import { describe, expect, it } from "vitest";
import { formatEliminatedIndicesCsv, inspectRecordDuplicates } from "./record-duplicates";

describe("inspectRecordDuplicates (0041/101-110)", () => {
  it("counts exact duplicates, isolates empty keys, flags conflicts, respects date ties, and restores original sum when disabled", () => {
    const rows = [
      ["F-1", "2026-01-01", 100],
      ["F-1", "2026-01-01", 100], // exact dup + date tie
      ["F-2", "2026-01-01", 50],
      ["F-2", "2026-01-05", 75], // later date + amount conflict
      ["", "2026-01-06", 20], // empty key
    ];

    const withDate = inspectRecordDuplicates(rows, {
      keyColumns: [0],
      amountColumn: 2,
      dateColumn: 1,
      keepStrategy: "last",
      enabled: true,
    });
    expect(withDate.exactDuplicateRowCount).toBe(1);
    expect(withDate.emptyKeyRowIndices).toEqual([4]);
    expect(withDate.hasAmbiguousTie).toBe(true);
    const f1 = withDate.duplicateGroups.find(g => g.key === "F-1");
    expect(f1?.hasDateTie).toBe(true);
    expect(f1?.selectedRowIndex).toBeNull();
    const f2 = withDate.duplicateGroups.find(g => g.key === "F-2");
    expect(f2?.hasAmountConflict).toBe(true);
    expect(f2?.selectedRowIndex).toBe(3);
    expect(f2?.eliminatedRowIndices).toEqual([2]);
    expect(withDate.sumBefore).toBe(345);
    expect(withDate.sumAfter).toBe(295);
    expect(formatEliminatedIndicesCsv(withDate, 2)).toBe("rowIndex\n4");

    // 110: Kural kapatılınca özgün toplam geri gelir.
    const disabled = inspectRecordDuplicates(rows, { keyColumns: [0], amountColumn: 2, enabled: false });
    expect(disabled.sumAfter).toBe(disabled.sumBefore);
    expect(disabled.eliminatedRowIndices).toEqual([]);
  });

  it("supports composite keys without conflating distinct sub-keys", () => {
    const rows = [
      ["TR", "A1", 10],
      ["DE", "A1", 20],
      ["TR", "A1", 15],
    ];
    const result = inspectRecordDuplicates(rows, { keyColumns: [0, 1], amountColumn: 2, keepStrategy: "first" });
    expect(result.duplicateGroups).toHaveLength(1);
    expect(result.duplicateGroups[0]?.rowIndices).toEqual([0, 2]);
    expect(result.duplicateGroups[0]?.hasAmountConflict).toBe(true);
    expect(result.sumBefore).toBe(45);
    expect(result.sumAfter).toBe(30);
  });
});
