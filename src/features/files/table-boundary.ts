// TASK-0041/061-070: Tek sayfa içinde tablo sınırı seçimi ve özgün hücre adresi koruması.
import { columnIndexToLetter } from "./file-intake-diagnostics";

export interface GridBounds {
  startRow: number; // 1-based inclusive
  endRow: number;
  startCol: number; // 1-based inclusive
  endCol: number;
}

const isFilled = (value: unknown) => value !== null && value !== undefined && String(value).trim() !== "";

// 061: Boş satırlarla ayrılan dikey tablo bloklarını önerir.
export function suggestBlankRowBlocks(grid: readonly (readonly unknown[])[]): GridBounds[] {
  const blocks: GridBounds[] = [];
  let startRow = -1;
  let minCol = Infinity;
  let maxCol = -1;

  for (let r = 0; r < grid.length; r += 1) {
    const row = grid[r];
    let rowHasData = false;
    for (let c = 0; c < row.length; c += 1) {
      if (isFilled(row[c])) {
        rowHasData = true;
        if (c + 1 < minCol) minCol = c + 1;
        if (c + 1 > maxCol) maxCol = c + 1;
      }
    }
    if (rowHasData && startRow < 0) startRow = r + 1;
    if (!rowHasData && startRow >= 0) {
      blocks.push({ startRow, endRow: r, startCol: minCol, endCol: maxCol });
      startRow = -1;
      minCol = Infinity;
      maxCol = -1;
    }
  }
  if (startRow >= 0) {
    blocks.push({ startRow, endRow: grid.length, startCol: minCol, endCol: maxCol });
  }
  return blocks;
}

// 062: Tamamen boş sütunlarla ayrılan yatay komşu blokları ayırt eder.
export function detectHorizontalAdjacentBlocks(grid: readonly (readonly unknown[])[]): GridBounds[] {
  const maxCols = grid.reduce((max, row) => Math.max(max, row.length), 0);
  const blocks: GridBounds[] = [];
  let startCol = -1;
  let minRow = Infinity;
  let maxRow = -1;

  for (let c = 0; c < maxCols; c += 1) {
    let colHasData = false;
    for (let r = 0; r < grid.length; r += 1) {
      if (isFilled(grid[r][c])) {
        colHasData = true;
        if (r + 1 < minRow) minRow = r + 1;
        if (r + 1 > maxRow) maxRow = r + 1;
      }
    }
    if (colHasData && startCol < 0) startCol = c + 1;
    if (!colHasData && startCol >= 0) {
      blocks.push({ startRow: minRow, endRow: maxRow, startCol, endCol: c });
      startCol = -1;
      minRow = Infinity;
      maxRow = -1;
    }
  }
  if (startCol >= 0) {
    blocks.push({ startRow: minRow, endRow: maxRow, startCol, endCol: maxCols });
  }
  return blocks;
}

function colLettersToIndex(letters: string): number {
  let result = 0;
  for (const ch of letters.toUpperCase()) {
    result = result * 26 + (ch.charCodeAt(0) - 64);
  }
  return result;
}

// 063-064: A1:D10 biçimindeki hücre sınırını ayrıştırır; ters veya hatalı koordinatta açıklayıcı hata verir.
export function parseCellRangeBounds(rangeA1: string): GridBounds {
  const match = /^\s*([A-Za-z]+)(\d+)\s*:\s*([A-Za-z]+)(\d+)\s*$/.exec(rangeA1);
  if (!match) {
    throw new Error(`Geçersiz hücre aralığı "${rangeA1}". Örnek biçim: A1:D10.`);
  }
  const startCol = colLettersToIndex(match[1]);
  const startRow = Number(match[2]);
  const endCol = colLettersToIndex(match[3]);
  const endRow = Number(match[4]);
  if (startRow < 1 || endRow < 1 || startCol < 1 || endCol < 1) {
    throw new Error(`Hücre koordinatları 1 veya daha büyük olmalıdır: "${rangeA1}".`);
  }
  if (startRow > endRow || startCol > endCol) {
    throw new Error(`Ters hücre aralığı "${rangeA1}": başlangıç hücresi bitiş hücresinden önce olmalıdır.`);
  }
  return { startRow, endRow, startCol, endCol };
}

