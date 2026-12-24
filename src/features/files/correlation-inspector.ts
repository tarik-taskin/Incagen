// TASK-0043/161-170: İki sayısal alan arasındaki Pearson/Spearman ilişki incelemesi (nedensellik iddiası yoktur).
export interface CorrelationResult {
  validPairs: number;
  droppedPairs: number;
  pearson: number | null;
  spearman: number | null;
  smallSampleWarning: boolean;
  caveat: "correlation-not-causation";
}

function toFinite(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function pearsonOf(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  if (denom === 0) return null; // sabit sütunda tanımsız (164)
  return Number((num / denom).toFixed(4));
}

function ranks(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out = new Array<number>(values.length).fill(0);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j += 1;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) out[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return out;
}

// 161-170: Yalnız iki değeri de bulunan çiftler üzerinde Pearson ve Spearman katsayılarını hesaplar.
export function inspectCorrelation(left: readonly unknown[], right: readonly unknown[]): CorrelationResult {
  const maxLen = Math.max(left.length, right.length);
  const xs: number[] = [];
  const ys: number[] = [];
  let droppedPairs = 0;

  for (let i = 0; i < maxLen; i += 1) {
    const x = toFinite(left[i]);
    const y = toFinite(right[i]);
    if (x === null || y === null) {
      droppedPairs += 1;
      continue;
    }
    xs.push(x);
    ys.push(y);
  }

  return {
    validPairs: xs.length,
    droppedPairs,
    pearson: pearsonOf(xs, ys),
    spearman: xs.length >= 2 ? pearsonOf(ranks(xs), ranks(ys)) : null,
    smallSampleWarning: xs.length < 10,
    caveat: "correlation-not-causation",
  };
}
