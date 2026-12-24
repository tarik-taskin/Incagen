// TASK-0041/151-160: İki tablo arası anahtar eşleştirme, kardinalite (1:1 / 1:N / N:M) kilidi ve yalnız sol/sağ kayıt listesi.
export type JoinCardinality = "one-to-one" | "one-to-many" | "many-to-many";

export interface JoinInspectionResult {
  cardinality: JoinCardinality;
  totalsLocked: boolean;
  leftOnlyKeys: string[];
  rightOnlyKeys: string[];
  matchedPairCount: number;
  leadingZeroLossRisk: boolean;
  typeMismatch: boolean;
}

// 151-160: İki tablodaki anahtar dizilerini tür, baştaki sıfır ve çoka-çok çoğalma açısından denetler.
export function inspectCrossTableJoin(
  leftKeys: readonly unknown[],
  rightKeys: readonly unknown[],
): JoinInspectionResult {
  const norm = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
  const leftTypes = new Set(leftKeys.filter(v => v !== null && v !== undefined && norm(v) !== "").map(v => typeof v));
  const rightTypes = new Set(rightKeys.filter(v => v !== null && v !== undefined && norm(v) !== "").map(v => typeof v));
  const typeMismatch = leftTypes.size === 1 && rightTypes.size === 1 && Array.from(leftTypes)[0] !== Array.from(rightTypes)[0];

  const leftHasLeadingZero = leftKeys.some(v => typeof v === "string" && /^0\d+$/.test(v.trim()));
  const rightNumericNoZero = rightKeys.some(v => typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v.trim()) && !v.trim().startsWith("0")));
  const rightHasLeadingZero = rightKeys.some(v => typeof v === "string" && /^0\d+$/.test(v.trim()));
  const leftNumericNoZero = leftKeys.some(v => typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v.trim()) && !v.trim().startsWith("0")));
  const leadingZeroLossRisk = (leftHasLeadingZero && rightNumericNoZero) || (rightHasLeadingZero && leftNumericNoZero);

  const leftCounts = new Map<string, number>();
  const rightCounts = new Map<string, number>();
  for (const k of leftKeys.map(norm).filter(Boolean)) leftCounts.set(k, (leftCounts.get(k) ?? 0) + 1);
  for (const k of rightKeys.map(norm).filter(Boolean)) rightCounts.set(k, (rightCounts.get(k) ?? 0) + 1);

  const leftDup = Array.from(leftCounts.values()).some(c => c > 1);
  const rightDup = Array.from(rightCounts.values()).some(c => c > 1);
  const cardinality: JoinCardinality = leftDup && rightDup
    ? "many-to-many"
    : leftDup || rightDup
      ? "one-to-many"
      : "one-to-one";

  const leftOnlyKeys = Array.from(leftCounts.keys()).filter(k => !rightCounts.has(k));
  const rightOnlyKeys = Array.from(rightCounts.keys()).filter(k => !leftCounts.has(k));
  let matchedPairCount = 0;
  for (const [k, lc] of leftCounts.entries()) {
    const rc = rightCounts.get(k) ?? 0;
    matchedPairCount += lc * rc;
  }

  return {
    cardinality,
    totalsLocked: cardinality === "many-to-many" || leadingZeroLossRisk,
    leftOnlyKeys,
    rightOnlyKeys,
    matchedPairCount,
    leadingZeroLossRisk,
    typeMismatch,
  };
}
