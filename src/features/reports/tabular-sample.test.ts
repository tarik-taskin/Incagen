import { describe, expect, it } from "vitest";
import type { AnalysisTable, TableSelection } from "../../../functions/src/analysis/tabular-contract";
import { auditTableSample } from "./tabular-sample";

const baseTable: AnalysisTable = {
  sourceId: "file-0",
  fileName: "satis.csv",
  sheet: null,
  columns: ["Kanal", "Tutar"],
  rows: 20,
  sampleRowNumbering: "file-line",
  sampleRows: [
    { row: 2, values: ["Web", "1.234"] },
    { row: 3, values: ["Mağaza", ""] },
    { row: 4, values: ["Web", "hatali"] },
    { row: 5, values: ["Bayi", "200"] },
  ],
};

const baseSelection: TableSelection = {
  sheet: null,
  valueColumn: 1,
  groupColumn: 0,
  aggregation: "sum",
  numberFormat: "tr",
  unit: "TRY",
};

describe("auditTableSample", () => {
  it("reports partial sample counts, empty measures, unique groups, format errors, and dual-format ambiguities without mutating selection", () => {
    const audit = auditTableSample(baseTable, baseSelection);
    expect(audit.checkedRows).toBe(4);
    expect(audit.totalRows).toBe(20);
    expect(audit.isPartialSample).toBe(true);
    expect(audit.emptyMeasureCount).toBe(1);
    expect(audit.uniqueGroupCount).toBe(3);
    expect(audit.issues).toEqual([{ code: "format", row: 4 }]);
    expect(audit.ambiguities).toEqual([
      { row: 2, raw: "1.234", trValue: "1234", enValue: "1.234" },
    ]);
  });

  it("skips measure validation when aggregation is count", () => {
    const audit = auditTableSample(baseTable, { ...baseSelection, aggregation: "count", valueColumn: null, unit: "count", numberFormat: "plain" });
    expect(audit.issues).toEqual([]);
    expect(audit.emptyMeasureCount).toBe(0);
    expect(audit.ambiguities).toEqual([]);
  });
});
