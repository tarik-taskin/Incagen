import type { ParsedCell } from "../../../functions/src/contracts";
import type { LocalComparisonTable } from "../../../functions/src/analysis/local-summary";

export type ComparisonNumberFormat = "plain" | "tr" | "en";

export interface PeriodScopeSelection {
  sourceId: string;
  sheet: string | null;
  valueColumn: number;
  groupColumn: number | null;
  numberFormat: ComparisonNumberFormat;
  unit: string;
}

export interface PeriodMetricSummary {
  sourceId: string;
  fileName: string;
  sheet: string | null;
  measureName: string;
  groupName: string | null;
  unit: string;
  rowNumbering: "file-line" | "record";
  totalScaled: bigint;
  total: number;
  rowCount: number;
  physicalRows: number[];
  rows: { row: number; values: ParsedCell[] }[];
}

export interface GroupComparisonRow {
  group: string;
  presence: "common" | "addedInSecond" | "missingInSecond";
  firstValue: number | null;
  secondValue: number | null;
  delta: number | null;
  contribution: number;
  percentChange: number | null;
  firstPhysicalRows: number[];
  secondPhysicalRows: number[];
}

export interface PeriodComparisonResult {
  status: "comparable" | "zero-base" | "missing-period" | "currency-mismatch" | "measure-mismatch" | "duplicate-period" | "invalid-selection" | "invalid-data" | "empty-table" | "limit-exceeded";
  first: PeriodMetricSummary | null;
  second: PeriodMetricSummary | null;
  delta: number | null;
  percentChange: number | null;
  groups: GroupComparisonRow[];
  invalidRows?: { period: "first" | "second"; rows: number[] }[];
  emptyRowCounts?: { first: number; second: number };
  measureMismatchWarning: boolean;
  warnings: string[];
}

const SCALE_DIGITS = 6;
const SCALE_FACTOR = 1_000_000n;
const MAX_COMPARISON_ROWS = 5_000;
const MAX_COMPARISON_GROUPS = 12;

// Sonlu bir JS sayısını bilimsel gösterim olmadan düz ondalık dizgeye çevirir.
function formatFiniteNumberPlain(value: number): string {
  const raw = String(value);
  if (!/[eE]/.test(raw)) return raw;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(raw);
  if (!match) return raw;
  const sign = match[1];
  const digits = `${match[2]}${match[3] ?? ""}`;
  const shift = Number(match[4]) - (match[3]?.length ?? 0);
  if (shift >= 0) return `${sign}${digits}${"0".repeat(shift)}`;
  const point = digits.length + shift;
  if (point > 0) return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
  return `${sign}0.${"0".repeat(-point)}${digits}`;
}

// Normalleştirilmiş düz ondalık metni 10^6 ölçekli kesin BigInt değerine ROUND_HALF_EVEN (bankacı yuvarlaması) ile dönüştürür.
function parsePlainDecimal(text: string): bigint | null {
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(text)) return null;
  const sign = text.startsWith("-") ? -1n : 1n;
  const unsigned = text.replace(/^[+-]/, "");
  const [intPart, fracPart = ""] = unsigned.split(".");
  const paddedFrac = `${fracPart}0000000`;
  const baseFrac = BigInt(paddedFrac.slice(0, SCALE_DIGITS));
  const nextDigit = Number(paddedFrac[SCALE_DIGITS] ?? "0");
  const hasTrailingNonZero = /[1-9]/.test(paddedFrac.slice(SCALE_DIGITS + 1));
  const roundUp = nextDigit > 5 || (nextDigit === 5 && (hasTrailingNonZero || baseFrac % 2n === 1n)) ? 1n : 0n;
  return sign * (BigInt(intPart) * SCALE_FACTOR + baseFrac + roundUp);
}

// Tablo hücresini IEEE-754 kayması olmadan 10^6 ölçekli kesin BigInt ondalığa ayrıştırır; sayısal hücreler biçimden bağımsızdır.
export function parseScaledDecimal(cell: ParsedCell, format: ComparisonNumberFormat): bigint | null {
  if (cell === null || cell === undefined || typeof cell === "boolean") return null;
  if (typeof cell === "number") {
    if (!Number.isFinite(cell)) return null;
    return parsePlainDecimal(formatFiniteNumberPlain(cell));
  }
  let text = String(cell).trim();
  if (!text) return null;
  text = text.replace(/\u2212/g, "-").replace(/[\u00a0\s]/g, "");

  if (format === "tr") {
    if (!/^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/.test(text)) return null;
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (format === "en") {
    if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(text)) return null;
    text = text.replace(/,/g, "");
  } else {
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(text)) return null;
  }

  return parsePlainDecimal(text);
}

