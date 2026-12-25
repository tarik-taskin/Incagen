// TASK-0044 (D1-D2, 0044/001-060): Gerçek fiziksel satır ve katı sayısal/tarih ayrıştırma yardımcıları.
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";

export interface PhysicalNumericPoint {
  row: number;
  value: number;
  raw: unknown;
}

export interface PhysicalNumericSeries {
  colIndex: number;
  columnName: string;
  sampleCount: number;
  totalTableRows: number;
  isPartialSample: boolean;
  validPoints: PhysicalNumericPoint[];
  validCount: number;
  emptyCount: number;
  invalidCount: number;
  booleanCount: number;
  firstPhysicalRow: number | null;
  lastPhysicalRow: number | null;
}

// Boş dizgi, yalnız boşluk, null, undefined, boolean ve sonlu olmayan değerleri reddeder; "0" ve negatif sayıları korur.
export function parseStrictNumericCell(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

// Önizleme satırlarında gerçek fiziksel row numarasını (row.row) koruyarak katı sayısal seri çıkarır.
export function extractPhysicalNumericSeries(table: AnalysisTable, colIndex: number): PhysicalNumericSeries {
  const sampleRows = table.sampleRows ?? [];
  const validPoints: PhysicalNumericPoint[] = [];
  let emptyCount = 0;
  let invalidCount = 0;
  let booleanCount = 0;

  for (const sample of sampleRows) {
    const raw = sample.values[colIndex];
    if (typeof raw === "boolean") {
      booleanCount += 1;
      continue;
    }
    if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
      emptyCount += 1;
      continue;
    }
    const parsed = parseStrictNumericCell(raw);
    if (parsed === null) {
      invalidCount += 1;
      continue;
    }
    validPoints.push({ row: sample.row, value: parsed, raw });
  }

  return {
    colIndex,
    columnName: table.columns[colIndex] ?? "",
    sampleCount: sampleRows.length,
    totalTableRows: table.rows,
    isPartialSample: sampleRows.length < table.rows,
    validPoints,
    validCount: validPoints.length,
    emptyCount,
    invalidCount,
    booleanCount,
    firstPhysicalRow: validPoints[0]?.row ?? null,
    lastPhysicalRow: validPoints.at(-1)?.row ?? null,
  };
}

// Takvim bileşenlerini UTC üzerinden doğrulayarak 2025-02-29 veya 2025-04-31 gibi geçersiz tarihleri reddeder.
export function isValidIsoCalendarDate(raw: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

// Gerçek tarih (geçerli takvim YYYY-MM-DD) içeren ilk sütunun indeksini döndürür; yoksa -1 verir (sahte tarih uydurmaz).
export function findRealDateColumn(table: AnalysisTable): number {
  const sampleRows = table.sampleRows ?? [];
  if (sampleRows.length === 0) return -1;
  return table.columns.findIndex((_, idx) => {
    const nonEmpty = sampleRows
      .map(s => s.values[idx])
      .filter(v => v !== null && v !== undefined && String(v).trim() !== "");
    return nonEmpty.length > 0 && nonEmpty.every(v => isValidIsoCalendarDate(String(v).trim()));
  });
}

// Tabloda kimlik (başta sıfır "001", 16+ haneli ID, telefon) olmayan ve en az bir katı sayısal değer taşıyan ilk sütunun indeksini döndürür.
export function findRealNumericColumn(table: AnalysisTable, excludeIndex = -1): number {
  const sampleRows = table.sampleRows ?? [];
  if (sampleRows.length === 0) return -1;
  return table.columns.findIndex((_, idx) => {
    if (idx === excludeIndex) return false;
    const rawValues = sampleRows.map(s => s.values[idx]);
    const stringNonEmpty = rawValues
      .filter(v => typeof v === "string" && v.trim() !== "")
      .map(v => String(v).trim());
    // 0044/351-360: Başında sıfır taşıyan kodlar ("001"), 16+ haneli kimlikler ve telefon benzeri alanlar ölçü sayılmaz.
    const looksLikeIdentifier = stringNonEmpty.some(
      s => /^0\d+/.test(s) || /^\d{16,}$/.test(s) || /^\+?\d[\d\s()-]{8,}$/.test(s),
    );
    if (looksLikeIdentifier) return false;
    return rawValues.some(v => parseStrictNumericCell(v) !== null);
  });
}
