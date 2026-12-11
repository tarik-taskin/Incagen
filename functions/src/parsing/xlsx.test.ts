import ExcelJS, { type CellValue } from "exceljs";
import { describe, expect, it } from "vitest";
import { PARSING_LIMITS, type ParsedCell } from "../contracts";
import { parseDocument } from "./index";

const arrangements = [
  { name: "tek sayfa", selected: "Hizmetler", before: [], after: [] },
  { name: "diğer tablo önce", selected: "Services", before: ["Budget"], after: [] },
  { name: "diğer tablo sonra", selected: "Leistungen", before: [], after: ["Kosten"] },
  { name: "boş sayfa önce", selected: "Servicios", before: ["Empty"], after: [] },
  { name: "iki tablo arasında", selected: "الخدمات", before: ["Budget"], after: ["Costs"] },
];

const cases: {
  name: string;
  row: number;
  column: number;
  input?: CellValue;
  expected?: ParsedCell;
  missingHeader?: boolean;
  error?: string;
}[] = [
  { name: "bitişik satır ve sütun", row: 2, column: 2 },
  { name: "boş satırlardan sonra", row: 7, column: 2 },
  { name: "boş sütunlardan sonra", row: 2, column: 4 },
  { name: "boş satır ve sütundan sonra", row: 7, column: 4 },
  { name: "başlıksız fiziksel sütun", row: 5, column: 5, missingHeader: true },
  { name: "ilk parçanın son satırı", row: 501, column: 2 },
  { name: "ikinci parçanın ilk satırında sıfır", row: 502, column: 3, input: 0, expected: 0 },
  { name: "üçüncü parçada false hücresi", row: 1002, column: 8, input: false, expected: false },
  { name: "boşluk sonrası önceden hesaplanmış formül", row: 12, column: 5, input: { formula: "20+20", result: 40 }, expected: 40 },
  { name: "izin verilen son fiziksel sütun", row: 4, column: PARSING_LIMITS.tableColumns },
  { name: "sütun sınırı aşımı", row: 2, column: PARSING_LIMITS.tableColumns + 1, error: "Sütun sınırı aşıldı" },
  { name: "satır sınırı aşımı", row: PARSING_LIMITS.tableRows + 2, column: 2, error: "XLSX toplam satır sınırını aşıyor" },
  { name: "hücre bütçesi aşımı", row: 2502, column: PARSING_LIMITS.tableColumns, error: "XLSX toplam hücre sınırını aşıyor" },
];

// Diğer tablolar seçilen tablonun kaynak satırı veya ölçüm sütunuyla karışmamalı.
function addOtherSheet(workbook: ExcelJS.Workbook, name: string) {
  const sheet = workbook.addWorksheet(name);
  if (name !== "Empty") sheet.addRows([["Group", "Value"], ["Excluded", 999]]);
}

describe.each(arrangements)("XLSX fiziksel kapsam · $name", ({ selected, before, after }) => {
  it.each(cases)("$name", async ({ row, column, input, expected, missingHeader, error }) => {
    const workbook = new ExcelJS.Workbook();
    before.forEach(name => addOtherSheet(workbook, name));
    const worksheet = workbook.addWorksheet(selected);
    worksheet.getCell(1, 1).value = "Service";
    if (!missingHeader) worksheet.getCell(1, column).value = "Amount";
    worksheet.getCell(row, 1).value = "Included";
    worksheet.getCell(row, column).value = input ?? 40;
    after.forEach(name => addOtherSheet(workbook, name));

    const data = Buffer.from(await workbook.xlsx.writeBuffer());
    const outcome = parseDocument({
      sourceId: "file-0", fileName: "physical-scope.xlsx", data,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    if (error) {
      await expect(outcome).rejects.toThrow(error);
      return;
    }

    const parsed = await outcome;
    expect(parsed.metadata.sheets).toBe(workbook.worksheets.length);
    if (before.includes("Empty")) expect(parsed.warnings).toContain("Empty: boş çalışma sayfası atlandı.");
    const chunks = parsed.chunks.filter(chunk => chunk.locator.sheet === selected);
    const first = chunks[0];
    const last = chunks.at(-1)!;
    expect(first.locator.rowStart).toBe(2);
    expect(last.locator.rowEnd).toBe(row);
    expect(last.locator.rowStart).toBe(2 + Math.floor((row - 2) / 500) * 500);
    expect(first.table?.columns).toHaveLength(column);
    expect(first.table?.columns[column - 1]).toBe(missingHeader ? `Sütun ${column}` : "Amount");
    const rows = chunks.flatMap(chunk => chunk.table!.rows);
    expect(rows).toHaveLength(row - 1);
    expect(rows.filter(values => values.some(value => value !== null))).toEqual([
      ["Included", ...Array<null>(column - 2).fill(null), expected ?? input ?? 40],
    ]);
  });
});