// Hücrenin gerçekten boş mu yoksa geçersiz içerikli mi olduğunu ayırır.
function isBlankCell(cell: ParsedCell): boolean {
  return cell === null || cell === undefined || (typeof cell === "string" && cell.trim() === "");
}

// Ölçekli BigInt değerini deterministik sayıya dönüştürür.
export function scaledToNumber(value: bigint): number {
  const sign = value < 0n ? -1 : 1;
  const abs = value < 0n ? -value : value;
  const intPart = abs / SCALE_FACTOR;
  const fracPart = abs % SCALE_FACTOR;
  return sign * Number(`${intPart}.${String(fracPart).padStart(SCALE_DIGITS, "0")}`);
}

// İki ölçekli değer arasındaki yüzde değişimini Python ROUND_HALF_EVEN ile 2 ondalık basamağa yuvarlar; sıfır ve negatif tabanda tanımsız yüzde (null) döner.
export function computePercentChangeScaled(first: bigint, second: bigint): number | null {
  if (first <= 0n) return null;
  const delta = second - first;
  const absFirst = first < 0n ? -first : first;
  const sign = delta < 0n ? -1n : 1n;
  const absDelta = delta < 0n ? -delta : delta;
  // 100 * 100 = 10_000 ölçeği ile yüzde × 100 (örn. %20.00 -> 2000) hesaplanır.
  const scaledNum = absDelta * 10_000n;
  const quotient = scaledNum / absFirst;
  const remainder = scaledNum % absFirst;
  const twoRem = remainder * 2n;
  const roundUp = twoRem > absFirst || (twoRem === absFirst && quotient % 2n === 1n) ? 1n : 0n;
  return Number(sign * (quotient + roundUp)) / 100;
}

// Seçili tek dönem tablosunun toplamını, grup değerlerini ve geçersiz/boş satır konumlarını deterministik hesaplar.
function computeSinglePeriod(
  table: LocalComparisonTable,
  selection: PeriodScopeSelection,
): {
  summary: PeriodMetricSummary;
  groupTotals: Map<string, { total: bigint; rows: number[] }>;
  emptyRows: number;
} | { error: "invalid-measure" | "invalid-group" | "invalid-data" | "empty-table" | "limit-exceeded"; invalidRows?: number[]; emptyRows?: number } {
  const measureName = table.columns[selection.valueColumn];
  if (!measureName) return { error: "invalid-measure" };
  const groupName = selection.groupColumn !== null ? table.columns[selection.groupColumn] ?? null : null;
  if (selection.groupColumn !== null && !groupName) return { error: "invalid-group" };
  if (table.rows.length > MAX_COMPARISON_ROWS) return { error: "limit-exceeded" };

  let totalScaled = 0n;
  let rowCount = 0;
  let emptyRows = 0;
  const invalidRows: number[] = [];
  const physicalRows: number[] = [];
  const matchedRows: { row: number; values: ParsedCell[] }[] = [];
  const groupTotals = new Map<string, { total: bigint; rows: number[] }>();

  for (const rowEntry of table.rows) {
    const rawMeasure = rowEntry.values[selection.valueColumn];
    const rowHasAnyData = rowEntry.values.some(cell => !isBlankCell(cell));
    if (isBlankCell(rawMeasure)) {
      if (rowHasAnyData) {
        // 073: Adı/diğer hücresi dolu ama ölçümü boş satır sessizce atlanmaz.
        invalidRows.push(rowEntry.row);
      } else {
        emptyRows += 1;
      }
      continue;
    }
    const val = parseScaledDecimal(rawMeasure, selection.numberFormat);
    if (val === null) {
      invalidRows.push(rowEntry.row);
      continue;
    }
    // 076: Hücre üst sınırı (1e12) dönüşümden sonra/toplamdan önce denetlenir.
    const maxAbs = 1_000_000_000_000n * SCALE_FACTOR;
    if (val > maxAbs || val < -maxAbs) {
      return { error: "limit-exceeded" };
    }
    // 075: Para birimlerinde ikiden fazla anlamlı ondalık basamak reddedilir.
    if (["TRY", "USD", "EUR"].includes(selection.unit) && (val % 10_000n) !== 0n) {
      invalidRows.push(rowEntry.row);
      continue;
    }
    totalScaled += val;
    rowCount += 1;
    physicalRows.push(rowEntry.row);
    matchedRows.push(rowEntry);
    if (selection.groupColumn !== null) {
      const rawGroup = rowEntry.values[selection.groupColumn];
      // 074: Boş grup hücresi gerçek "—" etiketinden ayrılır.
      const groupLabel = rawGroup === null || rawGroup === undefined || String(rawGroup).trim() === ""
        ? "(boş)"
        : String(rawGroup).trim();
      const prev = groupTotals.get(groupLabel) ?? { total: 0n, rows: [] };
      prev.total += val;
      prev.rows.push(rowEntry.row);
      groupTotals.set(groupLabel, prev);
      if (groupTotals.size > MAX_COMPARISON_GROUPS) return { error: "limit-exceeded" };
    }
  }

  if (invalidRows.length > 0) return { error: "invalid-data", invalidRows, emptyRows };
  if (rowCount === 0) return { error: "empty-table", emptyRows };

  return {
    summary: {
      sourceId: table.sourceId,
      fileName: table.fileName,
      sheet: table.sheet,
      measureName,
      groupName,
      unit: selection.unit,
      rowNumbering: table.rowNumbering,
      totalScaled,
      total: scaledToNumber(totalScaled),
      rowCount,
      physicalRows,
      rows: matchedRows,
    },
    groupTotals,
    emptyRows,
  };
}

