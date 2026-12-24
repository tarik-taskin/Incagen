import { describe, expect, it } from "vitest";
import { inspectCrossTableJoin } from "./cross-table-join";
import { computeSalesFunnel } from "./sales-funnel";
import { inspectExcelFormulaRecord } from "./excel-formula-inspector";

describe("Wave 7 modules (0041/151-160, 0042/061-070, 0043/061-070)", () => {
  it("0041/151-160: locks totals on many-to-many joins and detects leading-zero loss", () => {
    const m2m = inspectCrossTableJoin(["A", "A", "B"], ["A", "A", "C"]);
    expect(m2m.cardinality).toBe("many-to-many");
    expect(m2m.totalsLocked).toBe(true);
    expect(m2m.leftOnlyKeys).toEqual(["B"]);
    expect(m2m.rightOnlyKeys).toEqual(["C"]);

    const zeroRisk = inspectCrossTableJoin(["00123"], [123]);
    expect(zeroRisk.leadingZeroLossRisk).toBe(true);
    expect(zeroRisk.typeMismatch).toBe(true);
    expect(zeroRisk.totalsLocked).toBe(true);
  });

  it("0042/061-070: computes 4-stage funnel, excludes reversed dates, and reports median duration", () => {
    const res = computeSalesFunnel(
      [
        { entityId: "u1", stage: "Lead", timestampMs: 100 },
        { entityId: "u1", stage: "Lead", timestampMs: 150 },
        { entityId: "u1", stage: "Demo", timestampMs: 200 },
        { entityId: "u1", stage: "Offer", timestampMs: 300 },
        { entityId: "u1", stage: "Won", timestampMs: 500 },
        { entityId: "u2", stage: "Lead", timestampMs: 500 },
        { entityId: "u2", stage: "Won", timestampMs: 200 }, // reversed
        { entityId: "u3", stage: "Lead", timestampMs: 100 },
        { entityId: "u3", stage: "Offer", timestampMs: 200 }, // skipped Demo
      ],
      ["Lead", "Demo", "Offer", "Won"],
    );
    expect(res.reversedDateEntities).toEqual(["u2"]);
    expect(res.skippedStageEntities).toEqual(["u3"]);
    expect(res.countsByStage).toEqual({ Lead: 2, Demo: 1, Offer: 2, Won: 1 });
    expect(res.endToEndCompletionRate).toBe(0.5);
    expect(res.medianConversionMs).toBe(400);
  });

  it("0043/061-070: inspects Excel formula records without network calls", () => {
    const ext = inspectExcelFormulaRecord({ address: "B2", formula: "=[dis.xlsx]Sayfa1!A1*1.2", cachedResult: null });
    expect(ext.hasExternalLink).toBe(true);
    expect(ext.hasCrossSheetRef).toBe(true);
    expect(ext.hasHardcodedConstant).toBe(true);
    expect(ext.cacheWarning).toBe(true);
    expect(ext.networkFetchPerformed).toBe(false);
  });
});
