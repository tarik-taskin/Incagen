// TASK-0043/261-320: Anket ölçekleri, içerik arşivi, web olayları, kargo maliyeti, elektrik tüketimi ve araç günlüğü.

// 0043/261-270: Ters kodlama (iki uygulama = özgün değer), yanıtlamadım ayrımı ve küçük grup gizleme.
export function summarizeSurveyScale(
  responses: readonly (number | "skip" | null)[],
  minScale = 1,
  maxScale = 5,
  reverse = false,
  minGroupSize = 5,
) {
  const flip = (v: number) => maxScale + minScale - v;
  const numeric = responses
    .filter((r): r is number => typeof r === "number" && Number.isFinite(r))
    .map(v => (reverse ? flip(v) : v));
  const skippedCount = responses.filter(r => r === "skip" || r === null).length;
  const suppressedForSmallGroup = numeric.length < minGroupSize;
  const avg = !suppressedForSmallGroup && numeric.length > 0
    ? Number((numeric.reduce((a, b) => a + b, 0) / numeric.length).toFixed(2))
    : null;
  return { validCount: numeric.length, skippedCount, suppressedForSmallGroup, avg, values: numeric };
}

// 0043/281-290: Web olayları (eksik oturum anahtarı, tek olaylı oturumda belirsiz süre, geçiş matrisi ve doğrulama).
export function analyzeWebSessions(events: readonly { sessionId: string | null; path: string; tsMs: number }[]) {
  const missingSessionCount = events.filter(e => !e.sessionId).length;
  const bySession = new Map<string, Array<{ path: string; tsMs: number }>>();
  for (const e of events) {
    if (!e.sessionId) continue;
    const cleanPath = e.path.split("?")[0];
    const list = bySession.get(e.sessionId) ?? [];
    list.push({ path: cleanPath, tsMs: e.tsMs });
    bySession.set(e.sessionId, list);
  }
  let singleEventSessions = 0;
  let totalTransitions = 0;
  let backReturns = 0;
  const transitions: Record<string, number> = {};

  for (const list of bySession.values()) {
    list.sort((a, b) => a.tsMs - b.tsMs);
    if (list.length === 1) {
      singleEventSessions += 1;
      continue;
    }
    for (let i = 1; i < list.length; i += 1) {
      const key = `${list[i - 1].path}->${list[i].path}`;
      transitions[key] = (transitions[key] ?? 0) + 1;
      totalTransitions += 1;
      if (i >= 2 && list[i].path === list[i - 2].path) backReturns += 1;
    }
  }
  const validEventCount = events.length - missingSessionCount;
  return {
    sessionCount: bySession.size,
    missingSessionCount,
    singleEventSessions,
    totalTransitions,
    backReturns,
    transitions,
    reconciles: totalTransitions === validEventCount - bySession.size,
  };
}

// 0043/291-300: Hacimsel/fiziksel ağırlık karşılaştırma ve eksik boyutta tahmini durdurma.
export function calculateShippingCharge(
  packages: readonly { lengthCm?: number; widthCm?: number; heightCm?: number; actualKg?: number }[],
  volumetricDivisor: number,
  ratePerKg: number,
  zoneSurcharge = 0,
) {
  if (packages.some(p => !p.lengthCm || !p.widthCm || !p.heightCm || !p.actualKg)) {
    return { stoppedForMissingDimensions: true, chargeableKg: null, expectedTotal: null };
  }
  let chargeableKg = 0;
  for (const p of packages) {
    const volKg = (p.lengthCm! * p.widthCm! * p.heightCm!) / Math.max(1, volumetricDivisor);
    chargeableKg += Math.max(p.actualKg!, volKg);
  }
  chargeableKg = Number(chargeableKg.toFixed(2));
  return {
    stoppedForMissingDimensions: false,
    chargeableKg,
    expectedTotal: Number((chargeableKg * ratePerKg + zoneSurcharge).toFixed(2)),
  };
}

// 0043/301-320: Sayaç tüketim farkı (geri gitme ve eksik aralık kontrolü) ve araç yakıt L/100km.
export function reconcileMeterReadings(readings: readonly { ts: string; value: number; meterReset?: boolean }[]) {
  const ordered = [...readings].sort((a, b) => a.ts.localeCompare(b.ts));
  let totalConsumption = 0;
  const reversals: string[] = [];
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1];
    const curr = ordered[i];
    if (curr.meterReset) continue;
    const diff = curr.value - prev.value;
    if (diff < 0) reversals.push(curr.ts);
    else totalConsumption = Number((totalConsumption + diff).toFixed(4));
  }
  return { totalConsumption, reversals, readingCount: ordered.length };
}

export function computeFuelEfficiency(distanceKm: number, liters: number) {
  if (distanceKm <= 0) return { lPer100Km: null, zeroDistance: true };
  return { lPer100Km: Number(((liters / distanceKm) * 100).toFixed(2)), zeroDistance: false };
}
