// TASK-0042/061-070: Dört aşamalı satış hunisi analizi (ilk geçiş, ters tarih dışlama, kayıp sayısı ve medyan geçiş süresi).
export interface FunnelEvent {
  entityId: string;
  stage: string;
  timestampMs: number;
}

export interface FunnelResult {
  stages: string[];
  countsByStage: Record<string, number>;
  dropoffsBetweenStages: Array<{ from: string; to: string; dropped: number }>;
  endToEndCompletionRate: number;
  skippedStageEntities: string[];
  reversedDateEntities: string[];
  medianConversionMs: number | null;
}

// 061-070: Onaylı aşama sırasına göre her varlığın ilk geçerli geçişini izleyerek huni metriklerini üretir.
export function computeSalesFunnel(events: readonly FunnelEvent[], stages: readonly string[]): FunnelResult {
  const stageIndex = new Map(stages.map((s, i) => [s, i]));
  const byEntity = new Map<string, FunnelEvent[]>();
  for (const ev of events) {
    if (!stageIndex.has(ev.stage)) continue;
    const list = byEntity.get(ev.entityId) ?? [];
    list.push(ev);
    byEntity.set(ev.entityId, list);
  }

  const countsByStage: Record<string, number> = Object.fromEntries(stages.map(s => [s, 0]));
  const skippedStageEntities: string[] = [];
  const reversedDateEntities: string[] = [];
  const completionDurations: number[] = [];

  for (const [entityId, evs] of byEntity.entries()) {
    // 063: Tekrarlı olayda her aşama için ilk zaman damgasını al.
    const firstByStage = new Map<number, number>();
    for (const ev of evs) {
      const idx = stageIndex.get(ev.stage)!;
      const prev = firstByStage.get(idx);
      if (prev === undefined || ev.timestampMs < prev) firstByStage.set(idx, ev.timestampMs);
    }

    let prevTime = -Infinity;
    let maxIdx = -1;
    let reversed = false;
    let skipped = false;
    const ordered = Array.from(firstByStage.entries()).sort((a, b) => a[0] - b[0]);

    for (const [idx, ts] of ordered) {
      if (ts < prevTime) {
        reversed = true;
        break;
      }
      if (idx > maxIdx + 1) skipped = true;
      prevTime = ts;
      maxIdx = idx;
    }

    if (reversed) {
      reversedDateEntities.push(entityId);
      continue;
    }
    if (skipped) skippedStageEntities.push(entityId);
    for (const [idx] of ordered) countsByStage[stages[idx]] += 1;

    const firstTs = firstByStage.get(0);
    const lastTs = firstByStage.get(stages.length - 1);
    if (firstTs !== undefined && lastTs !== undefined && lastTs >= firstTs) {
      completionDurations.push(lastTs - firstTs);
    }
  }

  const dropoffsBetweenStages = [];
  for (let i = 0; i < stages.length - 1; i += 1) {
    dropoffsBetweenStages.push({
      from: stages[i],
      to: stages[i + 1],
      dropped: Math.max(0, countsByStage[stages[i]] - countsByStage[stages[i + 1]]),
    });
  }

  const startCount = countsByStage[stages[0]] ?? 0;
  const endCount = countsByStage[stages[stages.length - 1]] ?? 0;
  completionDurations.sort((a, b) => a - b);
  const mid = Math.floor(completionDurations.length / 2);
  const medianConversionMs = completionDurations.length === 0
    ? null
    : completionDurations.length % 2 === 1
      ? completionDurations[mid]
      : (completionDurations[mid - 1] + completionDurations[mid]) / 2;

  return {
    stages: [...stages],
    countsByStage,
    dropoffsBetweenStages,
    endToEndCompletionRate: startCount > 0 ? Number((endCount / startCount).toFixed(4)) : 0,
    skippedStageEntities,
    reversedDateEntities,
    medianConversionMs,
  };
}
