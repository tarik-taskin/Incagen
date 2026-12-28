import { describe, expect, it } from "vitest";
import {
  applyCleanupPatterns,
  buildCleanupDelivery,
  createEditableDraftSheet,
  createEditHistory,
  fillRangeValues,
  findAndSuggestEdits,
  inspectAndCleanWhitespace,
  mergeRecordFields,
  resolveDuplicateClusters,
  splitColumnPreview,
} from "./task47-cleanup";

describe("TASK-0047/101-200 reversible cleanup engines", () => {
  it("101-130: preserves raw source bytes, respects Turkish İ, and cleans whitespace idempotently", () => {
    const raw = new Uint8Array([65, 66, 67]);
    const sheet = createEditableDraftSheet(raw);
    expect(sheet.addEdit({ id: "e1", sheet: "S1", row: 2, col: "A", oldValue: "10", newValue: "10", reason: "same" }).added).toBe(false);
    expect(sheet.addEdit({ id: "e2", sheet: "S1", row: 2, col: "A", oldValue: "10", newValue: "20", reason: "fix", expectedType: "number" }).added).toBe(true);
    expect(sheet.isOriginalByteIdentical()).toBe(true);

    const find = findAndSuggestEdits([
      { row: 2, visible: true, cells: { ad: "İstanbul", kod: "ISTANBUL" } },
      { row: 3, visible: false, cells: { ad: "İstanbul" } },
    ], "İstanbul", "İzmir");
    expect(find.hiddenRows).toBe(1);
    expect(find.suggestions).toHaveLength(1);
    expect(find.suggestions[0].col).toBe("ad");

    const ws1 = inspectAndCleanWhitespace([
      { key: "1", value: "  ali   veli  " },
      { key: "2", value: "  001  ", isCodeField: true },
    ]);
    expect(ws1.rows[0].after).toBe("ali veli");
    expect(ws1.rows[1].after).toBe("  001  ");
    const ws2 = inspectAndCleanWhitespace(ws1.rows.map(r => ({ key: r.key, value: r.after, isCodeField: r.skippedCodeField })));
    expect(ws2.rows.every(r => !r.changed)).toBe(true);
  });

  it("131-170: keeps distinct same-amount rows, blocks accidental sum on merge, stops cyclic rules, and keeps nested parens", () => {
    const dup = resolveDuplicateClusters([
      { id: "r1", key: "INV-1", amount: 50, updatedAt: "2026-01-01" },
      { id: "r2", key: "INV-2", amount: 50, updatedAt: "2026-01-01" },
    ]);
    expect(dup.preservedDistinctRows).toBe(2);

    const merged = mergeRecordFields(
      [{ id: "a", fields: { name: "A", city: "", amount: 100 } }, { id: "b", fields: { name: "B", city: "İst", amount: 200 } }],
      { name: "a", city: "b", amount: "b" },
      { amountFields: ["amount"] },
    );
    expect(merged.merged).toEqual({ name: "A", city: "İst", amount: 200 });
    expect(merged.provenance).toEqual({ name: "a", city: "b", amount: "b" });
    expect(merged.accidentalSumBlocked).toBe(true);

    const cycle = applyCleanupPatterns("A", "inv", [
      { id: "r1", docType: "inv", from: "A", to: "B", priority: 1 },
      { id: "r2", docType: "inv", from: "B", to: "A", priority: 2 },
    ]);
    expect(cycle.cycleDetected).toBe(true);

    const split = splitColumnPreview("Ana (x, (y, z)), İkinci", ",");
    expect(split.parts).toEqual(["Ana (x, (y, z))", "İkinci"]);
  });

  it("171-200: stops fill across branches, branches undo history cleanly, and omits undone edits on delivery", () => {
    const fill = fillRangeValues([
      { group: "B1", value: "K1" },
      { group: "B1", value: null },
      { group: "B2", value: null },
      { group: "B2", value: 0 },
      { group: "B2", value: null },
    ]);
    expect(fill.rows[1].value).toBe("K1");
    expect(fill.rows[2].value).toBeNull();
    expect(fill.rows[4].value).toBe(0);

    const hist = createEditHistory();
    hist.apply({ cell: "A1", before: "1", after: "2" });
    hist.fork("alt");
    hist.apply({ cell: "B1", before: "x", after: "y" });
    hist.switchBranch("main");
    expect(hist.diffBranches("main", "alt")).toEqual(["B1"]);

    const del = buildCleanupDelivery({
      rows: [{ id: "1", values: { amt: "10" } }],
      edits: [
        { rowId: "1", col: "amt", oldValue: "10", newValue: "20", approved: true, undone: true },
        { rowId: "1", col: "amt", oldValue: "10", newValue: "15", approved: true },
      ],
    });
    expect(del.rows[0].values.amt).toBe("15");
  });
});
