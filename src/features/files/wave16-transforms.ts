// TASK-0042/331-360: Dikey tablo birleştirme, geniş→uzun (unpivot) ve çapraz özet (pivot).

// 0042/331-340: Ortak/tüm sütun birleştirme, yinelenen dosya dışlama ve kaynak başına kayıt kontrolü.
export function unionTablesVertically(
  tables: readonly { tableId: string; hash: string; columns: readonly string[]; rows: readonly Record<string, unknown>[] }[],
  mode: "common" | "all" = "all",
) {
  const seenHashes = new Set<string>();
  const duplicateTableIds: string[] = [];
  const active = tables.filter(t => {
    if (seenHashes.has(t.hash)) {
      duplicateTableIds.push(t.tableId);
      return false;
    }
    seenHashes.add(t.hash);
    return true;
  });

  if (active.length === 0) return { columns: [] as string[], rows: [] as Array<Record<string, unknown>>, duplicateTableIds, missingBySource: {} };

  const allCols = [...new Set(active.flatMap(t => t.columns))];
  const columns = mode === "common"
    ? allCols.filter(c => active.every(t => t.columns.includes(c)))
    : allCols;

  const missingBySource: Record<string, number> = {};
  const rows: Array<Record<string, unknown>> = [];
  for (const t of active) {
    missingBySource[t.tableId] = columns.filter(c => !t.columns.includes(c)).length;
    for (const r of t.rows) {
      const projected: Record<string, unknown> = { __sourceTableId: t.tableId };
      for (const c of columns) projected[c] = c in r ? r[c] : null;
      rows.push(projected);
    }
  }
  return { columns, rows, duplicateTableIds, missingBySource };
}

// 0042/341-350: Geniş tablodan uzun tabloya dönüşüm (satır tahmini, üst sınır koruması ve özgün hücre bağı).
export function unpivotWideTable(
  rows: readonly Record<string, unknown>[],
  idColumns: readonly string[],
  valueColumns: readonly string[],
  options?: { keepNulls?: boolean; maxRows?: number },
) {
  const estimatedRows = rows.length * valueColumns.length;
  const maxRows = options?.maxRows ?? 10_000;
  if (estimatedRows > maxRows) {
    return { stoppedForLimit: true, estimatedRows, rows: [] as Array<Record<string, unknown>> };
  }
  const keepNulls = options?.keepNulls ?? false;
  const out: Array<Record<string, unknown>> = [];
  rows.forEach((r, rIdx) => {
    for (const col of valueColumns) {
      const val = r[col];
      if (!keepNulls && (val === null || val === undefined || val === "")) continue;
      const entry: Record<string, unknown> = { __originRow: rIdx + 2, __originColumn: col, key: col, value: val ?? null };
      for (const idCol of idColumns) entry[idCol] = r[idCol];
      out.push(entry);
    }
  });
  return { stoppedForLimit: false, estimatedRows, rows: out };
}

// 0042/351-360: Çapraz özet (boş kesişimi sıfırdan ayırır, satır/sütun toplamı ve genel toplam mutabakatı).
export function buildPivotSummary(
  rows: readonly Record<string, unknown>[],
  rowKey: string,
  colKey: string,
  metricKey: string,
) {
  const rowLabels = [...new Set(rows.map(r => String(r[rowKey] ?? "")))].sort();
  const colLabels = [...new Set(rows.map(r => String(r[colKey] ?? "")))].sort();
  const cells: Record<string, Record<string, number | null>> = {};
  const rowTotals: Record<string, number> = {};
  const colTotals: Record<string, number> = {};
  let grandTotal = 0;

  for (const rl of rowLabels) {
    cells[rl] = {};
    rowTotals[rl] = 0;
    for (const cl of colLabels) {
      cells[rl][cl] = null; // Boş kesişim sıfırdan ayrı
      if (!(cl in colTotals)) colTotals[cl] = 0;
    }
  }

  for (const r of rows) {
    const rl = String(r[rowKey] ?? "");
    const cl = String(r[colKey] ?? "");
    const v = Number(r[metricKey]);
    if (!Number.isFinite(v)) continue;
    cells[rl][cl] = Number(((cells[rl][cl] ?? 0) + v).toFixed(4));
    rowTotals[rl] = Number((rowTotals[rl] + v).toFixed(4));
    colTotals[cl] = Number((colTotals[cl] + v).toFixed(4));
    grandTotal = Number((grandTotal + v).toFixed(4));
  }

  const rowSum = Number(Object.values(rowTotals).reduce((a, b) => a + b, 0).toFixed(4));
  const colSum = Number(Object.values(colTotals).reduce((a, b) => a + b, 0).toFixed(4));
  return { rowLabels, colLabels, cells, rowTotals, colTotals, grandTotal, reconciles: rowSum === grandTotal && colSum === grandTotal };
}
