// TASK-0041/111-120: Yerel kategori temizliği, eşleme çakışma denetimi, geri alma ve toplam değişmezliği.
export interface CategoryGroupVariant {
  canonicalKey: string;
  variants: string[];
  hasCaseDiff: boolean;
  hasTrailingSpaceDiff: boolean;
}

export interface CategoryMergeResult {
  mergedLabels: string[];
  sourceTotals: number;
  mergedTotals: number;
  totalInvariant: boolean;
  rejectedChains: string[];
  dictionary: Record<string, string>;
}

// 111-113: Büyük/küçük harf ve baştaki/sondaki boşluk farkıyla ayrılan adayları bulur; kendiliğinden birleştirmez.
export function findCategoryVariants(values: readonly unknown[], locale = "tr"): CategoryGroupVariant[] {
  const groups = new Map<string, Set<string>>();
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    if (raw.trim() === "") continue;
    const key = raw.trim().replace(/\s+/g, " ").toLocaleLowerCase(locale);
    const set = groups.get(key) ?? new Set<string>();
    set.add(raw);
    groups.set(key, set);
  }
  const results: CategoryGroupVariant[] = [];
  for (const [canonicalKey, set] of groups.entries()) {
    if (set.size < 2) continue;
    const variants = Array.from(set);
    const trimmedSet = new Set(variants.map(v => v.trim()));
    const hasTrailingSpaceDiff = variants.some(v => v !== v.trim());
    const hasCaseDiff = trimmedSet.size > 1;
    results.push({ canonicalKey, variants, hasCaseDiff, hasTrailingSpaceDiff });
  }
  return results;
}

// 114-120: Kullanıcının onayladığı açık eşlemeleri uygular; çakışan zincirleri reddeder ve genel toplamı doğrular.
export function applyCategoryAliases(
  rows: readonly { label: string | null | undefined; amount: number }[],
  aliasMap: Readonly<Record<string, string>>,
  emptyLabel = "(Etiket yok)",
): CategoryMergeResult {
  const rejectedChains: string[] = [];
  const cleanMap: Record<string, string> = {};

  for (const [from, to] of Object.entries(aliasMap)) {
    // 118: A -> B ve B -> C biçimindeki zincir/çakışan eşlemeyi reddet.
    if (from === to || Object.prototype.hasOwnProperty.call(aliasMap, to)) {
      rejectedChains.push(`${from} -> ${to}`);
      continue;
    }
    cleanMap[from] = to;
  }

  let sourceTotals = 0;
  let mergedTotals = 0;
  const mergedLabels: string[] = [];

  for (const row of rows) {
    const val = Number.isFinite(row.amount) ? row.amount : 0;
    sourceTotals += val;
    const rawLabel = row.label === null || row.label === undefined || row.label.trim() === ""
      ? emptyLabel
      : row.label;
    const target = Object.prototype.hasOwnProperty.call(cleanMap, rawLabel) ? cleanMap[rawLabel] : rawLabel;
    mergedLabels.push(target);
    mergedTotals += val;
  }

  sourceTotals = Number(sourceTotals.toFixed(6));
  mergedTotals = Number(mergedTotals.toFixed(6));
  return {
    mergedLabels,
    sourceTotals,
    mergedTotals,
    totalInvariant: Math.abs(sourceTotals - mergedTotals) < 1e-6,
    rejectedChains,
    dictionary: cleanMap,
  };
}
