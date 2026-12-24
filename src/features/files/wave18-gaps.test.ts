import { describe, expect, it } from "vitest";
import {
  buildAccessibleChartSpec,
  buildSessionGlossary,
  evaluateMaintenanceAndPicking,
  inspectDocumentBlocks,
  manageEvidenceBookmarks,
  summarizeContentArchive,
  validateReviewRecipe,
} from "./wave18-gaps";

describe("Wave 18 gap closures (0041/301-310, 0042/241-250,281-330, 0043/271-280,321-340)", () => {
  it("0041/301-310: flags truncated axis, assigns non-color patterns, and records gap indices", () => {
    const spec = buildAccessibleChartSpec(
      [{ name: "A", values: [10, null, 20] }, { name: "B", values: [5, 15, 25] }],
      { yAxisMin: 5 },
    );
    expect(spec.truncatedAxis).toBe(true);
    expect(spec.series[0].gapIndices).toEqual([1]);
    expect(spec.series[0].pattern).not.toBe(spec.series[1].pattern);
    expect(spec.distinguishableWithoutColor).toBe(true);
  });

  it("0042/241-250,281-330: inspects document blocks, builds ambiguous glossary, dedupes bookmarks, validates recipe", () => {
    const docs = inspectDocumentBlocks([
      { id: 1, style: "heading", text: "Başlık", internalTarget: "#s2" },
      { id: 2, style: "body", text: "Silindi", deleted: true },
      { id: 3, style: "body", text: "Yorum", comment: true },
    ]);
    expect(docs).toMatchObject({ deletedExcluded: 1, commentsExcluded: 1, internalLinksResolvedWithoutNetwork: 1 });

    const gl = buildSessionGlossary([
      { abbr: "AR", expansion: "Accounts Receivable", section: "S1" },
      { abbr: "ar", expansion: "Augmented Reality", section: "S2" },
    ]);
    expect(gl[0]).toMatchObject({ abbr: "AR", ambiguous: true, frequency: 2 });

    const bm = manageEvidenceBookmarks(
      [
        { sourceId: "s1", range: "R1:R2", label: "a" },
        { sourceId: "s1", range: "R1:R2", label: "dup" },
        { sourceId: "gone", range: "R3", label: "x" },
      ],
      ["s1"],
    );
    expect(bm).toMatchObject({ brokenCount: 1 });
    expect(bm.bookmarks).toHaveLength(2);

    const rec = validateReviewRecipe(
      { name: "Monthly", version: 1, requiredColumns: [{ name: "Tutar", type: "number" }], fileNames: ["secret.csv"] },
      [{ name: "Bölge", type: "string" }],
    );
    expect(rec).toMatchObject({ valid: false, missingColumns: ["Tutar"] });
    expect(rec.sanitized.fileNamesExcluded).toBe(true);
  });

  it("0043/271-280,321-340: dedupes content archive window and validates maintenance & picking reconciliation", () => {
    const arch = summarizeContentArchive([
      { contentId: "c1", dayIndex: 3, views: 10, uniqueReach: 2, watchMinutes: 30, durationMinutes: 10 },
      { contentId: "c1", dayIndex: 3, views: 10, uniqueReach: 2, watchMinutes: 30, durationMinutes: 10 },
      { contentId: "c2", dayIndex: 10, views: 50, uniqueReach: 10, watchMinutes: 10, durationMinutes: 5 },
    ], 7);
    expect(arch.uniqueEntries).toBe(1);
    expect(arch.rows[0].replayOver100).toBe(true);

    const mp = evaluateMaintenanceAndPicking(
      [
        { equipmentId: "E1", part: "P1", completed: true, deferredCount: 1, dueDateMs: null },
        { equipmentId: "E1", part: "P1", completed: false, deferredCount: 0, dueDateMs: 100 },
      ],
      [{ orderId: "O1", requested: 5, picked: 4, packed: 3 }],
    );
    expect(mp).toMatchObject({
      repeatedPartKeys: ["E1::P1"],
      missingManualCloseDate: 1,
      pickShortages: ["O1"],
      packMismatch: ["O1"],
    });
  });
});
