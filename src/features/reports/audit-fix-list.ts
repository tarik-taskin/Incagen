export interface AuditFixIssue {
  code: string;
  row: number;
  sheet?: string | null;
}

export interface AuditFixGroup {
  code: string;
  count: number;
  sampleRows: number[];
}

export interface AuditFixDiff {
  mode: "keyed" | "count-only";
  resolvedCount: number;
  openCount: number;
  newCount: number;
  deltaTotal: number;
}

export interface ServerAuditSnapshot {
  unscannedRows: number;
  countsByCode?: Record<string, number>;
  issues: readonly AuditFixIssue[];
}

export interface FullTableAuditDiff {
  mode: "server-totals" | "incomplete-scan";
  previousTotal: number;
  nextTotal: number;
  deltaTotal: number | null;
  byCode: Record<string, number>;
}

const isBlankMeasureCode = (code: string) => code === "measure" || code === "empty" || code === "blank-measure";

// Sunucu sayaçlarını örnek satırlarla birleştirir; ilk 50 örneğe girmeyen sorun türleri de görünür kalır.
export function mergeServerAuditGroups(
  countsByCode: Record<string, number> | undefined,
  sampleIssues: readonly AuditFixIssue[],
  blankOnly = false,
): AuditFixGroup[] {
  const sampleMap = new Map<string, number[]>();
  for (const item of sampleIssues) {
    if (blankOnly && !isBlankMeasureCode(item.code)) continue;
    const rows = sampleMap.get(item.code) ?? [];
    rows.push(item.row);
    sampleMap.set(item.code, rows);
  }
  const merged = new Map<string, number>();
  if (countsByCode) {
    for (const [code, count] of Object.entries(countsByCode)) {
      if (count > 0 && (!blankOnly || isBlankMeasureCode(code))) {
        merged.set(code, count);
      }
    }
  }
  for (const [code, rows] of sampleMap.entries()) {
    if (!merged.has(code)) merged.set(code, rows.length);
  }
  return [...merged.entries()]
    .map(([code, count]) => ({
      code,
      count,
      sampleRows: [...new Set(sampleMap.get(code) ?? [])].sort((a, b) => a - b).slice(0, 5),
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

function totalAuditCount(snapshot: ServerAuditSnapshot): number {
  if (snapshot.countsByCode) {
    return Object.values(snapshot.countsByCode).reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0);
  }
  return snapshot.issues.length;
}

// 0040/101-120: Kırpılmış 50 satırlık örnek yerine sunucunun tam toplamlarını kıyaslar; eksik taramada kesin fark üretmez.
export function diffFullTableAudits(
  previous: ServerAuditSnapshot,
  next: ServerAuditSnapshot,
): FullTableAuditDiff {
  const previousTotal = totalAuditCount(previous);
  const nextTotal = totalAuditCount(next);
  if (previous.unscannedRows > 0 || next.unscannedRows > 0) {
    return { mode: "incomplete-scan", previousTotal, nextTotal, deltaTotal: null, byCode: {} };
  }
  const codes = new Set([
    ...Object.keys(previous.countsByCode ?? {}),
    ...Object.keys(next.countsByCode ?? {}),
  ]);
  const byCode: Record<string, number> = {};
  for (const code of codes) {
    const delta = (next.countsByCode?.[code] ?? 0) - (previous.countsByCode?.[code] ?? 0);
    if (delta !== 0) byCode[code] = delta;
  }
  return {
    mode: "server-totals",
    previousTotal,
    nextTotal,
    deltaTotal: nextTotal - previousTotal,
    byCode,
  };
}

// Tam tablo denetimindeki hataları türlerine göre gruplar; kişisel hücre metni tutmaz.
export function groupAuditFixIssues(issues: readonly AuditFixIssue[], blankOnly = false): AuditFixGroup[] {
  const filtered = blankOnly
    ? issues.filter(item => item.code === "measure" || item.code === "empty" || item.code === "blank-measure")
    : issues;
  const map = new Map<string, number[]>();
  for (const item of filtered) {
    const list = map.get(item.code) ?? [];
    list.push(item.row);
    map.set(item.code, list);
  }
  return [...map.entries()]
    .map(([code, rows]) => ({
      code,
      count: rows.length,
      sampleRows: [...new Set(rows)].sort((a, b) => a - b).slice(0, 5),
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

// Özgün sayfa ve fiziksel satır konumunu koruyan PII'siz hata listesi CSV metni üretir.
export function createAuditFixListCsv(issues: readonly AuditFixIssue[]): string {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, "\"\"")}"`;
  };
  const header = "sheet,row,code";
  const lines = issues.map(item => [esc(item.sheet ?? ""), item.row, esc(item.code)].join(","));
  return [header, ...lines].join("\n");
}

// 113-116: Kararlı satır kimliği yoksa (sıra değişebilir) yalnız toplam adet farkını döner; sahte çözülme göstermez.
export function diffAuditFixLists(
  previous: readonly AuditFixIssue[],
  next: readonly AuditFixIssue[],
  options: { hasStableRowIds?: boolean } = { hasStableRowIds: true },
): AuditFixDiff {
  if (options.hasStableRowIds === false) {
    return {
      mode: "count-only",
      resolvedCount: 0,
      openCount: next.length,
      newCount: 0,
      deltaTotal: next.length - previous.length,
    };
  }
  const key = (item: AuditFixIssue) => `${item.sheet ?? ""}::${item.row}::${item.code}`;
  const prevSet = new Set(previous.map(key));
  const nextSet = new Set(next.map(key));
  let openCount = 0;
  let newCount = 0;
  for (const k of nextSet) {
    if (prevSet.has(k)) openCount += 1;
    else newCount += 1;
  }
  let resolvedCount = 0;
  for (const k of prevSet) {
    if (!nextSet.has(k)) resolvedCount += 1;
  }
  return { mode: "keyed", resolvedCount, openCount, newCount, deltaTotal: nextSet.size - prevSet.size };
}
