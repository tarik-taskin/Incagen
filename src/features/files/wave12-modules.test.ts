import { describe, expect, it } from "vitest";
import {
  analyzeIntradayHours,
  buildAuditLedger,
  compareReferencePeriods,
  evaluateScenario,
  inspectDistribution,
} from "./wave12-analytics";
import {
  allocateLandedUnitPrices,
  computeProductionYield,
  explodeBom,
  reconcilePurchaseOrders,
} from "./wave12-operations";

describe("Wave 12 modules (0041/201-220, 0042/151-190, 0043/171-200)", () => {
  it("0041/201-220: builds audit ledger with carried totals and reconciles distribution histogram", () => {
    const ledger = buildAuditLedger(
      [
        { rowRef: 2, value: 10.124, weight: 1 },
        { rowRef: 3, value: 20.124, weight: 3 },
        { rowRef: 4, value: null },
        { rowRef: 5, value: 30, weight: 1 },
      ],
      2,
    );
    expect(ledger.includedCount).toBe(3);
    expect(ledger.excluded).toHaveLength(1);
    expect(ledger.pages.map(p => p.carriedTotal)).toEqual([30.248, 60.248]);
    expect(ledger.weightedAvg).toBe(20.0992);

    const dist = inspectDistribution([-10, 0, 10, 20], 2);
    expect(dist.median).toBe(5);
    expect(dist.iqr).toBe(15);
    expect(dist.reconciles).toBe(true);
  });

  it("0042/151-190: reconciles POs, stops freight allocation on missing weight, rejects BOM cycle, dedupes downtime", () => {
    const pos = reconcilePurchaseOrders([
      { poId: "PO1", orderedQty: 10, receivedQty: 6, closed: true },
      { poId: "PO2", orderedQty: 10, receivedQty: 12 },
    ]);
    expect(pos[0].closedWithOpenQty).toBe(true);
    expect(pos[1].overReceivedQty).toBe(2);

    const stopped = allocateLandedUnitPrices([{ sku: "A", currency: "TRY", packPrice: 100, unitsPerPack: 10, qty: 10 }], 50);
    expect(stopped.stoppedForMissingWeight).toBe(true);

    const ok = allocateLandedUnitPrices(
      [{ sku: "A", currency: "TRY", packPrice: 100, unitsPerPack: 10, discountPct: 10, weightKg: 5, qty: 10 }],
      50,
    );
    expect(ok.items[0]).toMatchObject({ netUnitPrice: 9, landedUnitPrice: 14 });

    expect(explodeBom("A", 1, [{ parent: "A", component: "B", qtyPerParent: 1 }, { parent: "B", component: "A", qtyPerParent: 1 }]).cycleDetected).toBe(true);
    const bom = explodeBom("P", 2, [
      { parent: "P", component: "S", qtyPerParent: 1 },
      { parent: "P", component: "C", qtyPerParent: 3, scrapPct: 10 },
      { parent: "S", component: "C", qtyPerParent: 2 },
    ]);
    expect(bom.components.C).toBe(10.6);

    const prod = computeProductionYield({
      goodQty: 100,
      defectQty: 10,
      reworkQty: 15,
      shiftMinutes: 480,
      downtimes: [{ startMin: 60, endMin: 120 }, { startMin: 90, endMin: 180 }],
    });
    expect(prod).toMatchObject({ fpy: 0.8, uniqueDowntimeMin: 120, netRunHours: 6, unitsPerNetHour: 16.67 });
  });

  it("0043/171-200: detects peak 3h window, period overlap, and clamped synthetic scenario", () => {
    const intra = analyzeIntradayHours([{ hour: 9, count: 5 }, { hour: 10, count: 8 }, { hour: 11, count: 7 }], [9, 10, 11]);
    expect(intra.peak3HourSum).toBe(20);
    expect(intra.peakStartHours).toEqual([9]);
    expect(intra.gapHours).toHaveLength(21);

    const ref = compareReferencePeriods(
      { startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2026, 0, 10), total: 120, holidayCount: 1 },
      { startMs: Date.UTC(2026, 0, 5), endMs: Date.UTC(2026, 0, 14), total: 100, holidayCount: 0 },
    );
    expect(ref.overlaps).toBe(true);
    expect(ref.changePct).toBe(20);

    const scen = evaluateScenario({ revenue: 1000, fixedCost: 200, variableCost: 500, revenueDeltaPct: 10, variableDeltaPct: 100 });
    expect(scen.appliedVarPct).toBe(50);
    expect(scen.baseProfit).toBe(300);
    expect(scen.scenarioProfit).toBe(150);
  });
});
