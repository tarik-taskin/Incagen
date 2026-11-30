import type { Analysis } from "./contracts";

// Hazırlık çağrısının beş dakikalık çalışma süresine otuz saniye pay bırakır.
export const PREPARATION_LEASE_MS = 330_000;

// Eski veya eksik zaman damgaları kaydı süresiz kilitlemez.
export function preparationLeaseDeadline(analysis: Pick<Analysis, "status" | "updatedAt"> | undefined) {
  if (analysis?.status !== "processing" || !Number.isFinite(analysis.updatedAt)) return undefined;
  return analysis.updatedAt + PREPARATION_LEASE_MS;
}

// Bitiş anından itibaren sunucu yeni bir denemeyi kabul edebilir.
export function hasActivePreparationLease(analysis: Pick<Analysis, "status" | "updatedAt">, now = Date.now()) {
  const deadline = preparationLeaseDeadline(analysis);
  return deadline !== undefined && now < deadline;
}
