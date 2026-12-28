import { describe, expect, it } from "vitest";
import {
  buildPreStartConfirmation,
  computeGuidedSteps,
  evaluateSourceReplacement,
  filterWorkbookSheets,
  profileColumnsForPrep,
  summarizeIntakeCart,
  toColumnLetter,
} from "./task48-guided-flow";

describe("task48-guided-flow (0048/001-100)", () => {
  it("separates accepted and rejected bytes with 1-based numbering", () => {
    const cart = summarizeIntakeCart([
      { id: "1", fileName: "satis.csv", sizeBytes: 1200, accepted: true, tabularCandidate: true },
      { id: "2", fileName: "not.pdf", sizeBytes: 800, accepted: true, tabularCandidate: false },
      { id: "3", fileName: "bozuk.exe", sizeBytes: 500, accepted: false, tabularCandidate: false, rejectionReason: "unsupported" },
    ]);
    expect(cart.numbered.map(i => i.order)).toEqual([1, 2, 3]);
    expect(cart.acceptedBytes).toBe(2000);
    expect(cart.rejectedBytes).toBe(500);
    expect(cart.tabularCount).toBe(1);
    expect(cart.documentOnlyCount).toBe(1);
  });

  it("filters XLSX sheets while preserving original 1-based indexes", () => {
    const filtered = filterWorkbookSheets(
      [
        { originalIndex: 1, name: "Özet", rowCount: 10 },
        { originalIndex: 2, name: "Şubat Satış", rowCount: 50 },
        { originalIndex: 3, name: "Mart", rowCount: 40 },
      ],
      "şubat",
    );
    expect(filtered).toEqual([{ originalIndex: 2, name: "Şubat Satış", rowCount: 50 }]);
  });

  it("maps column letters (including multi-letter) and profiles numeric vs text columns", () => {
    expect(toColumnLetter(0)).toBe("A");
    expect(toColumnLetter(25)).toBe("Z");
    expect(toColumnLetter(26)).toBe("AA");

    const numCols = profileColumnsForPrep(
      ["Belge", "Tutar"],
      [{ values: ["F1", 10] }, { values: ["F2", "90"] }],
      "number",
    );
    expect(numCols).toEqual([{ index: 1, letter: "B", name: "Tutar", kind: "number", preview: ["10", "90"] }]);
  });

  it("tracks guided steps, source replacement schema diffs, and pre-start quota confirmation", () => {
    expect(computeGuidedSteps({ acceptedCount: 1, fieldsValid: true, busy: false, hasScope: false, hasReport: false }).activeKey).toBe("scope");
    const repl = evaluateSourceReplacement(
      { sourceId: "s1", sha256: "aaa", columns: ["Belge", "Tutar"] },
      { sourceId: "s1", sha256: "bbb", columns: ["Belge", "NetTutar"] },
    );
    expect(repl.requiresScopeRecheck).toBe(true);
    expect(repl.removedColumns).toEqual(["Tutar"]);
    expect(repl.addedColumns).toEqual(["NetTutar"]);

    const confirm = buildPreStartConfirmation({
      items: [
        { id: "1", fileName: "ok.csv", sizeBytes: 100, accepted: true, tabularCandidate: true },
        { id: "2", fileName: "bad.bin", sizeBytes: 50, accepted: false, tabularCandidate: false, rejectionReason: "unsupported" },
      ],
      quotaUsed: 1,
      quotaLimit: 2,
      checkedAtIso: "2026-12-28T14:00:00Z",
    });
    expect(confirm.canStart).toBe(true);
    expect(confirm.quotaRemaining).toBe(1);
    expect(confirm.excludedFiles).toEqual([{ fileName: "bad.bin", reason: "unsupported" }]);
  });
});
