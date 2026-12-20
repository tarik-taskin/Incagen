import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { diffScopeForReuse } from "./scope-reuse";

describe("diffScopeForReuse", () => {
  it("detects shifted column indices by exact header match and requires confirmation instead of reusing old index", () => {
    const february: AnalysisTable = {
      sourceId: "file-0",
      fileName: "subat.csv",
      sheet: null,
      columns: ["Bölge", "Tutar", "Kanal"],
      rows: 10,
    };
    const diff = diffScopeForReuse(
      { sheet: "Ocak", measureName: "Tutar", groupName: "Kanal", aggregation: "sum", numberFormat: "tr", unit: "TRY" },
      february,
      { measureIndex: 0, groupIndex: 1 },
    );
    expect(diff.sheetClearedForCsv).toBe(true);
    expect(diff.sheetMatched).toBe(false);
    expect(diff.measure).toEqual({ status: "shifted", columnIndex: 1, candidateIndices: [1] });
    expect(diff.group).toEqual({ status: "shifted", columnIndex: 2, candidateIndices: [2] });
    expect(diff.requiresConfirmation).toBe(true);
    expect(diff.suggestedSelection.sheet).toBeNull();
    expect(diff.suggestedSelection.valueColumn).toBe(1);
    expect(diff.suggestedSelection.groupColumn).toBe(2);
  });

  it("flags duplicate or similarly normalized headers as ambiguous and never picks one silently", () => {
    const table: AnalysisTable = {
      sourceId: "file-0",
      fileName: "belirsiz.xlsx",
      sheet: "Gelir",
      columns: ["Tutar", "Tutar", "kanal "],
      rows: 5,
    };
    const diff = diffScopeForReuse(
      { sheet: "Gelir", measureName: "Tutar", groupName: "Kanal", aggregation: "sum", numberFormat: "plain", unit: "USD" },
      table,
    );
    expect(diff.measure).toEqual({ status: "ambiguous", columnIndex: null, candidateIndices: [0, 1] });
    expect(diff.group).toEqual({ status: "ambiguous", columnIndex: null, candidateIndices: [2] });
    expect(diff.suggestedSelection.valueColumn).toBeNull();
    expect(diff.suggestedSelection.groupColumn).toBeNull();
    expect(diff.requiresConfirmation).toBe(true);
  });
});
