import type { AiResult } from "../../../functions/src/analysis/result-contract";

export interface GroupCompareMetric {
  id: string;
  label: string;
  value: number;
  unit: string;
  method: string;
  evidence: AiResult["metrics"][number]["evidence"];
}

export interface GroupCompareResult {
  status: "comparable" | "equal" | "zero-base" | "negative-base" | "same-group" | "unit-mismatch" | "invalid";
  higher: GroupCompareMetric | null;
  lower: GroupCompareMetric | null;
  delta: number | null;
  percentDiff: number | null;
  unit: string | null;
}

// Tek rapordaki doğrulanmış ve aynı birimli iki farklı grubu istemcide karşılaştırır; yeni AI işi veya sunucu çağrısı üretmez.
export function compareReportGroups(a: GroupCompareMetric | null, b: GroupCompareMetric | null): GroupCompareResult {
  if (!a || !b || !Number.isFinite(a.value) || !Number.isFinite(b.value)) {
    return { status: "invalid", higher: null, lower: null, delta: null, percentDiff: null, unit: null };
  }
  // 182: Aynı grubun iki kez seçilmesi engellenir.
  if (a.id === b.id) {
    return { status: "same-group", higher: null, lower: null, delta: null, percentDiff: null, unit: a.unit };
  }
  // 181: Birimler farklıysa fark hesaplanmaz.
  if (a.unit !== b.unit) {
    return { status: "unit-mismatch", higher: null, lower: null, delta: null, percentDiff: null, unit: null };
  }
  // 157: Eşit değerlerde üstün grup ilan edilmez.
  if (a.value === b.value) {
    return { status: "equal", higher: a, lower: b, delta: 0, percentDiff: 0, unit: a.unit };
  }
  const higher = a.value > b.value ? a : b;
  const lower = a.value > b.value ? b : a;
  // 190: Kuruş/ondalık sapmasız fark (örn. 125 - 90 = 35).
  const delta = Number((higher.value - lower.value).toFixed(6));
  // 158: Sıfır ve negatif taban ayrı ele alınır; tanımsız yüzde gizlenir.
  if (lower.value === 0) {
    return { status: "zero-base", higher, lower, delta, percentDiff: null, unit: a.unit };
  }
  if (lower.value < 0) {
    return { status: "negative-base", higher, lower, delta, percentDiff: null, unit: a.unit };
  }
  const percentDiff = Number(((delta / Math.abs(lower.value)) * 100).toFixed(2));
  return { status: "comparable", higher, lower, delta, percentDiff, unit: a.unit };
}
