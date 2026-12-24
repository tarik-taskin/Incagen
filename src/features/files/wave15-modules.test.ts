import { describe, expect, it } from "vitest";
import { auditClaimConfidence, createEvidenceHistory, diffSavedReports, searchReportEntries } from "./wave15-evidence";
import { diffDocumentParagraphs, exploreJsonStructure, inspectPresentationSlides, parseNdjsonLines } from "./wave15-formats";
import { analyzeWebSessions, calculateShippingCharge, computeFuelEfficiency, reconcileMeterReadings, summarizeSurveyScale } from "./wave15-domains";

describe("Wave 15 modules (0041/261-300, 0042/231-290, 0043/261-320)", () => {
  it("0041/261-300: handles evidence history, decimal search, confidence audit, and zero-quota report diff", () => {
    const hist = createEvidenceHistory(3);
    hist.visit("a");
    hist.visit("a");
    hist.visit("b");
    hist.visit("c");
    hist.visit("d");
    expect(hist.state().stack).toEqual(["b", "c", "d"]);
    expect(hist.back()).toBe("c");
    expect(hist.forward()).toBe("d");

    expect(searchReportEntries([{ id: "1", text: "Toplam 12,5", value: 12.5 }], "12,5", { valueOnly: true }).matches).toEqual(["1"]);
    const audit = auditClaimConfidence([
      { id: "c1", text: "Satış arttı", kind: "commentary", hasSource: false, hasBaseline: false },
      { id: "c2", text: "X caused Y", kind: "commentary", hasSource: false },
    ]);
    expect(audit.issues.map(i => i.code)).toContain("unsupported-causation");
    expect(audit.issues.map(i => i.code)).toContain("no-baseline");

    const diff = diffSavedReports(
      [{ name: "A", value: 10, sourceId: "s1", method: "sum" }],
      [{ name: "A", value: 12, sourceId: "s1", method: "sum" }, { name: "B", value: 5, sourceId: "s2", method: "sum" }],
    );
    expect(diff).toMatchObject({ added: ["B"], valueOnlyChanged: ["A"], analysisQuotaConsumed: 0 });
  });

  it("0042/231-290: inspects slides, JSON pointers, NDJSON schema drift, and moved paragraphs", () => {
    const slides = inspectPresentationSlides([
      { number: 1, title: "A", body: "dup" },
      { number: 2, title: "B", body: "dup", hidden: true },
      { number: 3, title: "C", body: "x", imageHeavy: true },
    ]);
    expect(slides).toMatchObject({ hiddenSlideNumbers: [2], imageHeavySlideNumbers: [3], notesExcludedByDefault: true });

    const json = exploreJsonStructure({ "a.b": [1, "x"], items: [{ n: 1 }, { n: null }] });
    expect(json.arrayPaths.some(p => p.pointer === "/a.b" && p.length === 2)).toBe(true);

    const nd = parseNdjsonLines('{"a":1}\n\nbad\n{"a":2,"b":3}');
    expect(nd).toMatchObject({ validCount: 2, blankLines: [2] });
    expect(nd.invalidLines).toHaveLength(1);
    expect(nd.schemaAdditions).toEqual([{ line: 4, keys: ["b"] }]);

    const pdiff = diffDocumentParagraphs(["bir", "  iki  "], ["iki", "üç 2026"]);
    expect(pdiff.moved).toHaveLength(1);
    expect(pdiff.numericChanged).toEqual([1]);
  });

  it("0043/261-320: verifies survey double-reverse, web session transitions, volumetric shipping, meter and fuel", () => {
    const once = summarizeSurveyScale([1, 2, 4, 5, 5], 1, 5, true, 5);
    const twice = summarizeSurveyScale(once.values, 1, 5, true, 5);
    expect(twice.values).toEqual([1, 2, 4, 5, 5]);

    const web = analyzeWebSessions([
      { sessionId: "s1", path: "/a?utm=1", tsMs: 1 },
      { sessionId: "s1", path: "/b", tsMs: 2 },
      { sessionId: "s1", path: "/a", tsMs: 3 },
      { sessionId: "s2", path: "/only", tsMs: 1 },
      { sessionId: null, path: "/x", tsMs: 1 },
    ]);
    expect(web).toMatchObject({ sessionCount: 2, missingSessionCount: 1, singleEventSessions: 1, backReturns: 1, reconciles: true });

    expect(calculateShippingCharge([{ actualKg: 2 }], 5000, 10).stoppedForMissingDimensions).toBe(true);
    expect(calculateShippingCharge([{ lengthCm: 50, widthCm: 40, heightCm: 30, actualKg: 2 }], 5000, 10, 5)).toMatchObject({
      stoppedForMissingDimensions: false,
      chargeableKg: 12,
      expectedTotal: 125,
    });
    expect(reconcileMeterReadings([{ ts: "1", value: 100 }, { ts: "2", value: 150 }, { ts: "3", value: 140 }])).toMatchObject({
      totalConsumption: 50,
      reversals: ["3"],
    });
    expect(computeFuelEfficiency(0, 10).zeroDistance).toBe(true);
    expect(computeFuelEfficiency(200, 12).lPer100Km).toBe(6);
  });
});
