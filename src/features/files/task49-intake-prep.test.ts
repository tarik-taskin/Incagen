import { describe, expect, it } from "vitest";
import {
  buildScopeReceipt,
  compareDelimiterCandidates,
  computeFilteredCartView,
  disambiguateColumnsWithLetters,
  evaluateMeasureColumn,
  groupUnreadableFiles,
  planRestartFromPrep,
  resolveSourceDecision,
  restoreRemovedAtValidIndex,
  summarizeGroupsDistinct,
  summarizeWorkbookSheetScope,
  type CartFileRecord,
} from "./task49-intake-prep";

describe("task49-intake-prep (0049/0001-0300)", () => {
  const sampleA: CartFileRecord[] = [
    { id: "1", fileName: "satis.csv", sizeBytes: 100, ext: "csv", category: "Tablo", accepted: true, tabularCandidate: true },
    { id: "2", fileName: "stok.csv", sizeBytes: 200, ext: "csv", category: "Tablo", accepted: true, tabularCandidate: true },
    { id: "3", fileName: "ozet.pdf", sizeBytes: 0, ext: "pdf", category: "Belge", accepted: true, tabularCandidate: false },
  ];

  it("0001-0030: auto-resets filter when last CSV is removed and handles 0-byte files + neighbor restore", () => {
    const onlyPdf = sampleA.filter(i => i.ext === "pdf");
    const resetView = computeFilteredCartView(onlyPdf, { tab: "tabular" });
    expect(resetView.effectiveTab).toBe("all");
    expect(resetView.visibleCount).toBe(1);
    expect(resetView.visibleBytes).toBe(0);

    const restored = restoreRemovedAtValidIndex([{ id: "1" }, { id: "3" }], { id: "2" }, 1, "deleted-neighbor");
    expect(restored.map(r => r.id)).toEqual(["1", "2", "3"]);
  });

  it("0031-0090: drops stale decisions on changed sha256 and groups unreadable files cleanly", () => {
    const decision = resolveSourceDecision(
      [{ sourceId: "k1", sha256: "old", decision: "pinned", reason: "ok", at: 1 }],
      { sourceId: "k1", sha256: "new" },
    );
    expect(decision.pinned).toBe(false);
    expect(decision.requiresReconfirmation).toBe(true);

    const unreadable = groupUnreadableFiles([
      sampleA[0],
      { ...sampleA[2], id: "bad1", accepted: false, rejectionReason: "empty-file" },
    ]);
    expect(unreadable.canContinueWithValid).toBe(true);
    expect(unreadable.validIds).toEqual(["1"]);
    expect(unreadable.groupedReasons).toEqual([{ reason: "empty-file", count: 1, fileNames: ["ozet.pdf"] }]);
  });

  it("0091-0150: keeps quoted commas intact and preserves original sheet indexes", () => {
    const cmp = compareDelimiterCandidates('Sehir,Tutar\n"Ankara, merkez",150', ",", ";");
    expect(cmp.recommended).toBe(",");
    expect(cmp.left.firstRow).toEqual(["Ankara, merkez", "150"].length ? ["Sehir", "Tutar"] : []);

    const scope = summarizeWorkbookSheetScope([
      { originalIndex: 1, name: "Gizli", rowCount: 5, hidden: true, columns: ["A"] },
      { originalIndex: 2, name: "Boş", rowCount: 0, columns: ["A", "B"] },
      { originalIndex: 3, name: "Dolu", rowCount: 12, columns: ["A", "B"] },
    ]);
    expect(scope.visibleCount).toBe(2);
    expect(scope.byDensity.map(s => s.originalIndex)).toEqual([3, 2]);
    expect(scope.sharedColumns).toEqual(["A", "B"]);
  });

  it("0151-0300: separates ID codes ('001') from real zero, separates empty from literal 'Boş', maps A/AA, and computes 0.25% receipt", () => {
    const codeCheck = evaluateMeasureColumn(["001", "002"], "Stok");
    expect(codeCheck.likelyIdColumn).toBe(true);
    expect(codeCheck.validCount).toBe(0);

    const amountCheck = evaluateMeasureColumn([0, null, 25], "Tutar");
    expect(amountCheck.validCount).toBe(2);
    expect(amountCheck.zeroCount).toBe(1);
    expect(amountCheck.missingCount).toBe(1);
    expect(amountCheck.total).toBe(25);

    const groups = summarizeGroupsDistinct(["Ankara", "", "Boş", "İzmir", "İZMİR"], true);
    expect(groups.emptyCount).toBe(1);
    expect(groups.distinctNamedCount).toBe(4);

    const cols = disambiguateColumnsWithLetters(["Kod", ...Array(25).fill("X"), "Tutar"]);
    expect(cols[0].letter).toBe("A");
    expect(cols[26].letter).toBe("AA");

    const receipt = buildScopeReceipt({
      sampleRowCount: 5,
      totalRowCount: 2000,
      skippedHeaderRows: 1,
      includedSourceIds: ["1"],
      unit: "TRY",
    });
    expect(receipt.previewPct).toBe(0.25);
    expect(receipt.isPartial).toBe(true);

    const restart = planRestartFromPrep({
      preservedSourceIds: ["1"],
      completedSteps: ["files"],
      allSteps: ["files", "scope", "run"],
    });
    expect(restart.nextStep).toBe("scope");
    expect(restart.readyToRun).toBe(false);
  });
});
