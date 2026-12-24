// TASK-0041/031-100: Seçili tablo önizlemesinde yerel veri kalitesi özetini tek yerde toplar.
// Ağ, kota veya Firestore çağrısı yapmadan mevcut saf yardımcıları bağlam içinde çalıştırır.
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { computeFillRatio, computeMixedTypeRatios, countDistinctValues, countInvisibleWhitespaceCells } from "./column-profiler";
import { classifyIsoVsRegionalDate, detectAmbiguousDayMonth } from "./date-auditor";
import { findExtraColumnRows } from "./delimiter-inspector";
import { countReplacementCharacters } from "./encoding-preview";
import { listMixedCurrencies } from "./numeric-format-inspector";
import { suggestBlankRowBlocks } from "./table-boundary";
import { countExcelErrorValues } from "./workbook-explorer";

export interface TablePreviewQualitySummary {
  checkedSampleRows: number;
  blockCount: number;
  extraColumnRowCount: number;
  excelErrorCount: number;
  replacementCharCount: number;
  invisibleSpaceCount: number;
  mixedCurrencyCount: number;
  ambiguousDateCount: number;
  mixedTypeColumnCount: number;
  emptyCellRatio: number;
  distinctColumnSample: Array<{ column: string; distinct: number; fillRatio: number }>;
}

// Seçili tablonun örnek satırlarını kodlama, sınır, profil, sayısal biçim ve tarih kalitesi açısından özetler.
export function summarizeTablePreviewQuality(table: AnalysisTable): TablePreviewQualitySummary {
  const sampleRows = (table.sampleRows ?? []).map(row => row.values);
  const blockCount = suggestBlankRowBlocks(sampleRows).length;
  const extraColumnRowCount = findExtraColumnRows(
    sampleRows.map(r => r.map(v => (v === null || v === undefined ? "" : String(v)))),
    table.columns.length,
  ).length;
  const flatCells = sampleRows.flat();
  const stringCells = flatCells.map(v => (v === null || v === undefined ? "" : String(v)));
  const excelErrorCount = countExcelErrorValues(flatCells.map(value => ({ value }))).total;
  const replacementCharCount = countReplacementCharacters(stringCells.join(" "));
  const invisibleSpaceCount = countInvisibleWhitespaceCells(flatCells);
  const mixedCurrencyCount = listMixedCurrencies(stringCells).currencies.length;
  const ambiguousDateCount = stringCells.filter(s => classifyIsoVsRegionalDate(s) === "regional" && detectAmbiguousDayMonth(s)).length;
  const fill = computeFillRatio(flatCells);

  let mixedTypeColumnCount = 0;
  const distinctColumnSample: Array<{ column: string; distinct: number; fillRatio: number }> = [];
  table.columns.forEach((column, colIdx) => {
    const colValues = sampleRows.map(row => row[colIdx]);
    if (computeMixedTypeRatios(colValues).isMixed) mixedTypeColumnCount += 1;
    if (colIdx < 6) {
      distinctColumnSample.push({
        column,
        distinct: countDistinctValues(colValues),
        fillRatio: computeFillRatio(colValues).fillRatio,
      });
    }
  });

  return {
    checkedSampleRows: sampleRows.length,
    blockCount,
    extraColumnRowCount,
    excelErrorCount,
    replacementCharCount,
    invisibleSpaceCount,
    mixedCurrencyCount,
    ambiguousDateCount,
    mixedTypeColumnCount,
    emptyCellRatio: fill.emptyRatio,
    distinctColumnSample,
  };
}
