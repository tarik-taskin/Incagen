import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDelimitedPreviewRows, scoreDelimiterCandidates } from "../files/delimiter-inspector";

interface MinimalCell {
  value: unknown;
  formula?: string;
}
interface MinimalRow {
  values: unknown[];
  eachCell: (cb: (cell: MinimalCell) => void) => void;
}
interface MinimalSheet {
  name: string;
  addRow: (values: unknown[]) => void;
  eachRow: (cb: (row: MinimalRow, rowNumber: number) => void) => void;
}
interface MinimalWorkbook {
  addWorksheet: (name: string) => MinimalSheet;
  xlsx: {
    writeBuffer: () => Promise<ArrayBuffer | Uint8Array>;
    load: (data: ArrayBuffer | Uint8Array) => Promise<void>;
  };
  worksheets: MinimalSheet[];
}

const require = createRequire(import.meta.url);
const ExcelJS = require(resolve(process.cwd(), "functions/node_modules/exceljs/excel.js")) as {
  Workbook: new () => MinimalWorkbook;
};

describe("example onboarding verification (0040/121-123, 126-127)", () => {
  it("121: binds atlas-satis-2025.csv gross revenue total to independent expected.json answer key", () => {
    const csv = readFileSync(resolve(process.cwd(), "src/features/reports/originals/atlas-satis-2025.csv"), "utf8").trim();
    const expected = JSON.parse(readFileSync(resolve(process.cwd(), "fixtures/company-example/v3/expected.json"), "utf8")) as {
      year: { gross: number; discounts: number; refunds: number };
    };
    const { rows, unclosedQuote } = parseDelimitedPreviewRows(csv, ",");
    expect(unclosedQuote).toBeNull();
    const header = rows[0];
    const revIdx = header.indexOf("gross_revenue_try");
    const discIdx = header.indexOf("discount_try");
    const credIdx = header.indexOf("service_credit_try");
    expect(revIdx).toBeGreaterThanOrEqual(0);

    const toCents = (raw: string) => {
      const [intPart, fracPart = ""] = raw.trim().split(".");
      return BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, "0").slice(0, 2));
    };
    let grossCents = 0n;
    let discountCents = 0n;
    let refundCents = 0n;
    for (let i = 1; i < rows.length; i += 1) {
      grossCents += toCents(rows[i][revIdx]);
      discountCents += toCents(rows[i][discIdx]);
      refundCents += toCents(rows[i][credIdx]);
    }
    expect(rows.length - 1).toBe(3456);
    expect(grossCents).toBe(BigInt(Math.round(expected.year.gross * 100)));
    expect(discountCents).toBe(BigInt(Math.round(expected.year.discounts * 100)));
    expect(refundCents).toBe(BigInt(Math.round(expected.year.refunds * 100)));
  });

  it("122-123: generates a two-sheet formula-free XLSX and previews both sheet totals separately", async () => {
    const wb = new ExcelJS.Workbook();
    const services = wb.addWorksheet("Hizmetler");
    services.addRow(["Grup", "Tutar", "Birim"]);
    services.addRow(["A", 10, "EUR"]);
    services.addRow(["A", 20, "EUR"]);
    services.addRow(["B", 90, "EUR"]);
    const notes = wb.addWorksheet("Notlar");
    notes.addRow(["Etiket", "Tutar", "Birim"]);
    notes.addRow(["Kapsam disi", 999999, "EUR"]);

    const buffer = await wb.xlsx.writeBuffer();
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buffer);

    expect(reloaded.worksheets.map(s => s.name)).toEqual(["Hizmetler", "Notlar"]);
    const sheetSummaries = reloaded.worksheets.map(sheet => {
      let formulaCount = 0;
      const amounts: number[] = [];
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        row.eachCell(cell => {
          if (cell.formula) formulaCount += 1;
        });
        const amount = Number(row.values[2]);
        if (Number.isFinite(amount)) amounts.push(amount);
      });
      const total = amounts.reduce((sum, n) => sum + n, 0);
      const mean = amounts.length > 0 ? total / amounts.length : 0;
      return { name: sheet.name, formulaCount, count: amounts.length, total, mean };
    });

    expect(sheetSummaries[0]).toEqual({ name: "Hizmetler", formulaCount: 0, count: 3, total: 120, mean: 40 });
    expect(sheetSummaries[1]).toEqual({ name: "Notlar", formulaCount: 0, count: 1, total: 999999, mean: 999999 });
  });

  it("126-127: aligns user headers with sample columns and flags a wrong delimiter with a concrete row preview", () => {
    const sampleHeaders = ["period", "category", "gross_revenue_try"];
    const userHeaders = ["category", "gross_revenue_try", "custom_note"];
    const overlap = userHeaders.filter(h => sampleHeaders.includes(h));
    const missingFromUser = sampleHeaders.filter(h => !userHeaders.includes(h));
    const extraInUser = userHeaders.filter(h => !sampleHeaders.includes(h));
    expect(overlap).toEqual(["category", "gross_revenue_try"]);
    expect(missingFromUser).toEqual(["period"]);
    expect(extraInUser).toEqual(["custom_note"]);

    const semicolonSample = "kategori;tutar;birim\nBulut;1200;TRY\nDanismanlik;800;TRY";
    const wrongComma = parseDelimitedPreviewRows(semicolonSample, ",");
    expect(wrongComma.rows[0]).toHaveLength(1);
    const ranked = scoreDelimiterCandidates(semicolonSample);
    expect(ranked[0]).toMatchObject({ delimiter: ";", modeColumns: 3 });
    const rightSemi = parseDelimitedPreviewRows(semicolonSample, ranked[0].delimiter);
    expect(rightSemi.rows[0]).toEqual(["kategori", "tutar", "birim"]);
    expect(rightSemi.rows[1]).toEqual(["Bulut", "1200", "TRY"]);
  });
});
