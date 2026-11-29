import { describe, expect, it } from "vitest";
import type { AnalysisTable, TableSampleRow, TableSelection } from "../../../functions/src/analysis/tabular-contract";
import { inspectTableSample } from "./tabular-sample";

const selection: TableSelection = {
  sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "tr", unit: "TRY",
};

// Aynı kolon seçimiyle dosya satırları ve eski örnekler sınanır.
function inspect(sampleRows: TableSampleRow[] | undefined, options: Partial<TableSelection> = {}) {
  const table: AnalysisTable = { sourceId: "file-0", fileName: "sample.csv", sheet: null, columns: ["Region", "Total"], rows: 12, sampleRows };
  return inspectTableSample(table, { ...selection, ...options });
}

describe("tablo örneği denetimi", () => {
  it("ilk boş ölçümü, yanlış sayı biçimini, grup ve para hatasını dosya satırıyla gösterir", () => {
    expect(inspect([
      { row: 2, values: [null, "  "] },
      { row: 4, values: ["East", null] },
      { row: 7, values: ["East", false] },
      { row: 8, values: ["West ", "1,234.50"] },
      { row: 11, values: ["West", "1.234,501"] },
    ])).toEqual([
      { code: "measure", row: 4 }, { code: "format", row: 8 }, { code: "group", row: 8 }, { code: "precision", row: 11 },
    ]);
  });

  it("TR ve EN biçimlerini ayırır, Excel sayılarına ayraç uygulamaz ve para için sondaki sıfırları kabul eder", () => {
    const rows = [
      { row: 2, values: ["East", "1,234.5000"] },
      { row: 3, values: ["East", 1234.5] },
      { row: 4, values: ["East", "١٢٣.٤٠"] },
      { row: 6, values: ["East", 1e-7] },
    ];
    expect(inspect(rows, { numberFormat: "en" })).toEqual([{ code: "precision", row: 6 }]);
    expect(inspect(rows)).toEqual([{ code: "format", row: 2 }, { code: "precision", row: 6 }]);
  });

  it("sayımda ölçümü atlar, grubu inceler ve kısaltılmış hücrelerden sonuç çıkartmaz", () => {
    const rows = [
      { row: 1, values: [" North", "invalid…"], clippedColumns: [0, 1] },
      { row: 2, values: [" …", "legacy…"] },
      { row: 3, values: [true, "invalid"] },
    ];
    expect(inspect(rows, { aggregation: "count", valueColumn: null, unit: "count" })).toEqual([{ code: "group", row: 3 }]);
    expect(inspect(undefined)).toEqual([]);
  });

  it("Unicode para hassasiyetini ve yuvarlamadan önceki kesin sayı sınırını gösterir", () => {
    expect(inspect([
      { row: 2, values: ["East", "−12"], clippedColumns: [1] },
      { row: 3, values: ["East", "-𝟙𝟘𝟘𝟘𝟘𝟘𝟘𝟘𝟘𝟘𝟘𝟘𝟘.٠٠"] },
      { row: 4, values: ["East", "١٢٣.٤٠١"] },
      { row: 8, values: ["East", "0001000000000000.000000000000000000001"] },
    ], { numberFormat: "plain" })).toEqual([{ code: "precision", row: 4 }, { code: "range", row: 8 }]);
    expect(inspect([{ row: 2, values: ["East", -1000000000001] }])).toEqual([{ code: "range", row: 2 }]);
  });

  it("sunucu tam olduğunu belirttiğinde kaynakta bulunan üç noktayı kısaltma saymaz", () => {
    expect(inspect([{ row: 2, values: ["East", "123…"], clippedColumns: [] }])).toEqual([{ code: "format", row: 2 }]);
    expect(inspect([{ row: 2, values: ["East", "123…"] }])).toEqual([]);
  });
});
