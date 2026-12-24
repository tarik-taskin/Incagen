import { describe, expect, it } from "vitest";
import { createCorrectionWorkspace } from "./correction-workspace";
import { computeChannelPerformance } from "./channel-performance";
import { flattenHeaderMatrix, inspectExcelFormattedCell } from "./header-matrix-and-formats";

describe("Wave 6 modules (0041/141-150, 0042/051-060, 0043/041-060)", () => {
  it("0041/141-150: applies, rejects, undoes, redoes cell patches and exports CSV copy", () => {
    const ws = createCorrectionWorkspace([["A", -5], ["B", 10]]);
    ws.rejectPatch("skip");
    expect(ws.applyPatch({ id: "skip", row: 0, col: 1, originalValue: -5, nextValue: 99 })).toBe(false);
    expect(ws.applyPatch({ id: "fix1", row: 0, col: 1, originalValue: -5, nextValue: 5 })).toBe(true);
    expect(ws.getChangedCellCount()).toBe(1);
    expect(ws.getRows()[0]?.[1]).toBe(5);
    ws.undo();
    expect(ws.getRows()[0]?.[1]).toBe(-5);
    ws.redo();
    expect(ws.getRows()[0]?.[1]).toBe(5);
    expect(ws.exportCsvCopy(["Ad", "Tutar"])).toBe("Ad,Tutar\nA,5\nB,10");
  });

  it("0042/051-060: joins day+channel, flags double-attributed and unattributed orders, guards zero visits", () => {
    const res = computeChannelPerformance(
      [
        { day: "2026-01-01", channel: "Web", uniqueVisits: 0, sessions: 10, clicks: 5, spend: 100 },
      ],
      [
        { orderId: "O1", day: "2026-01-01", channel: "Web", revenue: 200 },
        { orderId: "O1", day: "2026-01-01", channel: "Web", revenue: 200 },
        { orderId: "O2", day: "2026-01-01", channel: null, revenue: 50 },
      ],
    );
    expect(res.unattributedOrders).toHaveLength(1);
    expect(res.doubleAttributedOrderIds).toEqual(["O1"]);
    expect(res.rows[0]?.conversionRateByVisits).toBeNull();
    expect(res.rows[0]?.conversionRateBySessions).toBe(0.2);
    expect(res.rows[0]?.costPerClick).toBe(20);
  });

  it("0043/041-060: flattens merged header matrices without bleeding empty groups and preserves Excel raw values", () => {
    const flat = flattenHeaderMatrix(
      [
        ["Q1", "", ""],
        ["Adet", "Tutar", "Tutar"],
      ],
      [{ startRow: 0, endRow: 0, startCol: 0, endCol: 1 }],
    );
    expect(flat.paths).toEqual(["Q1 / Adet", "Q1 / Tutar", "Tutar"]);
    expect(flat.conflicts).toEqual([]);

    const pct = inspectExcelFormattedCell(0.25, "0%");
    expect(pct.rawValue).toBe(0.25);
    expect(pct.displayValue).toBe("25%");
    expect(pct.doubleMultiplied).toBe(false);

    const dur = inspectExcelFormattedCell(1.5, "[h]:mm");
    expect(dur.displayValue).toBe("36:00");

    const code = inspectExcelFormattedCell(123, "00000");
    expect(code.displayValue).toBe("00123");
  });
});
