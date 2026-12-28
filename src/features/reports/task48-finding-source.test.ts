import { describe, expect, it } from "vitest";
import {
  auditFindingEvidenceLinks,
  disambiguateSourceLabels,
  pushRecentSourceTrail,
  summarizeReportEvidenceCoverage,
  validatePhysicalRowJump,
} from "./task48-finding-source";

describe("task48-finding-source (0048/101-200)", () => {
  it("validates physical row jumps strictly (rejecting scientific notation, zero, and missing rows)", () => {
    expect(validatePhysicalRowJump("1e2", [1, 2, 100])).toEqual({ ok: false, reason: "invalid-row-format", targetRow: null });
    expect(validatePhysicalRowJump("0", [0, 1, 2])).toEqual({ ok: false, reason: "invalid-row-format", targetRow: null });
    expect(validatePhysicalRowJump("9", [2, 3, 4])).toEqual({ ok: false, reason: "row-not-found", targetRow: null });
    expect(validatePhysicalRowJump("3", [2, 3, 4])).toEqual({ ok: true, reason: null, targetRow: 3 });
  });

  it("maintains deduplicated recent source trail with max size", () => {
    const t1 = pushRecentSourceTrail([], { sourceId: "s1", label: "a.csv", row: 2, openedAt: 1 }, 2);
    const t2 = pushRecentSourceTrail(t1, { sourceId: "s2", label: "b.csv", row: 4, openedAt: 2 }, 2);
    const t3 = pushRecentSourceTrail(t2, { sourceId: "s1", label: "a.csv", row: 2, openedAt: 3 }, 2);
    expect(t3.map(e => e.sourceId)).toEqual(["s1", "s2"]);
    expect(t3[0].openedAt).toBe(3);
  });

  it("detects missing sources and sha mismatches in evidence links", () => {
    const audit = auditFindingEvidenceLinks(
      [
        { sourceId: "s1", sha256: "aaa", chunkId: "c1" },
        { sourceId: "s2", sha256: "bad", chunkId: "c2" },
        { sourceId: "s3", sha256: "ccc", chunkId: "c3" },
      ],
      [{ sourceId: "s1", sha256: "aaa" }, { sourceId: "s2", sha256: "bbb" }],
    );
    expect(audit.allValid).toBe(false);
    expect(audit.matched).toHaveLength(1);
    expect(audit.broken.map(b => b.reason)).toEqual(["sha-mismatch", "missing-source"]);
  });

  it("computes real source coverage and disambiguates duplicate filenames", () => {
    const cov = summarizeReportEvidenceCoverage(
      [{ id: "f1", evidence: [{ sourceId: "s1", sha256: "a", chunkId: "c1" }] }, { id: "f2", evidence: [] }],
      ["s1", "s2"],
    );
    expect(cov.coveragePct).toBe(50);
    expect(cov.ungroundedFindings).toBe(1);
    expect(cov.unusedSources).toEqual(["s2"]);

    const labels = disambiguateSourceLabels([
      { sourceId: "1", fileName: "rapor.csv" },
      { sourceId: "2", fileName: "rapor.csv", sheet: "Şubat" },
      { sourceId: "3", fileName: "ozet.csv" },
    ]);
    expect(labels.map(l => l.displayLabel)).toEqual(["rapor.csv (#1)", "rapor.csv (#2) · Şubat", "ozet.csv"]);
  });
});
