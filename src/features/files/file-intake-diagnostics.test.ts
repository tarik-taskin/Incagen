import { describe, expect, it } from "vitest";
import {
  columnIndexToLetter,
  detectBinaryMagicFormat,
  diagnoseFileIntake,
  explainExtensionMismatch,
  inspectTableIntakeRows,
  suggestDelimitedFormat,
} from "./file-intake-diagnostics";

describe("file-intake-diagnostics (TASK-0041/001-010)", () => {
  it("001: suggests CSV or TSV for extensionless delimited text and ignores inconsistent/single-line input", () => {
    expect(suggestDelimitedFormat("rapor", "ad;tutar\nWeb;100\nStore;200")).toBe("csv");
    expect(suggestDelimitedFormat("rapor", "ad\ttutar\nWeb\t100\nStore\t200")).toBe("tsv");
    expect(suggestDelimitedFormat("rapor.txt", "ad,tutar\nWeb,100")).toBeNull();
    expect(suggestDelimitedFormat("rapor", "tek satir")).toBeNull();
  });

  it("002: detects PNG/JPEG/WEBP/PDF/ZIP magic bytes and explains wrong extensions", () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const pdfBytes = new TextEncoder().encode("%PDF-1.7 sample");
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);
    expect(detectBinaryMagicFormat(pngBytes)).toBe("png");
    expect(detectBinaryMagicFormat(pdfBytes)).toBe("pdf");
    expect(detectBinaryMagicFormat(zipBytes)).toBe("zip");
    expect(explainExtensionMismatch("tablo.csv", pngBytes)).toContain("PNG");
    expect(explainExtensionMismatch("rapor.pdf", pdfBytes)).toBeNull();
    expect(explainExtensionMismatch("butce.xlsx", zipBytes)).toBeNull();
  });

  it("003, 007-009: separates empty workbooks, hidden first sheet, trailing empty columns, and formatting-only rows", () => {
    const empty = inspectTableIntakeRows([["", "  "], [null, undefined]], [{ name: "Gizli", state: "hidden" }]);
    expect(empty.emptyFile).toBe(true);
    expect(empty.hiddenFirstSheet).toBe("Gizli");
    expect(empty.formattingOnlyRowCount).toBe(2);
    expect(empty.realDataRowCount).toBe(0);

    const withTrailing = inspectTableIntakeRows([
      ["Kanal", "Tutar", "", ""],
      ["Web", 100, null, ""],
      ["", "", "", ""],
      ["Store", 200, "", ""],
    ]);
    expect(withTrailing.emptyFile).toBe(false);
    expect(withTrailing.activeColumnCount).toBe(2);
    expect(withTrailing.trailingEmptyColumns).toBe(2);
    expect(withTrailing.formattingOnlyRowCount).toBe(1);
    expect(withTrailing.realDataRowCount).toBe(2);
  });

  it("004-006, 010: generates Excel letters for headerless rows, detects preamble & double headers, and consumes zero preparation calls", () => {
    expect([columnIndexToLetter(0), columnIndexToLetter(25), columnIndexToLetter(26), columnIndexToLetter(-1)])
      .toEqual(["A", "Z", "AA", ""]);

    const headerless = inspectTableIntakeRows([["100", "200"], ["300", "400"]]);
    expect(headerless.headerless).toBe(true);
    expect(headerless.columnLetters).toEqual(["A", "B"]);
    expect(headerless.realDataRowCount).toBe(2);

    const doubleHeader = inspectTableIntakeRows([
      ["Rapor Açıklama Notu", ""],
      ["Satış", "Gider"],
      ["TRY", "USD"],
      ["100", "50"],
    ]);
    expect(doubleHeader.preambleRowCount).toBe(1);
    expect(doubleHeader.doubleHeaderCandidates).toEqual([1, 2]);
    expect(doubleHeader.realDataRowCount).toBe(1);

    const full = diagnoseFileIntake({
      fileName: "satis",
      bytes: new Uint8Array([0x61, 0x2c, 0x62]),
      sampleText: "kanal,tutar\nWeb,100\nStore,200",
      rows: [["kanal", "tutar"], ["Web", "100"], ["Store", "200"]],
    });
    expect(full.suggestedFormat).toBe("csv");
    expect(full.preparationCallsMade).toBe(0);
  });
});
