import { describe, expect, it } from "vitest";
import {
  applyTemporaryFixLayer,
  buildCalculationTrace,
  buildOfflineReportPackage,
  buildSafeReviewRoute,
  canCloseTask,
  computeExceptionDensity,
  createReportQuestionStore,
  diffReportVersions,
} from "./task46-review-export";

describe("TASK-0046/301-400 review and offline export modules", () => {
  it("301-330: traces calculation without raw rows, excludes private questions, and avoids route cycles", () => {
    const tr = buildCalculationTrace("Net Toplam", [{ label: "Satırlar", inputCount: 10, excludedCount: 2, unitSource: "TRY" }]);
    expect(tr.containsRawRows).toBe(false);
    expect(tr.text).toContain("excl=2");

    const qs = createReportQuestionStore();
    qs.add("q1", "f1", "v1", "Public?", false);
    qs.add("q2", "f1", "v1", "Private?", true);
    qs.markSourceUpdated("v2");
    expect(qs.exportPublic()).toHaveLength(1);
    expect(qs.exportPublic()[0].stale).toBe(true);

    expect(buildSafeReviewRoute(["A", "B", "C"], { A: ["B"], B: ["C", "A"], C: ["A"] }, "A")).toEqual(["A", "B", "C"]);
  });

  it("331-370: diffs reordered sections, guards blocked task close, checks unit mismatch, and keeps source immutable", () => {
    const d = diffReportVersions(
      [{ key: "k1", text: "100", unit: "TRY" }, { key: "k2", text: "old" }],
      [{ key: "k2", text: "new" }, { key: "k1", text: "100", unit: "USD" }],
    );
    expect(d).toMatchObject({ changed: ["k2"], unitChanged: ["k1"], removed: [], added: [] });

    expect(canCloseTask("t2", [{ id: "t1", done: false }, { id: "t2", done: false, dependsOn: "t1" }]).allowed).toBe(false);
    expect(computeExceptionDensity(10, 2, 50, 200, ["TRY", "USD"]).stopped).toBe(true);

    const orig = [{ id: 1, val: 10 }];
    const fix = applyTemporaryFixLayer(orig, [{ index: 0, field: "val", value: 99 }]);
    expect(orig[0].val).toBe(10);
    expect(fix.previewRows[0].val).toBe(99);
  });

  it("381-400: builds offline package without local paths, private notes, or leaked synthetic markers", () => {
    const pkg = buildOfflineReportPackage({
      title: "Özet",
      sections: [{ id: "s1", heading: "Bölüm 1", body: "Kaynak /Users/secret/file.csv", alias: "Kaynak A", privateNote: "DO_NOT_LEAK" }],
      includePrivateNotes: false,
      syntheticMarkers: ["DO_NOT_LEAK", "/Users/secret"],
    });
    expect(pkg.hasLocalAbsolutePath).toBe(false);
    expect(pkg.leakedMarkers).toEqual([]);
    expect(pkg.hasPrivateNotes).toBe(false);
  });
});
