// TASK-0042/081-100: Sipariş teslim süresi (OTIF) ve abonelik MRR hareket köprüsü.
export interface DeliveryOrder {
  orderId: string;
  carrier: string;
  committedMs: number;
  deliveredMs: number | null;
  orderedQty: number;
  deliveredQty: number;
  cancelledBeforeDelivery?: boolean;
}

export function computeDeliverySla(orders: readonly DeliveryOrder[], cutoffMs: number) {
  let eligible = 0;
  let onTime = 0;
  let late = 0;
  let early = 0;
  let inFull = 0;
  let otif = 0;
  const openAgesMs: Record<string, number> = {};
  const shortShipOrderIds: string[] = [];
  const excludedCancelledIds: string[] = [];
  const carrierDelaysMs: Record<string, number[]> = {};

  for (const o of orders) {
    if (o.cancelledBeforeDelivery) {
      excludedCancelledIds.push(o.orderId);
      continue;
    }
    eligible += 1;
    if (o.deliveredMs === null) {
      openAgesMs[o.orderId] = Math.max(0, cutoffMs - o.committedMs);
      continue;
    }
    const diff = o.deliveredMs - o.committedMs;
    const isOnTime = diff <= 0;
    const isFull = o.deliveredQty >= o.orderedQty;
    if (diff < 0) early += 1;
    if (isOnTime) onTime += 1;
    else late += 1;
    if (!isFull) shortShipOrderIds.push(o.orderId);
    if (isFull) inFull += 1;
    if (isOnTime && isFull) otif += 1;
    carrierDelaysMs[o.carrier] = carrierDelaysMs[o.carrier] ?? [];
    carrierDelaysMs[o.carrier].push(diff);
  }

  return {
    eligible,
    onTime,
    late,
    early,
    onTimeRate: eligible > 0 ? Number((onTime / eligible).toFixed(4)) : 0,
    otifRate: eligible > 0 ? Number((otif / eligible).toFixed(4)) : 0,
    inFull,
    openAgesMs,
    shortShipOrderIds,
    excludedCancelledIds,
    carrierDelaysMs,
  };
}

export interface SubscriptionMovementInput {
  startingActive: number;
  newCount: number;
  reactivatedCount: number;
  churnedCount: number;
  pausedCount: number;
  startingMrr: number;
  newMrr: number;
  expansionMrr: number;
  contractionMrr: number; // positive magnitude, applied negatively
  churnedMrr: number; // positive magnitude, applied negatively
  actualEndingActive: number;
}

export function computeSubscriptionBridge(input: SubscriptionMovementInput) {
  const computedEndingActive = input.startingActive + input.newCount + input.reactivatedCount - input.churnedCount - input.pausedCount;
  const endingMrr = Number((input.startingMrr + input.newMrr + input.expansionMrr - Math.abs(input.contractionMrr) - Math.abs(input.churnedMrr)).toFixed(2));
  return {
    computedEndingActive,
    endingCountReconciles: computedEndingActive === input.actualEndingActive,
    endingMrr,
    annualToMonthlyExample: (annualPrice: number) => Number((annualPrice / 12).toFixed(2)),
  };
}
