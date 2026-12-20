import type { AnalysisTable, TableSelection } from "../../../functions/src/analysis/tabular-contract";

export interface PreviousScopeHint {
  sheet: string | null;
  measureName: string | null;
  groupName: string | null;
  aggregation: TableSelection["aggregation"];
  numberFormat: TableSelection["numberFormat"];
  unit: TableSelection["unit"];
}

export type ColumnMatchStatus = "matched" | "shifted" | "ambiguous" | "missing" | "not-used";

export interface ColumnMatchResult {
  status: ColumnMatchStatus;
  columnIndex: number | null;
  candidateIndices: number[];
}

export interface ScopeReuseDiff {
  sheetMatched: boolean;
  sheetClearedForCsv: boolean;
  measure: ColumnMatchResult;
  group: ColumnMatchResult;
  requiresConfirmation: boolean;
  suggestedSelection: TableSelection;
}

// Başlık eşleştirmesi için NFKC + Türkçe küçük harf + tek boşluk normalizasyonu uygular.
function normalizeHeader(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
}

// Önceki sütun adını yeni tabloda tam ve normalize eşleşmeyle arar; asla eski sıra numarasına sessizce düşmez.
function matchColumn(
  columns: readonly string[],
  targetName: string | null,
  previousIndex: number | null,
): ColumnMatchResult {
  if (!targetName) return { status: "not-used", columnIndex: null, candidateIndices: [] };
  const exactIndices = columns
    .map((col, idx) => (col === targetName ? idx : -1))
    .filter(idx => idx >= 0);
  if (exactIndices.length === 1) {
    const idx = exactIndices[0];
    return { status: previousIndex !== null && idx !== previousIndex ? "shifted" : "matched", columnIndex: idx, candidateIndices: exactIndices };
  }
  if (exactIndices.length > 1) {
    return { status: "ambiguous", columnIndex: null, candidateIndices: exactIndices };
  }
  const normalizedTarget = normalizeHeader(targetName);
  const fuzzyIndices = normalizedTarget
    ? columns.map((col, idx) => (normalizeHeader(col) === normalizedTarget ? idx : -1)).filter(idx => idx >= 0)
    : [];
  if (fuzzyIndices.length > 0) {
    return { status: "ambiguous", columnIndex: null, candidateIndices: fuzzyIndices };
  }
  return { status: "missing", columnIndex: null, candidateIndices: [] };
}

// Eski analiz ayarlarını yeni tablonun sayfa ve sütun yapısıyla karşılaştırır; kullanıcı onayı olmadan analiz başlatmaz.
export function diffScopeForReuse(
  previous: PreviousScopeHint,
  nextTable: AnalysisTable,
  previousIndices: { measureIndex?: number | null; groupIndex?: number | null } = {},
): ScopeReuseDiff {
  const isCsv = nextTable.sheet === null;
  const sheetClearedForCsv = isCsv && previous.sheet !== null;
  const sheetMatched = previous.sheet === null ? nextTable.sheet === null : nextTable.sheet === previous.sheet;

  const measure = previous.aggregation === "count"
    ? { status: "not-used" as const, columnIndex: null, candidateIndices: [] }
    : matchColumn(nextTable.columns, previous.measureName, previousIndices.measureIndex ?? null);
  const group = matchColumn(nextTable.columns, previous.groupName, previousIndices.groupIndex ?? null);
  const groupIndex = group.columnIndex !== null && group.columnIndex === measure.columnIndex ? null : group.columnIndex;

  const requiresConfirmation = !sheetMatched
    || sheetClearedForCsv
    || measure.status !== "matched"
    || (group.status !== "not-used" && group.status !== "matched");

  return {
    sheetMatched,
    sheetClearedForCsv,
    measure,
    group,
    requiresConfirmation,
    suggestedSelection: {
      sheet: nextTable.sheet,
      valueColumn: previous.aggregation === "count" ? null : measure.columnIndex,
      groupColumn: groupIndex,
      aggregation: previous.aggregation,
      numberFormat: previous.aggregation === "count" ? "plain" : previous.numberFormat,
      unit: previous.aggregation === "count" ? "count" : previous.unit,
    },
  };
}
