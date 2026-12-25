// TASK-0044/001-100: Sonuç kaynak kipi, alan rolü gereksinimleri, kapsam sayacı, satır zinciri,
// sıfır/eksik sözleşmesi, birim dönüşümü, yuvarlanmamış eşik, tarih kökeni ve özet kartı.
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { extractPhysicalNumericSeries, findRealDateColumn, parseStrictNumericCell } from "./strict-table-values";

export type ResultScopeMode = "sample" | "selected" | "full";

// 0044/001-010: Sonucun örnek/seçili/tam kaynak kipini ayırır; tam veri yokken kesin toplam etiketi vermez.
export function describeResultScope(input: {
  mode: ResultScopeMode;
  visibleRowCount: number;
  totalTableRows: number;
}) {
  const isComplete = input.mode === "full" && input.visibleRowCount >= input.totalTableRows;
  return {
    mode: input.mode,
    visibleRowCount: input.visibleRowCount,
    totalTableRows: input.totalTableRows,
    allowExactTotalLabel: isComplete,
    watermark: isComplete ? "Tam kaynak" : `Önizleme (${input.visibleRowCount}/${input.totalTableRows})`,
  };
}

export type FieldRole = "metric" | "group" | "date" | "quantity" | "currency";

// 0044/011-020: Araç başına gerekli alan rollerini doğrular; tek sütuna iki rol ve adet-para birimi çelişkisini reddeder.
export function validateToolFieldRoles(
  required: readonly FieldRole[],
  assigned: Partial<Record<FieldRole, number>>,
  columnKinds: readonly ("numeric" | "text" | "date" | "currency" | "quantity")[],
) {
  const missingRoles = required.filter(role => assigned[role] === undefined || assigned[role]! < 0);
  const usedCols = new Map<number, FieldRole[]>();
  for (const [role, idx] of Object.entries(assigned) as Array<[FieldRole, number | undefined]>) {
    if (idx === undefined || idx < 0) continue;
    usedCols.set(idx, [...(usedCols.get(idx) ?? []), role]);
  }
  const duplicateColumns = [...usedCols.entries()].filter(([, roles]) => roles.length > 1).map(([col, roles]) => ({ col, roles }));
  const quantityCurrencyConflict =
    assigned.quantity !== undefined &&
    assigned.currency !== undefined &&
    assigned.quantity === assigned.currency;
  const unsupportedRoleReasons: string[] = [];
  if (assigned.date !== undefined && columnKinds[assigned.date] !== "date") {
    unsupportedRoleReasons.push("date-column-invalid");
  }
  if (assigned.metric !== undefined && columnKinds[assigned.metric] === "text") {
    unsupportedRoleReasons.push("metric-column-text");
  }
  return {
    ready: missingRoles.length === 0 && duplicateColumns.length === 0 && !quantityCurrencyConflict && unsupportedRoleReasons.length === 0,
    missingRoles,
    duplicateColumns,
    quantityCurrencyConflict,
    unsupportedRoleReasons,
  };
}

// 0044/031-040: Ham satır toplamını sınıflarla (başlık, boş, dönüşüm reddi, tekrar, filtre dışı, tutulan) uzlaştırır.
export function reconcileProcessingScope(input: {
  rawRows: number;
  headerRows: number;
  blankRows: number;
  invalidRows: number;
  duplicateRows: number;
  filteredOutRows: number;
  keptRows: number;
}) {
  const accounted =
    input.headerRows +
    input.blankRows +
    input.invalidRows +
    input.duplicateRows +
    input.filteredOutRows +
    input.keptRows;
  const unexplainedDiff = input.rawRows - accounted;
  return {
    rawRows: input.rawRows,
    accountedRows: accounted,
    unexplainedDiff,
    blankRatio: input.rawRows > 0 ? Number((input.blankRows / input.rawRows).toFixed(4)) : 0,
    reconciles: unexplainedDiff === 0,
    stoppedForMismatch: unexplainedDiff !== 0,
  };
}

