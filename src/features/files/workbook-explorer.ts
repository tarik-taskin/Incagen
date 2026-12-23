// TASK-0041/051-060: Excel çalışma kitabı gezgini için saf, ağsız inceleme yardımcıları.
import { columnIndexToLetter } from "./file-intake-diagnostics";

export interface ExplorerSheetMeta {
  name: string;
  state: "visible" | "hidden" | "veryHidden";
  rowCount: number;
  columnCount: number;
  usedRange?: string | null;
}

export interface SheetCellInfo {
  row: number; // 1-based
  col: number; // 1-based
  value: unknown;
  formula?: string | null;
  hasCachedResult?: boolean;
  numFmt?: string | null;
}

export interface MergedRangeInfo {
  startRow: number; // 1-based
  endRow: number;
  startCol: number; // 1-based
  endCol: number;
}

export type ExcelErrorToken = "#DIV/0!" | "#REF!" | "#VALUE!" | "#NAME?" | "#N/A" | "#NUM!" | "#NULL!";

const EXCEL_ERRORS: readonly ExcelErrorToken[] = ["#DIV/0!", "#REF!", "#VALUE!", "#NAME?", "#N/A", "#NUM!", "#NULL!"];

// 051: Çalışma kitabı sayfalarını seçili dilin harf kurallarına göre ada göre arar.
export function searchSheetsByName(sheets: readonly ExplorerSheetMeta[], query: string, locale = "tr"): ExplorerSheetMeta[] {
  const needle = query.trim().toLocaleLowerCase(locale);
  if (!needle) return [...sheets];
  return sheets.filter(sheet => sheet.name.toLocaleLowerCase(locale).includes(needle));
}

// 052: Dolu hücre koordinatlarından A1 biçiminde kullanılan aralığı hesaplar.
export function computeSheetUsedRange(cells: readonly Pick<SheetCellInfo, "row" | "col" | "value">[]): string | null {
  const filled = cells.filter(cell => cell.value !== null && cell.value !== undefined && String(cell.value).trim() !== "");
  if (filled.length === 0) return null;
  let minRow = Infinity;
  let maxRow = -Infinity;
  let minCol = Infinity;
  let maxCol = -Infinity;
  for (const cell of filled) {
    if (cell.row < minRow) minRow = cell.row;
    if (cell.row > maxRow) maxRow = cell.row;
    if (cell.col < minCol) minCol = cell.col;
    if (cell.col > maxCol) maxCol = cell.col;
  }
  return `${columnIndexToLetter(minCol - 1)}${minRow}:${columnIndexToLetter(maxCol - 1)}${maxRow}`;
}

// 053: Gizli ve çok gizli sayfaları görünür sayfalardan ayrı etiketler.
export function labelHiddenSheets(sheets: readonly ExplorerSheetMeta[]) {
  return sheets.map(sheet => ({
    ...sheet,
    isHidden: sheet.state !== "visible",
    visibilityLabel: sheet.state === "visible" ? "görünür" : sheet.state === "veryHidden" ? "çok gizli" : "gizli",
  }));
}

// 054: Filtre nedeniyle gizlenen satırların kapsama etkisini sayısal ve metinsel olarak açıklar.
export function explainFilteredRowImpact(totalRows: number, hiddenByFilterRows: number) {
  const safeTotal = Math.max(0, Math.floor(totalRows));
  const safeHidden = Math.min(safeTotal, Math.max(0, Math.floor(hiddenByFilterRows)));
  const visibleRows = safeTotal - safeHidden;
  const hiddenRatio = safeTotal > 0 ? safeHidden / safeTotal : 0;
  return {
    totalRows: safeTotal,
    hiddenByFilterRows: safeHidden,
    visibleRows,
    hiddenRatio,
    explanation: safeHidden === 0
      ? "Filtre nedeniyle gizlenen satır yok."
      : `${safeTotal} satırdan ${safeHidden} tanesi filtreyle gizli; kapsamdaki görünür satır sayısı ${visibleRows}.`,
  };
}

