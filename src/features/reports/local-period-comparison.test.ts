import { describe, expect, it } from "vitest";
import type { LocalComparisonTable } from "../../../functions/src/analysis/local-summary";
import { comparePeriodTables, computePercentChangeScaled, parseScaledDecimal, scaledToNumber, type PeriodScopeSelection } from "./local-period-comparison";

function makeTable(overrides: Partial<LocalComparisonTable> = {}): LocalComparisonTable {
  return {
    sourceId: "file-0",
    fileName: "q1.csv",
    sheet: null,
    sha256: "a".repeat(64),
    columns: ["Ekip", "Gelir"],
    rowNumbering: "file-line",
    rows: [
      { row: 2, values: ["Alfa", "100"] },
    ],
    ...overrides,
  };
}

const baseSelection: PeriodScopeSelection = {
  sourceId: "file-0",
  sheet: null,
  valueColumn: 1,
  groupColumn: 0,
  numberFormat: "plain",
  unit: "TRY",
};

describe("deterministic two-period tabular comparison", () => {
  it("verifies exact BigInt arithmetic for 100 -> 120, 50 -> 0, and 0 -> 20 (zero-base) plus decimal precision", () => {
    expect(parseScaledDecimal("1.234,56", "tr")).toBe(1234560000n);
    expect(parseScaledDecimal("1,234.56", "en")).toBe(1234560000n);

    // 142: 100 -> 120 (+20, +%20)
    const up = comparePeriodTables(
      makeTable({ sourceId: "file-0", rows: [{ row: 2, values: ["Alfa", "100"] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", fileName: "q2.csv", rows: [{ row: 2, values: ["Alfa", "120"] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(up.status).toBe("comparable");
    expect(up.delta).toBe(20);
    expect(up.percentChange).toBe(20);

    // 142: 50 -> 0 (-50, -%100)
    const toZero = comparePeriodTables(
      makeTable({ sourceId: "file-0", rows: [{ row: 2, values: ["Alfa", "50"] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", fileName: "q2.csv", rows: [{ row: 2, values: ["Alfa", "0"] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(toZero.status).toBe("comparable");
    expect(toZero.delta).toBe(-50);
    expect(toZero.percentChange).toBe(-100);

    // 142: 0 -> 20 (+20, zero-base -> percentChange null)
    const fromZero = comparePeriodTables(
      makeTable({ sourceId: "file-0", rows: [{ row: 2, values: ["Alfa", "0"] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", fileName: "q2.csv", rows: [{ row: 2, values: ["Alfa", "20"] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(fromZero.status).toBe("zero-base");
    expect(fromZero.delta).toBe(20);
    expect(fromZero.percentChange).toBeNull();
  });

  it("classifies common, addedInSecond, and missingInSecond groups with separate physical row links", () => {
    const t1 = makeTable({
      sourceId: "file-0",
      sheet: "Q1",
      rows: [
        { row: 2, values: ["Alfa", "0.10"] },
        { row: 3, values: ["Beta", "0.20"] },
      ],
    });
    const t2 = makeTable({
      sourceId: "file-0",
      sheet: "Q2",
      rows: [
        { row: 4, values: ["Alfa", "0.20"] },
        { row: 5, values: ["Gamma", "0.30"] },
      ],
    });
    const res = comparePeriodTables(
      t1,
      { ...baseSelection, sheet: "Q1" },
      t2,
      { ...baseSelection, sheet: "Q2" },
    );
    expect(res.status).toBe("comparable");
    expect(res.delta).toBe(0.2); // 0.1 + 0.2 = 0.3; 0.2 + 0.3 = 0.5; delta = 0.2 without IEEE-754 drift!
    expect(res.groups).toEqual([
      {
        group: "Alfa",
        presence: "common",
        firstValue: 0.1,
        secondValue: 0.2,
        delta: 0.1,
        contribution: 0.1,
        percentChange: 100,
        firstPhysicalRows: [2],
        secondPhysicalRows: [4],
      },
      {
        group: "Beta",
        presence: "missingInSecond",
        firstValue: 0.2,
        secondValue: null,
        delta: null,
        contribution: -0.2,
        percentChange: null,
        firstPhysicalRows: [3],
        secondPhysicalRows: [],
      },
      {
        group: "Gamma",
        presence: "addedInSecond",
        firstValue: null,
        secondValue: 0.3,
        delta: null,
        contribution: 0.3,
        percentChange: null,
        firstPhysicalRows: [],
        secondPhysicalRows: [5],
      },
    ]);
  });

  it("handles currency-mismatch, missing-period, duplicate-period, and different measure column warning", () => {
    const t1 = makeTable({ sourceId: "file-0", columns: ["Ekip", "Gelir"], rows: [{ row: 2, values: ["Alfa", "100"] }] });
    const t2 = makeTable({ sourceId: "file-1", columns: ["Ekip", "Maliyet"], rows: [{ row: 3, values: ["Alfa", "80"] }] });

    // 143: Aynı kaynak ve sayfa reddedilir.
    const dup = comparePeriodTables(t1, baseSelection, t1, baseSelection);
    expect(dup.status).toBe("duplicate-period");
    expect(dup.delta).toBeNull();

    // 140: Farklı para birimleri birleştirilmez.
    const mismatch = comparePeriodTables(t1, baseSelection, t2, { ...baseSelection, sourceId: "file-1", unit: "USD" });
    expect(mismatch.status).toBe("currency-mismatch");
    expect(mismatch.measureMismatchWarning).toBe(true);
    expect(mismatch.delta).toBeNull();

    // 146: Eksik dönemde mevcut dönem korunur.
    const missing = comparePeriodTables(t1, baseSelection, null, { ...baseSelection, sourceId: "file-1" });
    expect(missing.status).toBe("missing-period");
    expect(missing.first?.total).toBe(100);
    expect(missing.first?.physicalRows).toEqual([2]);
    expect(missing.second).toBeNull();
  });

  it("treats numeric XLSX cells as format-independent across -10..10, separates text '1.234' vs 1.234, rejects invalid rows, and verifies 100 -> 12.50", () => {
    // 061: -10..10 taraması — sayısal hücreler tr/en/plain biçiminde aynı kesin değere dönüşür.
    for (let i = -10; i <= 10; i += 1) {
      const expected = BigInt(i) * 1_000_000n;
      expect(parseScaledDecimal(i, "tr")).toBe(expected);
      expect(parseScaledDecimal(i, "en")).toBe(expected);
      expect(parseScaledDecimal(i, "plain")).toBe(expected);
    }
    expect(parseScaledDecimal(12.5, "tr")).toBe(12_500_000n);
    expect(parseScaledDecimal(1.234, "tr")).toBe(1_234_000n);
    expect(parseScaledDecimal("1.234", "tr")).toBe(1_234_000_000n);

    // 070: İki sayfalı XLSX'te 100 -> 12.50 = -87.50 (-%87.50).
    const drop = comparePeriodTables(
      makeTable({ sourceId: "file-0", sheet: "Ocak", rows: [{ row: 2, values: ["Web", 100] }] }),
      { ...baseSelection, sheet: "Ocak", numberFormat: "tr" },
      makeTable({ sourceId: "file-0", sheet: "Şubat", rows: [{ row: 5, values: ["Web", 12.5] }] }),
      { ...baseSelection, sheet: "Şubat", numberFormat: "tr" },
    );
    expect(drop.status).toBe("comparable");
    expect(drop.delta).toBe(-87.5);
    expect(drop.percentChange).toBe(-87.5);
    expect(drop.groups[0].firstPhysicalRows).toEqual([2]);
    expect(drop.groups[0].secondPhysicalRows).toEqual([5]);

    // 062, 063 & 073: Dolu satırda boş ölçüm (row 3) ve hatalı metin (row 4) sessizce düşürülmez; tamamen boş satır (row 5) empty sayılır.
    const invalid = comparePeriodTables(
      makeTable({ sourceId: "file-0", rows: [{ row: 2, values: ["Web", 100] }, { row: 3, values: ["Web", ""] }, { row: 4, values: ["Web", "bozuk"] }, { row: 5, values: ["", ""] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", rows: [{ row: 2, values: ["Web", 50] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(invalid.status).toBe("invalid-data");
    expect(invalid.invalidRows).toEqual([{ period: "first", rows: [3, 4] }]);
    expect(invalid.emptyRowCounts?.first).toBe(1);

    // 141: Grup katkı şelalesi toplamı = genel delta (Web +30, Mağaza -50, Bayi +40 = +20).
    const waterfall = comparePeriodTables(
      makeTable({ sourceId: "file-0", rows: [{ row: 2, values: ["Web", 100] }, { row: 3, values: ["Mağaza", 50] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", rows: [{ row: 2, values: ["Web", 130] }, { row: 3, values: ["Bayi", 40] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(waterfall.delta).toBe(20);
    expect(waterfall.groups.map(g => [g.group, g.contribution])).toEqual([
      ["Web", 30],
      ["Mağaza", -50],
      ["Bayi", 40],
    ]);
    expect(waterfall.groups.reduce((s, g) => s + g.contribution, 0)).toBe(waterfall.delta);
  });

  it("locks mismatched measure/group names, rejects populated blank measures, separates blank vs '—' groups, and enforces currency precision", () => {
    // 071 & 072: 100 ciro -> 120 adet uyumsuzluğunda +%20 üretilmez.
    const mismatch = comparePeriodTables(
      makeTable({ sourceId: "file-0", columns: ["Ekip", "ciro"], rows: [{ row: 2, values: ["Web", 100] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", columns: ["Ekip", "adet"], rows: [{ row: 2, values: ["Web", 120] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(mismatch.status).toBe("measure-mismatch");
    expect(mismatch.delta).toBeNull();
    expect(mismatch.percentChange).toBeNull();

    // 073: Adı dolu ama ölçümü boş satır (50 ve null) reddedilir.
    const partialBlank = comparePeriodTables(
      makeTable({ sourceId: "file-0", rows: [{ row: 2, values: ["Web", 50] }, { row: 3, values: ["Mağaza", null] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", rows: [{ row: 2, values: ["Web", 60] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(partialBlank.status).toBe("invalid-data");
    expect(partialBlank.invalidRows).toEqual([{ period: "first", rows: [3] }]);

    // 075: Para biriminde ikiden fazla ondalık basamak (TRY 1.234) reddedilir.
    const badPrecision = comparePeriodTables(
      makeTable({ sourceId: "file-0", rows: [{ row: 2, values: ["Web", "1.234"] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", rows: [{ row: 2, values: ["Web", "1.00"] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(badPrecision.status).toBe("invalid-data");

    // 074: Boş grup hücresi "(boş)" olarak gerçek "—" etiketinden ayrılır.
    const distinctGroups = comparePeriodTables(
      makeTable({ sourceId: "file-0", rows: [{ row: 2, values: ["", 10] }, { row: 3, values: ["—", 20] }] }),
      baseSelection,
      makeTable({ sourceId: "file-1", rows: [{ row: 2, values: ["", 15] }, { row: 3, values: ["—", 20] }] }),
      { ...baseSelection, sourceId: "file-1" },
    );
    expect(distinctGroups.status).toBe("comparable");
    expect(distinctGroups.groups.map(g => g.group).sort()).toEqual(["(boş)", "—"]);
  });

  it("077: matches Python ROUND_HALF_EVEN banker's rounding on exact halfway ties", () => {
    // 0.0000005 -> 0 (çift), 0.0000015 -> 0.000002 (çift), 0.0000025 -> 0.000002 (çift)
    expect(scaledToNumber(parseScaledDecimal("0.0000005", "plain")!)).toBe(0);
    expect(scaledToNumber(parseScaledDecimal("0.0000015", "plain")!)).toBe(0.000002);
    expect(scaledToNumber(parseScaledDecimal("0.0000025", "plain")!)).toBe(0.000002);
    // Yüzde: 1/40000 = 0.0025% -> 0.00% (çift), 3/40000 = 0.0075% -> 0.01% (çift)
    expect(computePercentChangeScaled(40000n, 40001n)).toBe(0);
    expect(computePercentChangeScaled(40000n, 40003n)).toBe(0.01);
  });
});
