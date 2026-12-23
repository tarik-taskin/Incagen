import { describe, expect, it } from "vitest";
import { compareReportGroups, type GroupCompareMetric } from "./group-compare";

const metric = (id: string, value: number, unit = "TRY"): GroupCompareMetric => ({
  id,
  label: id,
  value,
  unit,
  method: "sum",
  evidence: [],
});

describe("compareReportGroups", () => {
  it("computes 125 vs 90 = 35 difference without modifying source metrics", () => {
    const res = compareReportGroups(metric("web", 125), metric("store", 90));
    expect(res.status).toBe("comparable");
    expect(res.higher?.id).toBe("web");
    expect(res.lower?.id).toBe("store");
    expect(res.delta).toBe(35);
    expect(res.percentDiff).toBe(38.89);
  });

  it("blocks same-group, unit-mismatch, and omits percent on zero-base", () => {
    expect(compareReportGroups(metric("web", 100), metric("web", 100)).status).toBe("same-group");
    expect(compareReportGroups(metric("web", 100, "TRY"), metric("store", 90, "USD")).status).toBe("unit-mismatch");
    const zero = compareReportGroups(metric("web", 100), metric("store", 0));
    expect(zero.status).toBe("zero-base");
    expect(zero.delta).toBe(100);
    expect(zero.percentDiff).toBeNull();
  });

  it("reports equal ties without declaring a winner and hides percent for negative bases", () => {
    const tie = compareReportGroups(metric("web", 100), metric("store", 100));
    expect(tie.status).toBe("equal");
    expect(tie.delta).toBe(0);
    expect(tie.percentDiff).toBe(0);

    const neg = compareReportGroups(metric("web", 50), metric("store", -25));
    expect(neg.status).toBe("negative-base");
    expect(neg.delta).toBe(75);
    expect(neg.percentDiff).toBeNull();
  });
});