// 065: Seçilen blok dışında kalan dolu hücre sayısını hesaplar.
export function countCellsOutsideBlock(grid: readonly (readonly unknown[])[], bounds: GridBounds): number {
  let count = 0;
  for (let r = 0; r < grid.length; r += 1) {
    for (let c = 0; c < grid[r].length; c += 1) {
      if (!isFilled(grid[r][c])) continue;
      const row1 = r + 1;
      const col1 = c + 1;
      const inside = row1 >= bounds.startRow && row1 <= bounds.endRow && col1 >= bounds.startCol && col1 <= bounds.endCol;
      if (!inside) count += 1;
    }
  }
  return count;
}

// 066: Blok içindeki toplam / ara toplam etiketli satırları tespit eder.
export function detectSubtotalRows(grid: readonly (readonly unknown[])[], bounds: GridBounds): number[] {
  const keyword = /^(?:ara\s*toplam|genel\s*toplam|toplam|subtotal|grand\s*total|total)\b/i;
  const rows: number[] = [];
  for (let r = bounds.startRow; r <= Math.min(bounds.endRow, grid.length); r += 1) {
    const first = grid[r - 1]?.[bounds.startCol - 1];
    if (typeof first === "string" && keyword.test(first.trim())) {
      rows.push(r);
    }
  }
  return rows;
}

// 067: Seçili dipnot satırlarını blok çıktısından hariç tutar.
export function excludeFootnoteRows(
  grid: readonly (readonly unknown[])[],
  bounds: GridBounds,
  footnoteRowIndices: readonly number[],
) {
  const excluded = new Set(footnoteRowIndices);
  const keptRows: Array<{ physicalRow: number; values: unknown[] }> = [];
  for (let r = bounds.startRow; r <= Math.min(bounds.endRow, grid.length); r += 1) {
    if (excluded.has(r)) continue;
    keptRows.push({ physicalRow: r, values: grid[r - 1].slice(bounds.startCol - 1, bounds.endCol) });
  }
  return keptRows;
}

// 068: Kapsam daraltıldığında kaybedilen kayıt farkını hesaplar.
export function computeScopeRowDelta(fullCount: number, narrowedCount: number) {
  const delta = narrowedCount - fullCount;
  return { fullCount, narrowedCount, delta, excludedCount: Math.max(0, fullCount - narrowedCount) };
}

// 069: Seçili bloğu özgün A1 hücre adreslerini koruyarak dilimler.
export function sliceBlockWithOriginalAddresses(grid: readonly (readonly unknown[])[], bounds: GridBounds) {
  const rows: Array<{ physicalRow: number; cells: Array<{ address: string; value: unknown }> }> = [];
  for (let r = bounds.startRow; r <= Math.min(bounds.endRow, grid.length); r += 1) {
    const cells: Array<{ address: string; value: unknown }> = [];
    for (let c = bounds.startCol; c <= bounds.endCol; c += 1) {
      cells.push({ address: `${columnIndexToLetter(c - 1)}${r}`, value: grid[r - 1]?.[c - 1] ?? null });
    }
    rows.push({ physicalRow: r, cells });
  }
  return rows;
}

// 070: Aynı sayfadaki iki farklı bloğun satır ve sayısal toplamlarını birbirinden bağımsız doğrular.
export function compareTwoSheetBlocks(grid: readonly (readonly unknown[])[], blockA: GridBounds, blockB: GridBounds) {
  const summarize = (bounds: GridBounds) => {
    let numericCount = 0;
    let sum = 0;
    for (let r = bounds.startRow; r <= Math.min(bounds.endRow, grid.length); r += 1) {
      for (let c = bounds.startCol; c <= bounds.endCol; c += 1) {
        const value = grid[r - 1]?.[c - 1];
        if (typeof value === "number" && Number.isFinite(value)) {
          numericCount += 1;
          sum += value;
        }
      }
    }
    return { rowCount: bounds.endRow - bounds.startRow + 1, numericCount, sum };
  };
  return { blockA: summarize(blockA), blockB: summarize(blockB) };
}
