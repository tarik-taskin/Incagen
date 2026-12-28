import { describe, expect, it } from "vitest";
import {
  applyReadingDensity,
  auditExportBundle,
  buildBatchPeriodExport,
  buildMetricConfidence,
  buildSourceFootnoteAppendix,
  buildVarianceTree,
  createComparisonBasket,
  createExceptionTracker,
  createLocalTemplateLibrary,
  createReportVersionStore,
  createReviewActivityLog,
  evaluateMetricTargets,
  exportWorkspaceRecipe,
  measureRepeatedFieldUpdates,
  nextGridCell,
  prepareSafeDownload,
  restoreWorkspaceRecipe,
} from "./task47-review-ops";

describe("TASK-0047/301-470 review, backup, export audit, accessibility & load", () => {
  it("301-400: tracks recurring exceptions, reconciles variance tree, evaluates opposite targets, hides private notes/templates/footnotes", () => {
    const tr = createExceptionTracker();
    tr.record("D1", "2026-01", "2026-01-10", "gap");
    tr.record("D1", "2026-02", "2026-02-05", "gap");
    expect(tr.count()).toBe(1);

    const vt = buildVarianceTree(20, [{ id: "w", label: "Web", amount: 30, count: 1 }, { id: "m", label: "Store", amount: -50, count: 1 }]);
    expect(vt.reconciles).toBe(true);
    expect(vt.branches.at(-1)?.id).toBe("unexplained");
    expect(vt.branches.at(-1)?.amount).toBe(40);

    const basket = createComparisonBasket();
    basket.add({ id: "a", label: "A", value: 10, denominator: 100, unit: "%", definitionHash: "h1", sourceCount: 1 });
    basket.add({ id: "b", label: "B", value: 10, denominator: 50, unit: "%", definitionHash: "h2", sourceCount: 2 });
    expect(basket.comparePair("a", "b")).toMatchObject({ definitionChanged: true, denominatorDiff: true });

    const tg = evaluateMetricTargets([
      { id: "rev", actual: 110, target: 100, direction: "higher" },
      { id: "cost", actual: 90, target: 100, direction: "lower" },
      { id: "zero", actual: 5, target: 0, direction: "higher" },
    ]);
    expect(tg[0].met).toBe(true);
    expect(tg[1].met).toBe(true);
    expect(tg[2].pctOfTarget).toBeNull();

    const conf = buildMetricConfidence([{ id: "bad", value: 10, denominatorMissing: true }, { id: "ok", value: 20 }]);
    expect(conf[0].id).toBe("ok");

    expect(applyReadingDensity([{ id: "1", impact: 100 }, { id: "2", impact: 50 }, { id: "3", impact: 20 }, { id: "4", impact: 5 }], "summary", 2).hiddenCount).toBe(2);

    const log = createReviewActivityLog("w1");
    log.log("note", "2026-01-01T10:00:00Z", "secret", { isPrivateNote: true });
    log.log("download", "2026-01-01T10:00:01Z", "pdf", { canceled: true });
    expect(log.listAfter("2026-01-01")[0].detail).toBe("[redacted]");
    expect(log.successfulDownloads()).toBe(0);

    const vs = createReportVersionStore();
    vs.save({ id: "v1", label: "Init", metrics: { rev: 100 } });
    vs.save({ id: "v2", label: "Rev", parentId: "v1", metrics: { rev: 120 } });
    expect(vs.diff("v1", "v2")).toEqual(["rev"]);

    const tpl = createLocalTemplateLibrary().extractTemplate({ sections: ["S1"], requiredMetrics: ["m1"], customerName: "SECRET_CO" });
    expect(JSON.stringify(tpl)).not.toContain("SECRET_CO");

    const fn = buildSourceFootnoteAppendix([{ text: "Line 1", sourceAlias: "Src A", quote: "abc", privateAppendix: false }]);
    expect(fn.lines[0]).toBe("Line 1 [1]");
  });

  it("401-470: verifies recipe backup, download guards, batch sums, bundle audit, RTL arrows, and 100 updates", () => {
    const rec = exportWorkspaceRecipe({ version: 1, mappings: { col: "Tutar" }, requiredSources: ["s1"] });
    expect(restoreWorkspaceRecipe(rec, 1, ["s1"]).ok).toBe(true);
    expect(restoreWorkspaceRecipe(rec, 1, []).readOnly).toBe(true);

    expect(prepareSafeDownload("out.json", "", []).allowed).toBe(false);
    expect(prepareSafeDownload("out.json", "{}", ["out.json"]).fileName).toBe("out-2.json");

    const batch = buildBatchPeriodExport([{ period: "2026-01", total: 10 }, { period: "2026-02", total: 20 }, { period: "2026-03", total: 30 }]);
    expect(batch.sumTotal).toBe(60);

    const badAudit = auditExportBundle(["a.json"], [{ name: "a.json", content: "SYNTH_PRIVATE.csv https://x.test" }], ["SYNTH_PRIVATE.csv"]);
    expect(badAudit.ok).toBe(false);
    expect(badAudit.externalLinks).toEqual(["a.json"]);
    expect(badAudit.leakedMarkers).toEqual(["a.json:SYNTH_PRIVATE.csv"]);

    expect(nextGridCell({ row: 0, col: 1 }, "ArrowRight", { rows: 3, cols: 3, rtl: true }).col).toBe(0);
    expect(nextGridCell({ row: 0, col: 0 }, "Escape", { rows: 3, cols: 3 }).action).toBe("cancel-return-focus");
    expect(measureRepeatedFieldUpdates(100).finalValue).toBe(100);
  });
});
