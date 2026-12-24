import { describe, expect, it } from "vitest";
import {
  buildDensityGrid2D,
  computeConditionalMetric,
  computePercentileRanks,
  computeRatioComparison,
  computeRollingMetrics,
  evaluateTargets,
} from "./wave11-analytics";
import { computeDaysOfCover, inspectBatchExpiries, reconcilePhysicalCount } from "./wave11-metrics";

describe("Wave 11 modules (0041/181-200, 0042/121-150, 0043/121-160)", () => {
  it("0041/181-200: computes rolling metrics with gap/YTD reset and evaluates targets safely", () => {
    const roll = computeRollingMetrics(
      [
        { date: "2025-12-30", value: 10, rowRef: 2 },
        { date: "2025-12-31", value: 20, rowRef: 3 },
        { date: "2026-01-01", value: 30, rowRef: 4 },
      ],
      2,
    );
    expect(roll.points[0].rollingSum).toBeNull();
    expect(roll.points[1]).toMatchObject({ rollingSum: 30, rollingAvg: 15, ytd: 30 });
    expect(roll.points[2]).toMatchObject({ rollingSum: 50, rollingAvg: 25, ytd: 30 });

    const targets = evaluateTargets([
      { group: "A", actual: 80, target: 100, unit: "TRY" },
      { group: "B", actual: 10, target: 0, unit: "TRY" },
      { group: "C", actual: 5, target: null, unit: "TRY" },
      { group: "D", actual: 10, target: 20, unit: "ms", lowerIsBetter: true },
      { group: "A", actual: 80, target: 120, unit: "TRY" },
    ]);
    expect(targets.rows.find(r => r.group === "B")?.attainmentPct).toBeNull();
    expect(targets.rows.find(r => r.group === "D")?.favorable).toBe(true);
    expect(targets.untargetedGroups).toEqual(["C"]);
    expect(targets.conflictingGroups).toEqual(["A"]);
    expect(targets.mutatesStoredResult).toBe(false);
  });

  it("0042/121-150: reconciles physical count, batch expiries, and days of cover", () => {
    const count = reconcilePhysicalCount([
      { sku: "A", bin: "R1", expectedQty: 10, countedQty: 12 },
      { sku: "B", bin: "R2", expectedQty: 10, countedQty: 7 },
      { sku: "C", bin: "R3", expectedQty: 5, countedQty: null },
    ]);
    expect(count.uncountedSkus).toEqual(["C"]);
    expect(count.overage).toEqual([{ sku: "A", bin: "R1", diff: 2 }]);
    expect(count.shortage).toEqual([{ sku: "B", bin: "R2", diff: -3 }]);

    const exp = inspectBatchExpiries(
      [
        { sku: "A", lot: "L1", warehouse: "W1", expiryDate: "2026-01-05", qty: 4 },
        { sku: "A", lot: "L1", warehouse: "W1", expiryDate: "2026-01-15", qty: 6 },
        { sku: "B", lot: "L2", warehouse: "W2", expiryDate: "2025-12-20", qty: 2 },
        { sku: "C", lot: "L3", warehouse: "W2", expiryDate: null, qty: 3 },
      ],
      "2026-01-01",
    );
    expect(exp.conflictingLotKeys).toEqual(["A::L1"]);
    expect(exp.uncertainDateLots).toEqual(["C::L3"]);
    expect(exp.expiredQty).toBe(2);
    expect(exp.due7DaysQty).toBe(4);
    expect(exp.due30DaysQty).toBe(6);

    const cover = computeDaysOfCover([
      { date: "2026-01-01", endingBalance: 0, dailyOutflow: 2 },
      { date: "2026-01-02", endingBalance: 0, dailyOutflow: 2 },
      { date: "2026-01-03", endingBalance: 10, dailyOutflow: 2 },
    ]);
    expect(cover).toEqual({ stockoutDays: 2, maxStockoutStreak: 2, avgDailyOutflow: 2, daysOfCover: 5 });
  });

  it("0043/121-160: validates conditional metrics, 1/2 & 9/10 ratio methods, percentile ties, and 2D density grid", () => {
    const cond = computeConditionalMetric(
      [{ v: 10, r: true }, { v: 20, r: false }, { v: 30, r: null }],
      x => x.v,
      x => x.r,
    );
    expect(cond).toMatchObject({ allCount: 3, allSum: 60, matchedCount: 1, matchedSum: 10, unknownCount: 1 });

    // 0043/140: 1/2 ve 9/10 örneği -> oranların ortalaması 0.70, toplamların oranı 10/12 = 0.8333
    const ratio = computeRatioComparison([
      { num: 1, den: 2 },
      { num: 9, den: 10 },
      { num: 5, den: 0 },
      { num: null, den: 4 },
    ]);
    expect(ratio.averageOfRatios).toBe(0.7);
    expect(ratio.ratioOfTotals).toBe(0.8333);
    expect(ratio.zeroDenRows).toBe(1);
    expect(ratio.missingNumRows).toBe(1);

    const single = computePercentileRanks([{ id: "only", value: -5 }]);
    expect(single.undefinedSingleObservation).toBe(true);

    const pct = computePercentileRanks([
      { id: "a", value: -10 },
      { id: "b", value: 0 },
      { id: "c", value: 0 },
      { id: "d", value: 10 },
    ]);
    expect(pct.ranked.filter(r => r.value === 0).map(r => r.rank)).toEqual([2.5, 2.5]);

    const grid = buildDensityGrid2D([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 5, y: null },
    ], 2, 2);
    expect(grid.validPairs).toBe(2);
    expect(grid.singleAxisMissingCount).toBe(1);
    expect(grid.reconciles).toBe(true);
  });
});