// 055: Belirtilen başlık satır sınırı içindeki birleştirilmiş hücre aralıklarını listeler.
export function listMergedHeaderRanges(merges: readonly MergedRangeInfo[], headerRowLimit = 3): string[] {
  return merges
    .filter(merge => merge.startRow >= 1 && merge.startRow <= headerRowLimit)
    .map(merge => `${columnIndexToLetter(merge.startCol - 1)}${merge.startRow}:${columnIndexToLetter(merge.endCol - 1)}${merge.endRow}`);
}

// 056: Sayfadaki formül ve sabit hücre sayılarını ayırır.
export function countFormulaVsConstantCells(cells: readonly Pick<SheetCellInfo, "value" | "formula">[]) {
  let formulas = 0;
  let constants = 0;
  let empty = 0;
  for (const cell of cells) {
    if (cell.formula && cell.formula.trim().length > 0) {
      formulas += 1;
    } else if (cell.value !== null && cell.value !== undefined && String(cell.value).trim() !== "") {
      constants += 1;
    } else {
      empty += 1;
    }
  }
  return { formulas, constants, empty };
}

// 057: Seçili ölçüm sütununda önbellek sonucu olmayan formül hücrelerini işaretler.
export function flagUncachedMeasureFormulas(cells: readonly SheetCellInfo[], measureColumn: number): Array<{ address: string; formula: string }> {
  return cells
    .filter(cell => cell.col === measureColumn && cell.formula && cell.formula.trim().length > 0 && !cell.hasCachedResult)
    .map(cell => ({
      address: `${columnIndexToLetter(cell.col - 1)}${cell.row}`,
      formula: cell.formula!.trim(),
    }));
}

// 058: Excel hata değerlerini (#DIV/0!, #REF!, #N/A vb.) türlerine göre sayar.
export function countExcelErrorValues(cells: readonly Pick<SheetCellInfo, "value">[]) {
  const byType: Partial<Record<ExcelErrorToken, number>> = {};
  let total = 0;
  for (const cell of cells) {
    if (typeof cell.value !== "string") continue;
    const trimmed = cell.value.trim().toUpperCase() as ExcelErrorToken;
    if (EXCEL_ERRORS.includes(trimmed)) {
      byType[trimmed] = (byType[trimmed] ?? 0) + 1;
      total += 1;
    }
  }
  return { total, byType };
}

// 059: Sayısal değer taşıyıp tarih biçimiyle (yyyy, dd, mm) işaretlenmiş hücreleri tanıtır.
export function detectDateFormattedNumbers(cells: readonly SheetCellInfo[]) {
  const dateFmtPattern = /[dy]/i;
  return cells
    .filter(cell => typeof cell.value === "number" && Number.isFinite(cell.value) && typeof cell.numFmt === "string" && dateFmtPattern.test(cell.numFmt))
    .map(cell => ({
      address: `${columnIndexToLetter(cell.col - 1)}${cell.row}`,
      serial: cell.value as number,
      numFmt: cell.numFmt!,
    }));
}

// 060: Aktif sayfa değiştiğinde ilgili sayfanın aralık özetini tazeler.
export function refreshSheetRangeSummary(sheets: readonly ExplorerSheetMeta[], activeSheetName: string) {
  const sheet = sheets.find(item => item.name === activeSheetName);
  if (!sheet) return null;
  return {
    name: sheet.name,
    isHidden: sheet.state !== "visible",
    rowCount: sheet.rowCount,
    columnCount: sheet.columnCount,
    usedRange: sheet.usedRange ?? (sheet.rowCount > 0 && sheet.columnCount > 0
      ? `A1:${columnIndexToLetter(sheet.columnCount - 1)}${sheet.rowCount}`
      : null),
  };
}
