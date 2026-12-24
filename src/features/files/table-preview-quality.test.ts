import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { summarizeTablePreviewQuality } from "./table-preview-quality";

const sampleTable: AnalysisTable = {
  sourceId: "file-0",
  fileName: "satis.xlsx",
  sheet: "Hizmetler",
  columns: ["Tarih", "Tutar", "Not"],
  rows: 3,
  sampleRows: [
    { row: 2, values: ["03/04/2026", "100 USD", "ok"] },
    { row: 3, values: ["04/05/2026", "200 EUR", " #DIV/0! "] },
    { row: 4, values: ["2026-06-01", 300, "a\uFFFD"] },
  ],
};

describe("summarizeTablePreviewQuality (0041/031-100)", () => {
  it("aggregates encoding, delimiter, workbook error, boundary, profiler, currency, and date checks offline", () => {
    const summary = summarizeTablePreviewQuality(sampleTable);
    expect(summary.checkedSampleRows).toBe(3);
    expect(summary.blockCount).toBe(1);
    expect(summary.extraColumnRowCount).toBe(0);
    expect(summary.excelErrorCount).toBe(1);
    expect(summary.replacementCharCount).toBe(1);
    expect(summary.invisibleSpaceCount).toBe(1);
    expect(summary.mixedCurrencyCount).toBe(2);
    expect(summary.ambiguousDateCount).toBe(2);
    expect(summary.mixedTypeColumnCount).toBeGreaterThanOrEqual(1);
    expect(summary.distinctColumnSample).toHaveLength(3);
  });

  it("counts mixed-type columns beyond the sixth column while keeping sample display bounded", () => {
    const wideTable: AnalysisTable = {
      sourceId: "file-wide",
      fileName: "genis.csv",
      sheet: "",
      columns: ["C1", "C2", "C3", "C4", "C5", "C6", "C7"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["a", "b", "c", "d", "e", "f", 100] },
        { row: 3, values: ["g", "h", "i", "j", "k", "l", "metin"] },
      ],
    };
    const summary = summarizeTablePreviewQuality(wideTable);
    expect(summary.mixedTypeColumnCount).toBe(1);
    expect(summary.distinctColumnSample).toHaveLength(6);
  });
});