// 0044/041-050: Satırlara değişmez fiziksel kimlik bağlar; eşleşme yoksa adres uydurmaz.
export function buildRowProvenanceIndex(table: AnalysisTable) {
  const entries = (table.sampleRows ?? []).map(sample => ({
    immutableId: `${table.sourceId}::R${sample.row}`,
    sourceId: table.sourceId,
    physicalRow: sample.row,
    values: sample.values,
  }));
  return {
    entries,
    lookupByRow: (row: number) => entries.find(e => e.physicalRow === row) ?? null,
    lookupById: (id: string) => entries.find(e => e.immutableId === id) ?? null,
  };
}

// 0044/051-060: Katı sıfır / null / boolean / boş dizgi sözleşmesi.
export function summarizeStrictValues(values: readonly unknown[]) {
  let validCount = 0;
  let zeroCount = 0;
  let emptyCount = 0;
  let booleanCount = 0;
  let invalidCount = 0;
  let sum = 0;
  const validNums: number[] = [];

  for (const raw of values) {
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
    validCount += 1;
    if (parsed === 0) zeroCount += 1;
    sum += parsed;
    validNums.push(parsed);
  }

  validNums.sort((a, b) => a - b);
  const median =
    validNums.length === 0
      ? null
      : validNums.length % 2 === 1
        ? validNums[(validNums.length - 1) / 2]
        : Number(((validNums[validNums.length / 2 - 1] + validNums[validNums.length / 2]) / 2).toFixed(4));

  return {
    validCount,
    zeroCount,
    emptyCount,
    booleanCount,
    invalidCount,
    total: validCount > 0 ? Number(sum.toFixed(4)) : null, // Tümü boş grupta bilinmiyor (null)
    median,
  };
}

// 0044/061-070: Katsayı yönü ve çift dönüşüm korumalı kaynak birimi dönüşümü (gram <-> kg dahil).
export function convertUnitValues(
  values: readonly (number | null)[],
  factor: number,
  options?: { alreadyConverted?: boolean; unitLabel?: string },
) {
  if (options?.alreadyConverted) {
    return { stopped: true, reason: "double-conversion", converted: [] as Array<number | null> };
  }
  if (!Number.isFinite(factor) || factor === 0) {
    return { stopped: true, reason: "zero-or-invalid-factor", converted: [] as Array<number | null> };
  }
  return {
    stopped: false,
    reason: null,
    unitLabel: options?.unitLabel ?? "",
    converted: values.map(v => (v === null || !Number.isFinite(v) ? null : Number((v * factor).toFixed(6)))),
  };
}

// 0044/081-090: Veri tarihini yükleme zamanından ayırır; yıl eksikse veya tarih yoksa dönem hesabı kapatılır.
export function inspectDateProvenance(table: AnalysisTable, uploadTimestampIso: string) {
  const dateCol = findRealDateColumn(table);
  if (dateCol < 0) {
    return { hasRealDateColumn: false, dateCol: -1, minDate: null, maxDate: null, uploadTimestampIso, allowYtd: false };
  }
  const dates = (table.sampleRows ?? [])
    .map(s => String(s.values[dateCol] ?? "").trim())
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  return {
    hasRealDateColumn: dates.length > 0,
    dateCol,
    minDate: dates[0] ?? null,
    maxDate: dates.at(-1) ?? null,
    uploadTimestampIso,
    allowYtd: dates.length > 0,
  };
}

// 0044/091-100: Dosya yolu ve ham satır taşımayan kopyalanabilir özet kartı metni üretir.
export function formatCleanSummaryCard(input: {
  operationLabel: string;
  sourceDisplayName: string;
  versionTag: string;
  stepCount: number;
  computedAtIso: string;
  needsRecompute?: boolean;
}) {
  const safeName = input.sourceDisplayName.split(/[\\/]/).pop() ?? input.sourceDisplayName;
  const lines = [
    `${input.operationLabel} · ${safeName} (${input.versionTag})`,
    `Adım: ${input.stepCount} · ${input.computedAtIso}`,
  ];
  if (input.needsRecompute) lines.push("Yeniden hesaplanması gerekiyor");
  return lines.join("\n");
}

export { extractPhysicalNumericSeries };
