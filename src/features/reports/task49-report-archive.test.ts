import { describe, expect, it } from "vitest";
import {
  buildCleanShareSnapshot,
  buildComparisonRows,
  buildReadableReportSummary,
  decomposeMeasure,
  detectMonthlyGaps,
  formatSourceCoordinate,
  prioritizeWarningsAndReadingOrder,
  relateFindings,
  summarizeArchiveCollectionsAndRetention,
  verifyQuoteQuality,
} from "./task49-report-archive";

describe("task49-report-archive (0049/0301-0900)", () => {
  it("0301-0420: builds readable summary, validates coords, relates findings, and surfaces unexplained decomposition diff", () => {
    const summary = buildReadableReportSummary({
      title: "Q4",
      metrics: [{ id: "m1", label: "Net", value: 120, unit: "TRY", sourceId: "s1" }, { id: "m2", label: "Eksik", value: null, unit: "TRY", sourceId: "s1" }],
      findingCount: 2,
      sourceCount: 1,
    });
    expect(summary.validMetricCount).toBe(1);
    expect(summary.missingMetricCount).toBe(1);

    expect(formatSourceCoordinate({ sheet: "Ocak", colLetter: "B", row: 4 })).toEqual({ valid: true, label: "Ocak!B4" });
    expect(formatSourceCoordinate({ row: 0 }).valid).toBe(false);
    expect(relateFindings({ id: "f1", sourceIds: ["s1"], metricIds: [] }, { id: "f2", sourceIds: ["s1", "s2"], metricIds: [] }).linked).toBe(true);
    expect(decomposeMeasure(100, [{ label: "A", amount: 60 }, { label: "B", amount: 30 }]).unexplained).toBe(10);
  });

  it("0421-0510: detects monthly gaps without filling zero, flags unit mismatch, and verifies quote grounding", () => {
    const gaps = detectMonthlyGaps([{ period: "2026-01", value: 10 }, { period: "2026-03", value: null }]);
    expect(gaps.missingPeriods).toEqual(["2026-02"]);
    expect(gaps.nullPeriods).toEqual(["2026-03"]);

    const cmp = buildComparisonRows(
      [{ id: "m1", label: "A", value: 10, unit: "TRY", sourceId: "s1" }],
      [{ id: "m1", label: "A", value: 10, unit: "USD", sourceId: "s2" }],
    );
    expect(cmp[0].status).toBe("unit-mismatch");
    expect(cmp[0].delta).toBeNull();
    expect(verifyQuoteQuality("12.400 TRY", "Fatura toplamı 12.400 TRY olarak işlendi.").exactMatch).toBe(true);
  });

  it("0511-0900: orders warnings, scrubs private paths in clean share, and enforces owner isolation in retention summary", () => {
    const warn = prioritizeWarningsAndReadingOrder([
      { id: "w2", severity: "low", actionStep: "review" },
      { id: "w1", severity: "high", actionStep: "fix-header" },
    ]);
    expect(warn.nextAction).toBe("fix-header");

    const share = buildCleanShareSnapshot({
      title: "Özet",
      summary: "Dosya /Users/gizli/a.csv okundu.",
      privateNote: "Gizli not",
      localPath: "/Users/gizli/a.csv",
      metrics: [{ label: "Toplam", value: 90 }],
    });
    expect(share.summary).not.toContain("/Users/gizli/a.csv");
    expect(share.containsPrivateNote).toBe(false);

    const now = 10_000_000;
    const arch = summarizeArchiveCollectionsAndRetention([
      { id: "r1", ownerUid: "u1", collection: "Finans", createdAt: 100, betaExpiresAt: now + 3 * 86_400_000, sourceSha256: "a" },
      { id: "r2", ownerUid: "u2", collection: "Gizli", createdAt: 999, betaExpiresAt: now + 1 * 86_400_000, sourceSha256: "b" },
    ], "u1", now);
    expect(arch.totalOwned).toBe(1);
    expect(arch.expiringWithin7Days).toBe(1);
    expect(arch.latestId).toBe("r1");
  });
});
