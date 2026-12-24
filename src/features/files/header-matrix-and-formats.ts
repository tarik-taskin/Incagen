// TASK-0043/041-060: Çok satırlı başlık matrisi düzleştirme ve Excel biçim bilgisi koruması.
export interface MergedSpan {
  startRow: number; // 0-based inclusive
  endRow: number;
  startCol: number;
  endCol: number;
}

// 042-050: Birleşik hücre adlarını yalnız kapsadıkları sütunlara yayarak başlık yollarını düzleştirir ve çakışmaları bildirir.
export function flattenHeaderMatrix(
  headerRows: readonly (readonly (string | null | undefined)[])[],
  merges: readonly MergedSpan[] = [],
): { paths: string[]; conflicts: string[] } {
  if (headerRows.length === 0) return { paths: [], conflicts: [] };
  const colCount = headerRows.reduce((max, row) => Math.max(max, row.length), 0);
  const grid = headerRows.map(row => Array.from({ length: colCount }, (_, c) => (row[c] ?? "").trim()));

  // Yalnız birleşik hücrenin kapsadığı adları yay; boş üst grubun önceki gruptan değer almasını engelle (047).
  for (const span of merges) {
    const label = grid[span.startRow]?.[span.startCol] ?? "";
    if (!label) continue;
    for (let r = span.startRow; r <= span.endRow && r < grid.length; r += 1) {
      for (let c = span.startCol; c <= span.endCol && c < colCount; c += 1) {
        if (r === span.startRow && c === span.startCol) continue;
        grid[r][c] = label;
      }
    }
  }

  const paths: string[] = [];
  const seen = new Set<string>();
  const conflicts: string[] = [];
  for (let c = 0; c < colCount; c += 1) {
    const parts: string[] = [];
    for (let r = 0; r < grid.length; r += 1) {
      const cell = grid[r][c];
      if (cell && parts[parts.length - 1] !== cell) parts.push(cell);
    }
    const path = parts.join(" / ");
    if (seen.has(path)) conflicts.push(path);
    seen.add(path);
    paths.push(path);
  }
  return { paths, conflicts };
}

// 051-060: Hücrenin ham değerini görsel Excel biçiminden ayırır (0.25 yüzde biçimini iki kez çarpmaz, >24s süreyi korur).
export function inspectExcelFormattedCell(rawValue: unknown, numFmt?: string | null) {
  const fmt = (numFmt ?? "").trim();
  if (typeof rawValue === "number") {
    if (fmt.includes("%")) {
      return { rawValue, displayValue: `${(rawValue * 100).toFixed(0)}%`, kind: "percent" as const, doubleMultiplied: false };
    }
    if (/^\[h+\]/i.test(fmt)) {
      const totalHours = rawValue * 24;
      const wholeHours = Math.floor(totalHours);
      const mins = Math.round((totalHours - wholeHours) * 60);
      return { rawValue, displayValue: `${wholeHours}:${String(mins).padStart(2, "0")}`, kind: "duration-over-24h" as const, doubleMultiplied: false };
    }
    if (/^0+$/.test(fmt)) {
      return { rawValue, displayValue: String(Math.round(rawValue)).padStart(fmt.length, "0"), kind: "leading-zero" as const, doubleMultiplied: false };
    }
    if (/0\.0+E\+0+/i.test(fmt)) {
      return { rawValue, displayValue: rawValue.toExponential(2), kind: "scientific" as const, doubleMultiplied: false };
    }
  }
  return { rawValue, displayValue: rawValue === null || rawValue === undefined ? "" : String(rawValue), kind: "general" as const, doubleMultiplied: false };
}
