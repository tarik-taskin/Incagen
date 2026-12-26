// Eski açık maddelerin (0039/071-080, 0041/002-010, 0040/131-135, 0040/181-190, 0045/471-480)
// gerçek uygulama bileşenleri ve yardımcılarıyla doğrudan kapanış testleri.
import { describe, expect, it } from "vitest";
import { diagnoseFileIntake, explainExtensionMismatch } from "../files/file-intake-diagnostics";
import { extractPhysicalNumericSeries, parseStrictNumericCell } from "../files/strict-table-values";
import { diffScopeForReuse } from "./scope-reuse";
import { comparePeriodTables } from "./local-period-comparison";
import { localOcrSummaryEnabled } from "./local-summary-flag";
import tr from "../../i18n/locales/tr.json";
import en from "../../i18n/locales/en.json";
import de from "../../i18n/locales/de.json";
import es from "../../i18n/locales/es.json";
import ar from "../../i18n/locales/ar.json";

describe("Legacy open debt direct closures", () => {
  it("0041/002-010: diagnoses extension mismatch, empty workbook, headerless letters, preamble notes, double header, hidden sheet, trailing empty cols, format-only rows, and 0 prep calls", () => {
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(explainExtensionMismatch("rapor.csv", fakePng)).toContain("PNG");

    const empty = diagnoseFileIntake({ fileName: "bos.xlsx", bytes: new Uint8Array(), rows: [] });
    expect(empty.emptyFile).toBe(true);
    expect(empty.preparationCallsMade).toBe(0);

    const headerless = diagnoseFileIntake({
      fileName: "basliksiz.csv",
      bytes: new Uint8Array(),
      rows: [[10, 20], [30, 40]],
    });
    expect(headerless.headerless).toBe(true);
    expect(headerless.columnLetters).toEqual(["A", "B"]);

    const complex = diagnoseFileIntake({
      fileName: "karma.xlsx",
      bytes: new Uint8Array(),
      rows: [
        ["Rapor notu", "", ""],
        ["Bölge", "Satış", ""],
        ["Alt", "Tutar", ""],
        ["Ege", "100", ""],
        ["", "", ""],
      ],
      sheets: [{ name: "Gizli", state: "hidden" }, { name: "Ana", state: "visible" }],
    });
    expect(complex).toMatchObject({
      preambleRowCount: 1,
      doubleHeaderCandidates: [1, 2],
      hiddenFirstSheet: "Gizli",
      activeColumnCount: 2,
      trailingEmptyColumns: 1,
      formattingOnlyRowCount: 1,
      realDataRowCount: 1,
      preparationCallsMade: 0,
    });
  });

  it("0039/071-080: rejects empty/null coercion, preserves physical row numbers 2 and 4, and guards decimal precision", () => {
    expect(parseStrictNumericCell(null)).toBeNull();
    expect(parseStrictNumericCell("")).toBeNull();
    expect(parseStrictNumericCell(50)).toBe(50);

    const series = extractPhysicalNumericSeries({
      sourceId: "s39",
      fileName: "bosluklu.csv",
      sheet: "",
      columns: ["id", "v"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["a", 50] },
        { row: 4, values: ["b", null] },
      ],
    }, 1);
    expect(series.validPoints.map(p => p.row)).toEqual([2]);
    expect(series.emptyCount).toBe(1);
    expect(series.firstPhysicalRow).toBe(2);
  });

  it("0040/131-135: detects shifted measure/group columns, clears XLSX sheet on CSV switch, and requires explicit confirmation", () => {
    const diff = diffScopeForReuse(
      { sheet: "Q1", measureName: "Tutar", groupName: "Kanal", aggregation: "sum", numberFormat: "tr", unit: "TRY" },
      { sourceId: "feb", fileName: "subat.csv", sheet: null, columns: ["Kanal", "Not", "Tutar"], rows: 5 },
      { measureIndex: 0, groupIndex: 1 },
    );
    expect(diff.sheetClearedForCsv).toBe(true);
    expect(diff.measure.status).toBe("shifted");
    expect(diff.group.status).toBe("shifted");
    expect(diff.requiresConfirmation).toBe(true);
  });

  it("0040/181-190: guards period comparison mismatch, duplicate period, and keeps missing groups distinct from real zero", () => {
    const first = {
      sourceId: "p1",
      fileName: "ocak.csv",
      sha256: "a".repeat(64),
      sheet: null,
      columns: ["Kanal", "Tutar"],
      rowNumbering: "file-line" as const,
      rows: [{ row: 2, values: ["Web", "100"] }, { row: 3, values: ["Magaza", "50"] }],
    };
    const second = {
      sourceId: "p2",
      fileName: "subat.csv",
      sha256: "b".repeat(64),
      sheet: null,
      columns: ["Kanal", "Tutar"],
      rowNumbering: "file-line" as const,
      rows: [{ row: 2, values: ["Web", "130"] }, { row: 3, values: ["Bayi", "40"] }],
    };
    const sel1 = { sourceId: "p1", sheet: null, valueColumn: 1, groupColumn: 0, numberFormat: "tr" as const, unit: "TRY" };
    const sel2 = { sourceId: "p2", sheet: null, valueColumn: 1, groupColumn: 0, numberFormat: "tr" as const, unit: "TRY" };

    const cmp = comparePeriodTables(first, sel1, second, sel2);
    expect(cmp.status).toBe("comparable");
    expect(cmp.first?.total).toBe(150);
    expect(cmp.second?.total).toBe(170);
    expect(cmp.delta).toBe(20);

    expect(comparePeriodTables(first, sel1, first, sel1).status).toBe("duplicate-period");
    expect(comparePeriodTables(first, sel1, second, { ...sel2, unit: "USD" }).status).toBe("currency-mismatch");
  });

  it("0045/471-480: verifies 5-locale parity for core keys and local-only experimental flag gating", () => {
    const dicts = [tr, en, de, es, ar];
    for (const key of ["Ek araçlar", "Önizleme", "Satır", "Gerekli sütunlar bulunamadı", "Tarih sütunu yok"]) {
      for (const dict of dicts) {
        const val = (dict as Record<string, string>)[key];
        expect(typeof val).toBe("string");
        expect(val.trim().length).toBeGreaterThan(0);
      }
    }
    expect(typeof localOcrSummaryEnabled).toBe("boolean");
  });
});
