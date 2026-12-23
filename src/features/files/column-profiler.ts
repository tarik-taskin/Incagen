// TASK-0041/071-080: Yerel sütun profili, veri tipi oranı ve örnekleme kapsamı yardımcıları.

export type DetectedCellType = "empty" | "number" | "boolean" | "date" | "text";

// 071: Sütundaki dolu ve boş hücre sayı ve oranlarını hesaplar.
export function computeFillRatio(values: readonly unknown[]) {
  const total = values.length;
  let empty = 0;
  for (const v of values) {
    if (v === null || v === undefined || String(v).trim() === "") empty += 1;
  }
  const filled = total - empty;
  return {
    total,
    filled,
    empty,
    fillRatio: total > 0 ? filled / total : 0,
    emptyRatio: total > 0 ? empty / total : 0,
  };
}

// 072: Boş olmayan tekil değer sayısını hesaplar.
export function countDistinctValues(values: readonly unknown[]): number {
  const set = new Set<string>();
  for (const v of values) {
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s !== "") set.add(s);
  }
  return set.size;
}

// 073-074: En sık N değeri (varsayılan 5) döndürür; kalan nadir değerleri tek grupta toplar.
export function topFrequentValuesWithRareBucket(values: readonly unknown[], topN = 5) {
  const freq = new Map<string, number>();
  for (const v of values) {
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s === "") continue;
    freq.set(s, (freq.get(s) ?? 0) + 1);
  }
  const sorted = Array.from(freq.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = sorted.slice(0, Math.max(0, topN)).map(([value, count]) => ({ value, count }));
  const rareEntries = sorted.slice(Math.max(0, topN));
  const rareCount = rareEntries.reduce((sum, [, count]) => sum + count, 0);
  return { top, rareGroup: { distinctCount: rareEntries.length, totalCount: rareCount } };
}

function classifyValue(value: unknown): DetectedCellType {
  if (value === null || value === undefined || String(value).trim() === "") return "empty";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number" && Number.isFinite(value)) return "number";
  const text = String(value).trim();
  if (/^(true|false)$/i.test(text)) return "boolean";
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(text)) return "date";
  if (/^-?\d+(?:[.,]\d+)?$/.test(text)) return "number";
  return "text";
}

// 075: Sütundaki karışık veri tiplerini sayı ve oran olarak çıkarır.
export function computeMixedTypeRatios(values: readonly unknown[]) {
  const counts: Record<DetectedCellType, number> = { empty: 0, number: 0, boolean: 0, date: 0, text: 0 };
  for (const v of values) counts[classifyValue(v)] += 1;
  const nonEmpty = values.length - counts.empty;
  const ratios: Record<Exclude<DetectedCellType, "empty">, number> = {
    number: nonEmpty > 0 ? counts.number / nonEmpty : 0,
    boolean: nonEmpty > 0 ? counts.boolean / nonEmpty : 0,
    date: nonEmpty > 0 ? counts.date / nonEmpty : 0,
    text: nonEmpty > 0 ? counts.text / nonEmpty : 0,
  };
  const activeTypes = (Object.entries(ratios) as Array<[Exclude<DetectedCellType, "empty">, number]>).filter(([, r]) => r > 0).length;
  return { counts, ratios, isMixed: activeTypes > 1 };
}

// 076: İlk dolu hücre tipinden farklılaşan ilk hücrenin A1 adresini bulur.
export function findFirstTypeChangeCell(values: readonly unknown[], columnLetter: string, startRow = 2) {
  let baseline: Exclude<DetectedCellType, "empty"> | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const kind = classifyValue(values[i]);
    if (kind === "empty") continue;
    if (baseline === null) {
      baseline = kind;
    } else if (kind !== baseline) {
      return {
        address: `${columnLetter}${startRow + i}`,
        index: i,
        expectedType: baseline,
        actualType: kind,
      };
    }
  }
  return null;
}

// 077: Baştaki sıfırları taşıyan kodların (posta kodu, vergi no vb.) metin olarak korunması gerektiğini bildirir.
export function shouldKeepLeadingZeroCodeAsText(raw: string): boolean {
  const trimmed = raw.trim();
  return /^0\d+$/.test(trimmed);
}

// 078: Görünmez boşluk (NBSP, ZWSP) veya baştaki/sondaki boşluk içeren hücreleri sayar.
const INVISIBLE_CHARS = new Set(["\u00A0", "\u200B", "\u200C", "\u200D", "\uFEFF"]);

export function countInvisibleWhitespaceCells(values: readonly unknown[]) {
  let count = 0;
  for (const v of values) {
    if (typeof v !== "string") continue;
    if (v !== v.trim() || Array.from(v).some(ch => INVISIBLE_CHARS.has(ch))) count += 1;
  }
  return count;
}

// 079: Sütun profilini seçili aralık anahtarına bağlar; aralık değişince önbelleği geçersiz kılar.
export function createProfileCache<T>(rangeKey: string, profile: T) {
  return {
    rangeKey,
    read(currentRangeKey: string): T | null {
      return currentRangeKey === rangeKey ? profile : null;
    },
  };
}

// 080: Örnekleme kullanıldığında toplam kayıtların yüzde kaçının kapsandığını bildirir.
export function computeSampleCoverageRatio(sampledRows: number, totalRows: number) {
  const safeTotal = Math.max(0, totalRows);
  const safeSampled = Math.min(safeTotal, Math.max(0, sampledRows));
  return {
    sampledRows: safeSampled,
    totalRows: safeTotal,
    isSampled: safeSampled < safeTotal,
    coverageRatio: safeTotal > 0 ? safeSampled / safeTotal : 0,
  };
}
