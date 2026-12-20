import type { AnalysisTable, TableSelection, TableSampleRow } from "../../../functions/src/analysis/tabular-contract";

const formats: Record<TableSelection["numberFormat"], RegExp> = {
  plain: /^[+-]?\p{Nd}+(?:\.\p{Nd}+)?$/u,
  tr: /^[+-]?(?:\p{Nd}+|\p{Nd}{1,3}(?:\.\p{Nd}{3})+)(?:,\p{Nd}+)?$/u,
  en: /^[+-]?(?:\p{Nd}+|\p{Nd}{1,3}(?:,\p{Nd}{3})+)(?:\.\p{Nd}+)?$/u,
};

type SampleIssueCode = "measure" | "format" | "range" | "precision" | "group";
const decimalDigit = /\p{Nd}/u;
const maximumMeasure = "1000000000000";

// Python'un boşluk kümesini kullanır. U+FEFF dosya içinde anlamlı bir karakterdir.
function trimCell(value: string) {
  // eslint-disable-next-line no-control-regex -- Python str.strip() also strips these ASCII separators.
  return value.replace(/^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu, "");
}

// Eski katalog ve yeni kısaltma işareti için yalnız tam örnek hücreyi denetler.
function isClipped(row: TableSampleRow, column: number) {
  const value = row.values[column];
  return row.clippedColumns?.includes(column) ?? (typeof value === "string" && value.endsWith("…"));
}

// Unicode Nd rakamları aralıksız 0–9 dizileri halinde kodlanır. Python Decimal ile aynı değeri alır.
function asciiDecimal(value: string, format: TableSelection["numberFormat"]) {
  const normalized = format === "tr" ? value.replace(/\./g, "").replace(",", ".")
    : format === "en" ? value.replace(/,/g, "") : value;
  return normalized.replace(/\p{Nd}/gu, digit => {
    if (/^[0-9]$/.test(digit)) return digit;
    const point = digit.codePointAt(0)!;
    let start = point;
    while (decimalDigit.test(String.fromCodePoint(start - 1))) start -= 1;
    return String((point - start) % 10);
  });
}

// Seçime göre ilk bilinen problemi döndürür. Son karar tüm satırlarda çalışan Python'a aittir.
function measureIssue(value: TableSampleRow["values"][number] | undefined, selection: TableSelection): SampleIssueCode | null {
  const text = typeof value === "string" ? trimCell(value) : value;
  if (typeof value === "string" && [...value].length > 100) return "measure";
  if ((typeof text !== "string" && typeof text !== "number") || value === "") return "measure";
  if (typeof text === "string" && !formats[selection.numberFormat].test(text)) return "format";
  if (typeof text === "number" && (!Number.isFinite(text) || Math.abs(text) > Number(maximumMeasure))) return "range";
  const decimal = typeof text === "string" ? asciiDecimal(text, selection.numberFormat) : String(text);
  const parts = /^[+-]?(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(decimal)!;
  const significant = (parts[2] ?? "").replace(/0+$/, "");
  if (typeof text === "string") {
    const integer = parts[1].replace(/^0+/, "");
    if (integer.length > maximumMeasure.length
      || (integer.length === maximumMeasure.length && (integer > maximumMeasure || (integer === maximumMeasure && significant)))) return "range";
  }
  if (["TRY", "USD", "EUR"].includes(selection.unit) && significant.length - Number(parts[3] ?? 0) > 2) return "precision";
  return null;
}

// Hatalı örnekler birer kez ve fiziksel konumlarıyla gösterilir. Örnek yoksa sonuç varsayılmaz.
export function inspectTableSample(table: AnalysisTable, selection: TableSelection) {
  const firstRows = new Map<SampleIssueCode, number>();
  for (const row of table.sampleRows ?? []) {
    if (!row.values.some(cell => cell !== null && (typeof cell !== "string" || trimCell(cell) !== ""))) continue;
    const measure = selection.valueColumn;
    if (selection.aggregation !== "count" && measure !== null && !isClipped(row, measure)) {
      const issue = measureIssue(row.values[measure], selection);
      if (issue && !firstRows.has(issue)) firstRows.set(issue, row.row);
    }
    const group = selection.groupColumn;
    if (group !== null && !isClipped(row, group) && !firstRows.has("group")) {
      const value = row.values[group];
      const text = typeof value === "number" || typeof value === "string" ? String(value) : "";
      if (!text || trimCell(text) !== text || [...text].length > 200) firstRows.set("group", row.row);
    }
  }
  return [...firstRows].map(([code, row]) => ({ code, row }));
}

export interface TableSampleAudit {
  checkedRows: number;
  totalRows: number;
  emptyMeasureCount: number;
  uniqueGroupCount: number | null;
  issues: { code: SampleIssueCode; row: number }[];
  ambiguities: { row: number; raw: string; trValue: string; enValue: string }[];
  isPartialSample: boolean;
}

// Seçili tablonun örnek satırlarından boş ölçüm, biçim çelişkisi, benzersiz grup ve hata konumlarını kota harcamadan çıkarır.
export function auditTableSample(table: AnalysisTable, selection: TableSelection): TableSampleAudit {
  const sampleRows = table.sampleRows ?? [];
  let checkedRows = 0;
  let emptyMeasureCount = 0;
  const groups = new Set<string>();
  const issues: { code: SampleIssueCode; row: number }[] = [];
  const ambiguities: { row: number; raw: string; trValue: string; enValue: string }[] = [];
  const ambiguousPattern = /^[+-]?\d{1,3}[.,]\d{3}$/;

  for (const row of sampleRows) {
    if (!row.values.some(cell => cell !== null && (typeof cell !== "string" || trimCell(cell) !== ""))) continue;
    checkedRows += 1;
    const measure = selection.valueColumn;
    if (selection.aggregation !== "count" && measure !== null && !isClipped(row, measure)) {
      const rawVal = row.values[measure];
      if (rawVal === null || rawVal === undefined || (typeof rawVal === "string" && trimCell(rawVal) === "")) {
        emptyMeasureCount += 1;
      } else {
        const issue = measureIssue(rawVal, selection);
        if (issue) issues.push({ code: issue, row: row.row });
        if (typeof rawVal === "string") {
          const trimmed = trimCell(rawVal);
          if (ambiguousPattern.test(trimmed)) {
            ambiguities.push({
              row: row.row,
              raw: trimmed,
              trValue: asciiDecimal(trimmed, "tr"),
              enValue: asciiDecimal(trimmed, "en"),
            });
          }
        }
      }
    }
    const group = selection.groupColumn;
    if (group !== null && !isClipped(row, group)) {
      const value = row.values[group];
      const text = typeof value === "number" || typeof value === "string" ? trimCell(String(value)) : "";
      if (!text || [...text].length > 200) issues.push({ code: "group", row: row.row });
      else groups.add(text);
    }
  }

  return {
    checkedRows,
    totalRows: table.rows,
    emptyMeasureCount,
    uniqueGroupCount: selection.groupColumn !== null ? groups.size : null,
    issues,
    ambiguities,
    isPartialSample: checkedRows < table.rows,
  };
}
