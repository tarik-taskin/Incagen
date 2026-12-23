// TASK-0041/041-050: Ayraç puanlama, tırnak/kaçış incelemesi ve önizleme-ayrıştırıcı eşlik kontrolleri.

export type DelimiterCandidate = "," | ";" | "\t" | "|";

export interface DelimiterScore {
  delimiter: DelimiterCandidate;
  score: number;
  consistentRows: number;
  modeColumns: number;
}

export interface ParsedPreviewResult {
  rows: string[][];
  unclosedQuote: { line: number; column: number } | null;
}

const CANDIDATES: readonly DelimiterCandidate[] = [",", ";", "\t", "|"];

// 044-046: Tırnak içindeki ayracı ve "" kaçışını koruyarak önizleme satırlarını çözer; kapanmayan tırnağı konumlar.
export function parseDelimitedPreviewRows(text: string, delimiter: string): ParsedPreviewResult {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteStart: { line: number; column: number } | null = null;
  let line = 1;
  let column = 1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === "\"") {
        if (text[i + 1] === "\"") {
          field += "\"";
          i += 1;
          column += 2;
        } else {
          inQuotes = false;
          quoteStart = null;
          column += 1;
        }
      } else {
        field += ch;
        if (ch === "\n") {
          line += 1;
          column = 1;
        } else {
          column += 1;
        }
      }
      continue;
    }

    if (ch === "\"" && field.length === 0) {
      inQuotes = true;
      quoteStart = { line, column };
      column += 1;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
      column += 1;
    } else if (ch === "\r" && text[i + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
      line += 1;
      column = 1;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      line += 1;
      column = 1;
    } else {
      field += ch;
      column += 1;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return {
    rows,
    unclosedQuote: inQuotes ? quoteStart : null,
  };
}

// 041: Örnek metindeki virgül, noktalı virgül, sekme ve dikey çizgi adaylarını tutarlılığa göre puanlar.
export function scoreDelimiterCandidates(sampleText: string): DelimiterScore[] {
  const nonEmptyLines = sampleText.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim().length > 0).slice(0, 20);
  return CANDIDATES.map(delimiter => {
    const counts = nonEmptyLines.map(line => parseDelimitedPreviewRows(line, delimiter).rows[0]?.length ?? 0);
    const freq = new Map<number, number>();
    for (const c of counts) {
      if (c >= 2) freq.set(c, (freq.get(c) ?? 0) + 1);
    }
    let modeColumns = 0;
    let consistentRows = 0;
    for (const [cols, count] of freq.entries()) {
      if (count > consistentRows || (count === consistentRows && cols > modeColumns)) {
        modeColumns = cols;
        consistentRows = count;
      }
    }
    const score = modeColumns >= 2 ? consistentRows * (modeColumns - 1) : 0;
    return { delimiter, score, consistentRows, modeColumns };
  }).sort((a, b) => b.score - a.score);
}

// 042: Sekme ayracını önizlemede görünür ⇥ simgesiyle gösterir.
export function visualizeTabDelimiter(text: string): string {
  return text.replace(/\t/g, "⇥");
}

// 043: En yüksek puan sıfırsa veya ilk iki aday eşit puan aldıysa elle ayraç seçimi ister.
export function requiresManualDelimiterChoice(scores: readonly DelimiterScore[]): boolean {
  if (scores.length === 0) return true;
  const sorted = [...scores].sort((a, b) => b.score - a.score);
  if (sorted[0].score <= 0) return true;
  return sorted.length >= 2 && sorted[0].score === sorted[1].score;
}

// 045: Metin içindeki çift tırnak kaçışlarını ("") sayar ve örneklerini döndürür.
export function inspectEscapedQuotes(text: string): { count: number; samples: string[] } {
  const matches = text.match(/""/g) ?? [];
  const lines = text.split(/\r?\n/).filter(line => line.includes("\"\""));
  return { count: matches.length, samples: lines.slice(0, 3) };
}

// 047: Beklenenden fazla sütun içeren ilk N satırı (varsayılan 3) listeler.
export function findExtraColumnRows(rows: readonly (readonly string[])[], expectedColumns: number, limit = 3) {
  const found: Array<{ rowIndex: number; actualColumns: number; expectedColumns: number }> = [];
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].length > expectedColumns) {
      found.push({ rowIndex: i, actualColumns: rows[i].length, expectedColumns });
      if (found.length >= limit) break;
    }
  }
  return found;
}

// 048: Eksik son hücre (kısa satır) ile açıkça boş bırakılmış hücreyi ayırt eder.
export function classifyTrailingShortVsEmptyCells(row: readonly string[], expectedColumns: number) {
  const missingTrailingCount = Math.max(0, expectedColumns - row.length);
  const emptyCellIndices: number[] = [];
  for (let i = 0; i < Math.min(row.length, expectedColumns); i += 1) {
    if (row[i].trim() === "") emptyCellIndices.push(i);
  }
  return {
    isShortRow: missingTrailingCount > 0,
    missingTrailingCount,
    emptyCellIndices,
  };
}

// 049: Seçilen ayraçla sütun sayısı dağılımını yeniden hesaplar.
export function recomputeColumnDistribution(text: string, delimiter: string): Record<number, number> {
  const { rows } = parseDelimitedPreviewRows(text, delimiter);
  const dist: Record<number, number> = {};
  for (const row of rows) {
    dist[row.length] = (dist[row.length] ?? 0) + 1;
  }
  return dist;
}

// 050: Önizleme ile gerçek ayrıştırıcı sütun sayısı ayrışırsa çalıştırmayı durdurur.
export function assertPreviewParserParity(previewCols: number, parserCols: number): void {
  if (previewCols !== parserCols) {
    throw new Error(`Önizleme sütun sayısı (${previewCols}) ile ayrıştırıcı (${parserCols}) uyuşmuyor.`);
  }
}