// İki dönemli tablo kapsamını ondalık aritmetikle karşılaştırır; eksik dönem, sıfır baz ve para birimi çelişkisini ayırır.
export function comparePeriodTables(
  firstTable: LocalComparisonTable | null,
  firstSelection: PeriodScopeSelection,
  secondTable: LocalComparisonTable | null,
  secondSelection: PeriodScopeSelection,
): PeriodComparisonResult {
  const warnings: string[] = [];

  if (
    firstTable
    && secondTable
    && firstTable.sourceId === secondTable.sourceId
    && firstTable.sheet === secondTable.sheet
  ) {
    const computed = computeSinglePeriod(firstTable, firstSelection);
    return {
      status: "duplicate-period",
      first: "error" in computed ? null : computed.summary,
      second: null,
      delta: null,
      percentChange: null,
      groups: [],
      measureMismatchWarning: false,
      warnings: ["Aynı kaynak ve çalışma sayfası iki dönem olarak seçilemez; karşılaştırma için iki farklı kapsam seçin."],
    };
  }

  const firstComputed = firstTable ? computeSinglePeriod(firstTable, firstSelection) : null;
  const secondComputed = secondTable ? computeSinglePeriod(secondTable, secondSelection) : null;

  if ((firstComputed && "error" in firstComputed) || (secondComputed && "error" in secondComputed)) {
    const invalidRows: { period: "first" | "second"; rows: number[] }[] = [];
    if (firstComputed && "error" in firstComputed && firstComputed.invalidRows?.length) {
      invalidRows.push({ period: "first", rows: firstComputed.invalidRows });
    }
    if (secondComputed && "error" in secondComputed && secondComputed.invalidRows?.length) {
      invalidRows.push({ period: "second", rows: secondComputed.invalidRows });
    }
    const errKind = firstComputed && "error" in firstComputed
      ? firstComputed.error
      : secondComputed && "error" in secondComputed ? secondComputed.error : "invalid-selection";
    const status: PeriodComparisonResult["status"] = errKind === "invalid-data"
      ? "invalid-data"
      : errKind === "empty-table"
        ? "empty-table"
        : errKind === "limit-exceeded"
          ? "limit-exceeded"
          : "invalid-selection";
    const msg = status === "invalid-data"
      ? "Geçersiz ölçüm hücresi bulunan satırlar nedeniyle toplam hesaplanmadı."
      : status === "empty-table"
        ? "Seçili dönemde hesaplanabilecek geçerli satır bulunamadı."
        : status === "limit-exceeded"
          ? "Karşılaştırma satır (5.000) veya grup (12) sınırını aşıyor."
          : "Seçilen ölçüm veya gruplama sütunu tabloda bulunamadı.";
    return {
      status,
      first: firstComputed && !("error" in firstComputed) ? firstComputed.summary : null,
      second: secondComputed && !("error" in secondComputed) ? secondComputed.summary : null,
      delta: null,
      percentChange: null,
      groups: [],
      ...(invalidRows.length ? { invalidRows } : {}),
      emptyRowCounts: {
        first: firstComputed ? (firstComputed.emptyRows ?? 0) : 0,
        second: secondComputed ? (secondComputed.emptyRows ?? 0) : 0,
      },
      measureMismatchWarning: false,
      warnings: [msg],
    };
  }

  if (!firstComputed || !secondComputed) {
    return {
      status: "missing-period",
      first: firstComputed?.summary ?? null,
      second: secondComputed?.summary ?? null,
      delta: null,
      percentChange: null,
      groups: [],
      measureMismatchWarning: false,
      warnings: ["İki dönemden biri eksik veya okunamadı; mevcut dönem verisi korunuyor ve karşılaştırma bekletiliyor."],
    };
  }

  const measureMismatchWarning = firstComputed.summary.measureName !== secondComputed.summary.measureName;
  if (measureMismatchWarning) {
    warnings.push("İki dönemde farklı adlı ölçüm sütunları seçildi; karşılaştırmanın aynı kavramı ölçtüğünü doğrulayın.");
  }

  if (firstSelection.unit !== secondSelection.unit) {
    warnings.push("İki dönemin para birimi veya birimi farklı olduğu için fark hesaplanmadı.");
    return {
      status: "currency-mismatch",
      first: firstComputed.summary,
      second: secondComputed.summary,
      delta: null,
      percentChange: null,
      groups: [],
      measureMismatchWarning,
      warnings,
    };
  }

  // 071 & 072: Ölçüm veya grup sütunu adı uyuşmuyorsa (örn. 100 ciro -> 120 adet) fark/yüzde kilitlenir.
  const groupMismatch = (firstComputed.summary.groupName ?? null) !== (secondComputed.summary.groupName ?? null);
  if (measureMismatchWarning || groupMismatch) {
    if (groupMismatch) {
      warnings.push("İki dönemde farklı gruplama sütunları seçildi; karşılaştırma kilitlendi.");
    }
    return {
      status: "measure-mismatch",
      first: firstComputed.summary,
      second: secondComputed.summary,
      delta: null,
      percentChange: null,
      groups: [],
      measureMismatchWarning,
      warnings,
    };
  }

  const deltaScaled = secondComputed.summary.totalScaled - firstComputed.summary.totalScaled;
  const delta = scaledToNumber(deltaScaled);
  const percentChange = computePercentChangeScaled(firstComputed.summary.totalScaled, secondComputed.summary.totalScaled);
  const status = firstComputed.summary.totalScaled === 0n ? "zero-base" : "comparable";
  if (status === "zero-base") {
    warnings.push("İlk dönem toplamı sıfır olduğu için yüzde değişimi hesaplanamaz; mutlak fark gösterilir.");
  }

  const allGroups = new Set([...firstComputed.groupTotals.keys(), ...secondComputed.groupTotals.keys()]);
  const groups: GroupComparisonRow[] = [...allGroups].map(group => {
    const a = firstComputed.groupTotals.get(group);
    const b = secondComputed.groupTotals.get(group);
    const presence: GroupComparisonRow["presence"] = a && b ? "common" : b ? "addedInSecond" : "missingInSecond";
    const firstScaled = a?.total ?? null;
    const secondScaled = b?.total ?? null;
    const groupDelta = firstScaled !== null && secondScaled !== null ? scaledToNumber(secondScaled - firstScaled) : null;
    const contributionScaled = (secondScaled ?? 0n) - (firstScaled ?? 0n);
    const groupPct = firstScaled !== null && secondScaled !== null ? computePercentChangeScaled(firstScaled, secondScaled) : null;
    return {
      group,
      presence,
      firstValue: firstScaled !== null ? scaledToNumber(firstScaled) : null,
      secondValue: secondScaled !== null ? scaledToNumber(secondScaled) : null,
      delta: groupDelta,
      contribution: scaledToNumber(contributionScaled),
      percentChange: groupPct,
      firstPhysicalRows: a?.rows ?? [],
      secondPhysicalRows: b?.rows ?? [],
    };
  });

  return {
    status,
    first: firstComputed.summary,
    second: secondComputed.summary,
    delta,
    percentChange,
    groups,
    measureMismatchWarning,
    warnings,
  };
}
