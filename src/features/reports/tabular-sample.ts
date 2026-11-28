import type { AnalysisTable, TableSelection, TableSampleRow } from "../../../functions/src/analysis/tabular-contract";

const formats: Record<TableSelection["numberFormat"], RegExp> = {
  plain: /^[+-]?\p{Nd}+(?:\.\p{Nd}+)?$/u,
  tr: /^[+-]?(?:\p{Nd}+|\p{Nd}{1,3}(?:\.\p{Nd}{3})+)(?:,\p{Nd}+)?$/u,
  en: /^[+-]?(?:\p{Nd}+|\p{Nd}{1,3}(?:,\p{Nd}{3})+)(?:\.\p{Nd}+)?$/u,
};

type SampleIssueCode = "measure" | "format" | "precision" | "group";

// Python'un boşluk kümesini kullanır. U+FEFF dosya içinde anlamlı bir karakterdir.
function trimCell(value: string) {
  // eslint-disable-next-line no-control-regex -- Python str.strip() also strips these ASCII separators.
  return value.replace(/^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu, "");
}

// Eski katalog ve yeni kısaltma işareti için yalnız tam örnek hücreyi denetler.
function isClipped(row: TableSampleRow, column: number) {
  const value = row.values[column];
  return row.clippedColumns?.includes(column) || (typeof value === "string" && value.endsWith("…"));
}

// Negatif sayıları ve Excel'in bilimsel gösterimini ondalık basamak kaybetmeden inceler.
function hasCurrencyPrecisionIssue(value: string | number, format: TableSelection["numberFormat"]) {
  let ascii = String(value);
  if (typeof value === "string" && format === "tr") ascii = value.replace(/\./g, "").replace(",", ".");
  if (typeof value === "string" && format === "en") ascii = value.replace(/,/g, "");
  const parts = /^[+-]?\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(ascii);
  if (!parts) return false;
  const significant = (parts[1] ?? "").replace(/0+$/, "");
  return significant.length - Number(parts[2] ?? 0) > 2;
}

// Seçime göre ilk bilinen problemi döndürür. Son karar tüm satırlarda çalışan Python'a aittir.
function measureIssue(value: TableSampleRow["values"][number] | undefined, selection: TableSelection): SampleIssueCode | null {
  const text = typeof value === "string" ? trimCell(value) : value;
  if (typeof value === "string" && [...value].length > 100) return "measure";
  if ((typeof text !== "string" && typeof text !== "number") || value === "") return "measure";
  if (typeof text === "string" && !formats[selection.numberFormat].test(text)) return "format";
  if (["TRY", "USD", "EUR"].includes(selection.unit) && hasCurrencyPrecisionIssue(text, selection.numberFormat)) return "precision";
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
