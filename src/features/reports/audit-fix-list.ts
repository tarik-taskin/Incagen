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
  resolvedCount: number;
  openCount: number;
  newCount: number;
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

// İki dosya sürümünün hata anahtarlarını (sayfa + satır + tür) karşılaştırarak çözülen, açık ve yeni hataları ayırır.
export function diffAuditFixLists(previous: readonly AuditFixIssue[], next: readonly AuditFixIssue[]): AuditFixDiff {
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
  return { resolvedCount, openCount, newCount };
}
