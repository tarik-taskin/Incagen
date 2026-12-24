import { describe, expect, it } from "vitest";
import { computeDeliverySla, computeSubscriptionBridge } from "./delivery-and-subscriptions";
import { inspectReadingDecisionLoss, simulateRecordLimit } from "./limits-and-decisions";

describe("Wave 9 modules (0042/081-100, 0043/081-100)", () => {
  it("0042/081-100: computes OTIF excluding cancelled orders and reconciles subscription counts & MRR", () => {
    const sla = computeDeliverySla(
      [
        { orderId: "1", carrier: "A", committedMs: 1000, deliveredMs: 900, orderedQty: 5, deliveredQty: 5 },
        { orderId: "2", carrier: "A", committedMs: 1000, deliveredMs: 1500, orderedQty: 5, deliveredQty: 4 },
        { orderId: "3", carrier: "B", committedMs: 1000, deliveredMs: null, orderedQty: 2, deliveredQty: 0 },
        { orderId: "4", carrier: "B", committedMs: 1000, deliveredMs: null, orderedQty: 1, deliveredQty: 0, cancelledBeforeDelivery: true },
      ],
      2000,
    );
    expect(sla.eligible).toBe(3);
    expect(sla.excludedCancelledIds).toEqual(["4"]);
    expect(sla.onTime).toBe(1);
    expect(sla.late).toBe(1);
    expect(sla.early).toBe(1);
    expect(sla.shortShipOrderIds).toEqual(["2"]);
    expect(sla.openAgesMs["3"]).toBe(1000);

    const sub = computeSubscriptionBridge({
      startingActive: 100,
      newCount: 15,
      reactivatedCount: 3,
      churnedCount: 5,
      pausedCount: 2,
      startingMrr: 10000,
      newMrr: 1500,
      expansionMrr: 400,
      contractionMrr: 200,
      churnedMrr: 500,
      actualEndingActive: 111,
    });
    expect(sub.computedEndingActive).toBe(111);
    expect(sub.endingCountReconciles).toBe(true);
    expect(sub.endingMrr).toBe(11200);
    expect(sub.annualToMonthlyExample(1200)).toBe(100);
  });

  it("0043/081-100: simulates record limits without silent truncation and flags leading-zero/precision/distinctness losses", () => {
    const sim = simulateRecordLimit({ totalRawRows: 105, headerRows: 2, nonDataRows: 3, limit: 100 });
    expect(sim.totalDataRows).toBe(100);
    expect(sim.fitsWithoutTruncation).toBe(true);
    expect(sim.excludedRowCount).toBe(0);
    expect(sim.silentlyTruncated).toBe(false);

    const over = simulateRecordLimit({ totalRawRows: 130, headerRows: 2, nonDataRows: 3, limit: 100 });
    expect(over.fitsWithoutTruncation).toBe(false);
    expect(over.excludedRowCount).toBe(25);
    expect(over.excludedRatio).toBe(0.2);

    const loss = inspectReadingDecisionLoss(["00123", "1.234", "01"], ["123", "1.2", "1"]);
    expect(loss.leadingZeroLosses).toBe(2);
    expect(loss.precisionLosses).toBe(1);
    expect(loss.requiresExplicitApproval).toBe(true);
  });
});
