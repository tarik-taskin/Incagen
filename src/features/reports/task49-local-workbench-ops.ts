// TASK-0049/0901-1200 (Paket 31-40): Yalnız yerel/emülatör kipinde kullanılan belge deneyleri,
// geri alınabilir düzenleme katmanı, açık ölçü eşlemesi, kaynak yenileme kilidi ve çıktı denetimi.

export interface LocalRowVersion {
  row: number;
  cells: (string | number | null)[];
}

// 0049/0901-1000: Açık ölçü sütunuyla kimlik sütununu karıştırmadan toplar ve boşları ayrı sayar.
export function aggregateExplicitColumn(
  rows: readonly LocalRowVersion[],
  measureColIdx: number,
  columns: readonly string[],
) {
  if (measureColIdx < 0 || measureColIdx >= columns.length) {
    return { ok: false, reason: "invalid-measure-column", sum: null, validCount: 0, missingCount: rows.length, zeroCount: 0 };
  }
  let sum = 0;
  let validCount = 0;
  let missingCount = 0;
  let zeroCount = 0;
  for (const r of rows) {
    const val = r.cells[measureColIdx];
    if (val === null || val === undefined || (typeof val === "string" && val.trim() === "")) {
      missingCount += 1;
      continue;
    }
    const num = typeof val === "number" ? val : Number(String(val).trim().replace(",", "."));
    if (!Number.isFinite(num)) {
      missingCount += 1;
      continue;
    }
    sum += num;
    validCount += 1;
    if (num === 0) zeroCount += 1;
  }
  return {
    ok: true,
    reason: null,
    sum: validCount > 0 ? Number(sum.toFixed(6)) : null,
    validCount,
    missingCount,
    zeroCount,
  };
}

// 0049/1001-1100: Aynı sourceId::sheet içeriği değiştiğinde düzenleme durumuna göre tazeleme veya kilitleme kararı verir.
export function reconcileRefreshedSource(input: {
  previousSignature: string;
  nextSignature: string;
  pendingEditCount: number;
}) {
  if (input.previousSignature === input.nextSignature) {
    return { changed: false, action: "keep-current" as const, exportAllowed: true };
  }
  if (input.pendingEditCount === 0) {
    return { changed: true, action: "auto-refresh" as const, exportAllowed: true };
  }
  return { changed: true, action: "require-review-or-reset" as const, exportAllowed: false };
}

// 0049/1101-1200: Yerel çıktı paketinde yasaklı ham ad ve bayat kaynak durumunu denetler.
export function auditLocalExperimentExport(input: {
  payload: string;
  forbiddenNames: readonly string[];
  sourceStale: boolean;
}) {
  if (input.sourceStale) return { ok: false, reason: "stale-source", leakedNames: [] as string[] };
  if (!input.payload.trim()) return { ok: false, reason: "empty-payload", leakedNames: [] as string[] };
  const leakedNames = input.forbiddenNames.filter(name => name.length > 0 && input.payload.includes(name));
  return { ok: leakedNames.length === 0, reason: leakedNames.length > 0 ? "leaked-filename" : null, leakedNames };
}
