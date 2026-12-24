// TASK-0041/121-130: Eksik değer etkisi, gerçek sıfır ayrımı, grup eksik oranı ve ortalama payda etkisi.
export interface MissingValueReport {
  totalRows: number;
  blankRowIndices: number[];
  whitespaceOnlyCells: Array<{ row: number; col: number }>;
  genuineZeroCount: number;
  missingByColumn: Array<{ column: string; colIndex: number; missingCount: number; missingRatio: number }>;
  consecutiveMissingRanges: Array<{ column: string; startRow: number; endRow: number }>;
  averageDenominatorImpact: { validCount: number; missingExcluded: number; genuineZerosIncluded: number };
}

// 121-130: Boş satırları, yalnız boşluklu hücreleri ve özel eksik kodlarını gerçek sıfırdan ayırır.
export function analyzeMissingValueImpact(
  columns: readonly string[],
  rows: readonly (readonly unknown[])[],
  options?: { missingTokens?: readonly string[]; measureColumn?: number },
): MissingValueReport {
  const tokenSet = new Set((options?.missingTokens ?? ["N/A", "NA", "-", "null", "yok"]).map(t => t.trim().toLowerCase()));
  const isMissing = (value: unknown): boolean => {
    if (value === null || value === undefined) return true;
    if (typeof value === "number") return false; // Gerçek 0 asla eksik sayılmaz (124).
    const text = String(value);
    const trimmed = text.trim();
    if (trimmed === "") return true;
    return tokenSet.has(trimmed.toLowerCase());
  };

  const blankRowIndices: number[] = [];
  const whitespaceOnlyCells: Array<{ row: number; col: number }> = [];
  let genuineZeroCount = 0;

  rows.forEach((row, rIdx) => {
    const allBlank = columns.every((_, cIdx) => {
      const val = row[cIdx];
      return val === null || val === undefined || String(val).trim() === "";
    });
    if (allBlank) blankRowIndices.push(rIdx);

    row.forEach((val, cIdx) => {
      if (typeof val === "number" && val === 0) genuineZeroCount += 1;
      else if (typeof val === "string" && val.length > 0 && val.trim() === "") {
        whitespaceOnlyCells.push({ row: rIdx, col: cIdx });
      } else if (typeof val === "string" && val.trim() === "0") {
        genuineZeroCount += 1;
      }
    });
  });

  const consecutiveMissingRanges: Array<{ column: string; startRow: number; endRow: number }> = [];
  const missingByColumn = columns.map((column, colIndex) => {
    let missingCount = 0;
    let runStart = -1;
    rows.forEach((row, rIdx) => {
      if (isMissing(row[colIndex])) {
        missingCount += 1;
        if (runStart < 0) runStart = rIdx;
      } else if (runStart >= 0) {
        if (rIdx - runStart >= 2) {
          consecutiveMissingRanges.push({ column, startRow: runStart, endRow: rIdx - 1 });
        }
        runStart = -1;
      }
    });
    if (runStart >= 0 && rows.length - runStart >= 2) {
      consecutiveMissingRanges.push({ column, startRow: runStart, endRow: rows.length - 1 });
    }
    return {
      column,
      colIndex,
      missingCount,
      missingRatio: rows.length > 0 ? Number((missingCount / rows.length).toFixed(4)) : 0,
    };
  }).sort((a, b) => b.missingRatio - a.missingRatio);

  const measureCol = typeof options?.measureColumn === "number" && options.measureColumn >= 0 ? options.measureColumn : 0;
  let validCount = 0;
  let missingExcluded = 0;
  let genuineZerosIncluded = 0;
  for (const row of rows) {
    const val = row[measureCol];
    if (isMissing(val)) {
      missingExcluded += 1;
    } else {
      validCount += 1;
      if (val === 0 || (typeof val === "string" && val.trim() === "0")) genuineZerosIncluded += 1;
    }
  }

  return {
    totalRows: rows.length,
    blankRowIndices,
    whitespaceOnlyCells,
    genuineZeroCount,
    missingByColumn,
    consecutiveMissingRanges,
    averageDenominatorImpact: { validCount, missingExcluded, genuineZerosIncluded },
  };
}
