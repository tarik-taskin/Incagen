import { describe, expect, it } from "vitest";
import type { ParsedDocument } from "../contracts";
import { auditPreparedTable } from "./tabular-storage";

function sampleDoc(rows: (string | number | boolean | null)[][]): ParsedDocument {
  return {
    version: 1,
    parserVersion: "1.0.0",
    sourceId: "file-0",
    fileName: "sales.csv",
    detectedMime: "text/csv",
    extension: "csv",
    category: "table",
    sha256: "a".repeat(64),
    warnings: [],
    metadata: {},
    chunks: [
      {
        id: "chunk-0",
        kind: "table",
        text: "Channel | Amount",
        locator: { section: "table", sheet: null, rowStart: 1, rowEnd: rows.length },
        table: { columns: ["Channel", "Amount"], rows },
      },
    ],
  } as unknown as ParsedDocument;
}

describe("auditPreparedTable (0039/061-070)", () => {
  it("detects invalid measure on the 6th row, blank measure, blank group, and dual-format ambiguity without leaking raw cell text", () => {
    const doc = sampleDoc([
      ["Web", "100"],
      ["Web", "200"],
      ["Store", "300"],
      ["Store", "400"],
      ["Dealer", "500"],
      ["SecretPiiName", "not-a-number"],
      ["Web", ""],
      ["", "12.34"],
      ["Web", "1.234"],
    ]);
    const result = auditPreparedTable(
      doc,
      {
        sourceId: "file-0",
        sheet: null,
        valueColumn: 1,
        groupColumn: 0,
        aggregation: "sum",
        numberFormat: "tr",
        unit: "TRY",
      },
      "prep-attempt-1",
      { rowNumbers: [2, 3, 4, 5, 6, 7, 8, 9, 10], rowNumbering: "file-line" },
    );

    expect(result.mode).toBe("full");
    expect(result.preparationAttempt).toBe("prep-attempt-1");
    expect(result.totalRows).toBe(9);
    expect(result.scannedRows).toBe(9);
    expect(result.unscannedRows).toBe(0);
    expect(result.invalidMeasureCount).toBe(1);
    expect(result.blankMeasureCount).toBe(1);
    expect(result.blankGroupCount).toBe(1);
    expect(result.ambiguousFormatCount).toBe(1);
    expect(result.uniqueGroupCount).toBe(4);
    expect(result.firstErrorRow).toBe(7);

    const ambig = result.issues.find(i => i.code === "ambiguous-format");
    expect(ambig?.interpretations).toEqual({ tr: "1234", en: "1.234" });

    // Kişisel hücre metni hiçbir hata kaydında veya JSON çıktısında yer almaz.
    expect(JSON.stringify(result)).not.toContain("SecretPiiName");
  });

  it("reports unscannedRows when maxRows budget is reached", () => {
    const rows = Array.from({ length: 12 }, (_, idx) => [`G${idx % 3}`, String(idx + 1)]);
    const res = auditPreparedTable(
      sampleDoc(rows),
      {
        sourceId: "file-0",
        sheet: null,
        valueColumn: 1,
        groupColumn: 0,
        aggregation: "sum",
        numberFormat: "plain",
        unit: "number",
      },
      "prep-attempt-2",
      { maxRows: 5 },
    );
    expect(res.totalRows).toBe(12);
    expect(res.scannedRows).toBe(5);
    expect(res.unscannedRows).toBe(7);
  });

  it("keeps full server countsByCode across all scanned rows even when issue list is truncated", () => {
    const rows = Array.from({ length: 65 }, (_, idx) => [`G${idx % 3}`, "not-a-number"]);
    const res = auditPreparedTable(
      sampleDoc(rows),
      {
        sourceId: "file-0",
        sheet: null,
        valueColumn: 1,
        groupColumn: 0,
        aggregation: "sum",
        numberFormat: "plain",
        unit: "number",
      },
      "prep-attempt-3",
    );
    expect(res.scannedRows).toBe(65);
    expect(res.invalidMeasureCount).toBe(65);
    expect(res.countsByCode?.["invalid-measure"]).toBe(65);
    expect(res.issues.length).toBeLessThan(65);
    expect(res.truncatedIssues).toBe(65 - res.issues.length);
  });
});
