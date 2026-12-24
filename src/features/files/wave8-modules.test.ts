import { describe, expect, it } from "vitest";
import { computeCustomerCohorts } from "./customer-cohorts";
import { compareSheetStructures } from "./sheet-structure-diff";
import { inspectCorrelation } from "./correlation-inspector";

describe("Wave 8 modules (0042/071-080, 0043/071-080, 0043/161-170)", () => {
  it("0042/071-080: builds cohort matrix, separates unobserved null from 0, suppresses small cohorts, exports PII-free CSV", () => {
    const res = computeCustomerCohorts(
      [
        { customerId: "c1", month: "2026-01" },
        { customerId: "c1", month: "2026-01" }, // dedup same month
        { customerId: "c1", month: "2026-02" },
        { customerId: "c1", month: "2026-04" }, // reactivated
        { customerId: "c2", month: "2026-01" },
        { customerId: "c3", month: "2026-04" },
      ],
      { maxObservedMonth: "2026-04", minCohortSize: 2 },
    );
    const jan = res.rows.find(r => r.cohortMonth === "2026-01");
    expect(jan?.initialSize).toBe(2);
    expect(jan?.offsets).toEqual([2, 1, 0, 1]);
    expect(jan?.m1RetentionRate).toBe(0.5);
    const apr = res.rows.find(r => r.cohortMonth === "2026-04");
    expect(apr?.suppressed).toBe(true);
    expect(apr?.offsets[1]).toBeNull();
    expect(res.reactivatedCustomerCount).toBe(1);
    const csv = res.toCsv();
    expect(csv).not.toContain("c1");
    expect(csv).toContain("<2");
  });

  it("0043/071-080: diffs two sheet structures without cell values", () => {
    const diff = compareSheetStructures(
      { name: "Q1", headerDepth: 1, columns: [{ name: "A", type: "number" }, { name: "B", type: "text" }] },
      { name: "Q2", headerDepth: 2, columns: [{ name: "B", type: "text", hidden: true }, { name: "A", type: "text", scale: "1000" }] },
    );
    expect(diff.headerDepthChanged).toBe(true);
    expect(diff.movedCount).toBe(2);
    expect(diff.addedColumns).toEqual([]);
    expect(diff.removedColumns).toEqual([]);
    expect(diff.typeChanges).toEqual([{ name: "A", from: "number", to: "text" }]);
    expect(diff.newlyHiddenColumns).toEqual(["B"]);
    expect(diff.scaleChanges).toEqual([{ name: "A", from: "1", to: "1000" }]);
    expect(diff.containsCellValues).toBe(false);
  });

  it("0043/161-170: computes Pearson & Spearman on complete pairs and returns null for constant columns", () => {
    const corr = inspectCorrelation([1, 2, 3, null, 4], [10, 20, 30, 99, 40]);
    expect(corr.validPairs).toBe(4);
    expect(corr.droppedPairs).toBe(1);
    expect(corr.pearson).toBe(1);
    expect(corr.spearman).toBe(1);
    expect(corr.smallSampleWarning).toBe(true);
    expect(corr.caveat).toBe("correlation-not-causation");

    const constant = inspectCorrelation([5, 5, 5], [1, 2, 3]);
    expect(constant.pearson).toBeNull();
    expect(constant.spearman).toBeNull();
  });
});
