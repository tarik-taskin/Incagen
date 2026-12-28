import { describe, expect, it } from "vitest";
import {
  allocatePeriodTarget,
  analyzeEventFrequency,
  buildDistributionBuckets,
  buildTimelinePreview,
  compareCalendarPeriods,
  computePeriodAccumulation,
  computeRollingWindow,
  findMissingDateRanges,
  lookupEffectivePrice,
  unpivotMonthColumns,
} from "./task46-time-analytics";

describe("TASK-0046/201-300 time analytics modules", () => {
  it("201-230: unpivots 24 months in order, drops day 1 on day 8 in rolling 7, and resets accumulation across month boundary", () => {
    const months = Array.from({ length: 24 }, (_, i) => `${i < 12 ? "2025" : "2026"}-${String((i % 12) + 1).padStart(2, "0")}`);
    const unp = unpivotMonthColumns([{ row: 2, entity: "A", valuesByMonth: { "2025-01": 10 } }], months);
    expect(unp.rowExpansionCount).toBe(24);
    expect(unp.records[1].value).toBeNull();

    const roll = computeRollingWindow(Array.from({ length: 8 }, (_, i) => ({ group: "G1", date: `2026-01-0${i + 1}`, value: 1 })), 7);
    expect(roll[7].sum).toBe(7);
    expect(roll[7].windowStart).toBe("2026-01-02");
    expect(roll[7].mode).toBe("calendar");

    // C2: 1 Ocak 100 ve 31 Ocak 20 için 7 günlük takvim penceresi 20, işlem kipi 120 verir.
    const calSparse = computeRollingWindow([
      { group: "G1", date: "2026-01-01", value: 100 },
      { group: "G1", date: "2026-01-31", value: 20 },
    ], 7, { mode: "calendar" });
    expect(calSparse[1]).toMatchObject({ date: "2026-01-31", windowStart: "2026-01-31", sum: 20, mode: "calendar", includedDays: 1 });

    const txnSparse = computeRollingWindow([
      { group: "G1", date: "2026-01-01", value: 100 },
      { group: "G1", date: "2026-01-31", value: 20 },
    ], 7, { mode: "transaction" });
    expect(txnSparse[1]).toMatchObject({ date: "2026-01-31", windowStart: "2026-01-01", sum: 120, mode: "transaction" });

    // C2: Aynı gün birleşimi ve null ile gerçek 0 ayrımı korunur.
    const nullVsZero = computeRollingWindow([
      { group: "G1", date: "2026-02-01", value: null },
      { group: "G1", date: "2026-02-02", value: 0 },
      { group: "G1", date: "2026-02-02", value: null },
    ], 1, { mode: "calendar" });
    expect(nullVsZero[0]).toMatchObject({ sum: null, validEntries: 0, missingEntries: 1 });
    expect(nullVsZero[1]).toMatchObject({ sum: 0, validEntries: 1, missingEntries: 1 });

    const acc = computePeriodAccumulation([
      { date: "2026-01-31", id: "1", amount: 50 },
      { date: "2026-02-01", id: "2", amount: 10 },
    ]);
    expect(acc.rows[1].running).toBe(10);
  });

  it("231-260: compares 28 vs 29 Feb, matches frequency regardless of sort order, and stops target allocation when all days closed", () => {
    const cmp = compareCalendarPeriods(
      { label: "2025-02", days: 28, stores: { S1: 280 } },
      { label: "2024-02", days: 29, stores: { S1: 290, NEW: 100 } },
    );
    expect(cmp).toMatchObject({ dayDiff: 1, commonStores: ["S1"], newStores: ["NEW"], dailyAvgBase: 10, dailyAvgNext: 10 });

    const f1 = analyzeEventFrequency(["2026-01-10", "2026-01-01", "2026-01-04"]);
    const f2 = analyzeEventFrequency(["2026-01-01", "2026-01-04", "2026-01-10"]);
    expect(f1.gaps).toEqual(f2.gaps);

    expect(allocatePeriodTarget(100, 120, ["2026-01-02"]).remainingTarget).toBe(0);
    expect(allocatePeriodTarget(100, 0, []).stopped).toBe(true);
  });

  it("261-300: resolves midnight effective price, reconciles histogram counts, finds 3 missing days, and strips private notes", () => {
    const prices = [
      { startDate: "2026-01-01", endDate: "2026-01-09", price: 10 },
      { startDate: "2026-01-10", endDate: null, price: 12 },
    ];
    expect(lookupEffectivePrice(prices, "2026-01-09").price).toBe(10);
    expect(lookupEffectivePrice(prices, "2026-01-10").price).toBe(12);

    expect(buildDistributionBuckets([0, 5, 10, 15], 0, 10, 5).reconciles).toBe(true);
    expect(findMissingDateRanges(["2026-01-01", "2026-01-05"], "2026-01-01", "2026-01-05").missingCount).toBe(3);

    const tl = buildTimelinePreview([
      { id: "u1", timestamp: null, label: "No date", privateNote: "secret" },
      { id: "d1", timestamp: "2026-01-01T10:00:00Z", label: "First", privateNote: "secret" },
    ]);
    expect(tl[0].id).toBe("d1");
    expect("privateNote" in tl[0]).toBe(false);
  });
});
