// TASK-0042/041-050: Fiş içi ürün birlikteliği (nedensellik iddiası içermez).
export interface AffinityReceipt {
  receiptId: string;
  items: readonly string[];
}

export interface ProductPairAffinity {
  pair: [string, string];
  coOccurrenceCount: number;
  pBgivenA: number;
  pAgivenB: number;
  baselineB: number;
  receiptIds: string[];
  caveat: "association-not-causation";
}

const round4 = (n: number) => Number(n.toFixed(4));

// 041-050: Her fişte yinelenen ürünleri tekilleştirip sırasız ürün çifti birlikteliğini hesaplar.
export function computeProductAffinity(
  receipts: readonly AffinityReceipt[],
  options?: { minReceipts?: number },
): ProductPairAffinity[] {
  const minReceipts = Math.max(1, options?.minReceipts ?? 1);
  const totalReceipts = receipts.length;
  const itemCounts = new Map<string, number>();
  const pairReceipts = new Map<string, string[]>();

  for (const r of receipts) {
    const unique = Array.from(new Set(r.items.map(i => i.trim()).filter(Boolean))).sort();
    for (const item of unique) itemCounts.set(item, (itemCounts.get(item) ?? 0) + 1);
    for (let i = 0; i < unique.length; i += 1) {
      for (let j = i + 1; j < unique.length; j += 1) {
        const key = `${unique[i]}\u0000${unique[j]}`;
        const list = pairReceipts.get(key) ?? [];
        list.push(r.receiptId);
        pairReceipts.set(key, list);
      }
    }
  }

  const results: ProductPairAffinity[] = [];
  for (const [key, rIds] of pairReceipts.entries()) {
    if (rIds.length < minReceipts) continue;
    const [a, b] = key.split("\u0000");
    const countA = itemCounts.get(a) ?? 1;
    const countB = itemCounts.get(b) ?? 1;
    results.push({
      pair: [a, b],
      coOccurrenceCount: rIds.length,
      pBgivenA: round4(rIds.length / countA),
      pAgivenB: round4(rIds.length / countB),
      baselineB: totalReceipts > 0 ? round4(countB / totalReceipts) : 0,
      receiptIds: rIds,
      caveat: "association-not-causation",
    });
  }
  return results.sort((x, y) => y.coOccurrenceCount - x.coOccurrenceCount);
}
