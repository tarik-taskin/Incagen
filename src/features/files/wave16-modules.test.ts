import { describe, expect, it } from "vitest";
import { buildReviewPackageManifest, computeChartViewConfig, filterHistoryRecords } from "./wave16-review";
import { buildPivotSummary, unionTablesVertically, unpivotWideTable } from "./wave16-transforms";
import { compareLikeForLikeStores, evaluateForecastAccuracy, evaluatePeriodCloseChecklist } from "./wave16-domains";

describe("Wave 16 modules (0041/311-360, 0042/331-360, 0043/321-370)", () => {
  it("0041/311-360: builds safe manifest excluding sources, filters history deterministically, configures chart orientation", () => {
    const manifest = buildReviewPackageManifest([
      { name: "ozet.csv", kind: "summary", bytes: 100, sha256: "a" },
      { name: "ozet.csv", kind: "chart", bytes: 200, sha256: "b" },
      { name: "ham.pdf", kind: "source", bytes: 900, sha256: "c" },
    ]);
    expect(manifest).toMatchObject({ fileCount: 2, totalBytes: 300, sourcesExcludedByDefault: true, readOnly: false });
    expect(manifest.entries[1].packagedName).toBe("ozet-2.csv");

    const h = filterHistoryRecords(
      [
        { id: "2", status: "done", fileType: "csv", createdAtMs: 100, name: "A" },
        { id: "1", status: "done", fileType: "csv", createdAtMs: 100, name: "B" },
      ],
      { statuses: ["done"], query: "zzz" },
    );
    expect(h.matched).toHaveLength(0);
    expect(h.narrowestFilter).toBe("query");

    expect(computeChartViewConfig([{ label: "A", value: -5 }, { label: "B", value: 10 }], { columnCount: 8, locale: "ar" })).toMatchObject({
      showZeroLine: true,
      recommendedOrientation: "landscape",
      isRtl: true,
    });
  });

  it("0042/331-360: deduplicates vertical union, guards unpivot limits, and reconciles pivot summary with null cells", () => {
    const u = unionTablesVertically(
      [
        { tableId: "t1", hash: "h1", columns: ["a", "b"], rows: [{ a: 1, b: 2 }] },
        { tableId: "t2", hash: "h1", columns: ["a", "b"], rows: [{ a: 1, b: 2 }] },
        { tableId: "t3", hash: "h2", columns: ["a", "c"], rows: [{ a: 3, c: 4 }] },
      ],
      "common",
    );
    expect(u.columns).toEqual(["a"]);
    expect(u.duplicateTableIds).toEqual(["t2"]);
    expect(u.rows).toHaveLength(2);

    expect(unpivotWideTable([{ id: 1, m1: 10, m2: 20 }], ["id"], ["m1", "m2"], { maxRows: 1 }).stoppedForLimit).toBe(true);
    expect(unpivotWideTable([{ id: 1, m1: 10, m2: null }], ["id"], ["m1", "m2"]).rows).toHaveLength(1);

    const p = buildPivotSummary(
      [{ r: "Ege", c: "Oca", v: 10 }, { r: "Marmara", c: "Şub", v: 20 }],
      "r",
      "c",
      "v",
    );
    expect(p.cells.Ege["Şub"]).toBeNull();
    expect(p.reconciles).toBe(true);
    expect(p.grandTotal).toBe(30);
  });

  it("0043/321-370: computes like-for-like store growth, forecast MAE/WAPE, and period close gating", () => {
    const lfl = compareLikeForLikeStores([
      { storeId: "S1", openInBoth: true, areaSqm: 100, prevSales: 100, currSales: 120 },
      { storeId: "S2", openInBoth: false, prevSales: 0, currSales: 50 },
    ]);
    expect(lfl).toMatchObject({ lflCount: 1, lflGrowthPct: 20, newStoreSales: 50, missingAreaIds: ["S2"] });

    const fc = evaluateForecastAccuracy([
      { period: "2026-01", forecast: 80, actual: 100 },
      { period: "2026-02", forecast: 20, actual: 0 },
    ]);
    expect(fc).toMatchObject({ mae: 20, wapePct: 40, underForecastPeriods: 1, zeroActualSkippedForMape: 1 });

    expect(evaluatePeriodCloseChecklist([{ id: "c1", required: true, passed: true }], 1, 0).ready).toBe(false);
    expect(evaluatePeriodCloseChecklist([{ id: "c1", required: true, passed: true }], 0, 0).ready).toBe(true);
  });
});
