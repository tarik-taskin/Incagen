// TASK-0050/P0-1, P0-3 & 0001-4800: Sepet arama/filtre/odak sıfırlaması, derinleştirilmiş 0048/0049 kontrolleri
// ve tüm yeni TASK-0050 modüllerinin gerçek girdilerle kabul testleri.
import { useState } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { SelectedFileList } from "../../components/upload/selected-file-list";
import type { PreparedFile } from "../files/file-rules";
import { setLocale } from "../../i18n/runtime";
import {
  adviseGroupColumn,
  adviseMeasureColumn,
  buildPreRunScopePreview,
  buildWorkbookNavigator,
  detectDuplicateRecords,
  evaluateBlankPolicy,
  evaluateSelectionImpact,
  inferColumnSemanticType,
  inspectCsvReadability,
  inspectFileEligibility,
  interpretCalendarValue,
  parseStrictCurrency,
  parseStrictRatio,
  resolveFilenameConflicts,
  suggestHeaderRepair,
  validateResumeCheckpoint,
} from "../files/task50-intake-parsing";
import {
  auditCitationConsistency,
  buildFindingInspectionState,
  buildPreAnalysisConfirmation,
  buildWarningCenter,
  comparePeriodsSafely,
  composeExecutiveSummary,
  explainMetricCalculation,
  preparePrintReadModel,
  resolveActiveAnalysisPhase,
  searchSourceAnchors,
  sortReportRowsStably,
  summarizeDistribution,
} from "./task50-analysis-reporting";
import {
  checkMobileTaskPath,
  checkReadabilityMetrics,
  classifyRetentionSchedule,
  decodeArchiveRoundTrip,
  encodeArchiveRoundTrip,
  evaluateInviteGate,
  evaluatePersonalQuota,
  evaluateProjectQuota,
  pickNeighborAfterDelete,
  planReconnectRetry,
  preflightDeletionBatch,
  reconcileCrossTabEvent,
  reconcileLocalSummary,
  resolveActionableError,
  resolveKeyboardRoute,
  validateLocaleSwitch,
} from "./task50-archive-resilience";
import { buildLocalExportManifest, scrubLocalSensitiveFields, verifyLocalPatchCycle } from "./task50-local-experiments";
import { computeFilteredCartView, groupUnreadableFiles } from "../files/task49-intake-prep";
import { formatSourceCoordinate, summarizeArchiveCollectionsAndRetention } from "./task49-report-archive";

function makePrepared(id: string, name: string, category: PreparedFile["category"], size = 128): PreparedFile {
  const bytes = new Uint8Array(Math.max(1, size));
  return { id, file: new File([bytes], name), category };
}

function StatefulCart({ initial }: { initial: PreparedFile[] }) {
  const [files, setFiles] = useState(initial);
  return (
    <div>
      <button type="button" onClick={() => setFiles(cur => [...cur, makePrepared("d4", "D.csv", "Tablo")])}>
        Add D.csv
      </button>
      <SelectedFileList
        files={files}
        limit={10}
        onClear={() => setFiles([])}
        onRemove={id => setFiles(cur => cur.filter(item => item.id !== id))}
      />
    </div>
  );
}

afterEach(() => {
  cleanup();
  act(() => setLocale("tr"));
});

describe("TASK-0050 P0-1 SelectedFileList search/filter/focus", () => {
  it("clears hidden search query when removing drops files from 3 to 2, keeps both PDFs visible, and moves focus off BODY", async () => {
    const user = userEvent.setup({ delay: null });
    render(
      <StatefulCart
        initial={[
          makePrepared("a", "A.csv", "Tablo"),
          makePrepared("b", "B.pdf", "Belge"),
          makePrepared("c", "C.pdf", "Belge"),
        ]}
      />,
    );

    const search = screen.getByTestId("file-name-filter");
    await user.type(search, "A.csv");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Tümünü temizle \(3\)/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "A.csv dosyasını kaldır" }));
    expect(screen.queryByTestId("file-name-filter")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("B.pdf")).toBeInTheDocument();
    expect(screen.getByText("C.pdf")).toBeInTheDocument();

    await waitFor(() => expect(document.activeElement?.tagName).toBe("BUTTON"));
    expect(document.activeElement).not.toBe(document.body);
  });

  it("resets tabular tab filter permanently after removing last CSV so adding another CSV later does not hide PDFs", async () => {
    const user = userEvent.setup({ delay: null });
    render(
      <StatefulCart
        initial={[
          makePrepared("a", "A.csv", "Tablo"),
          makePrepared("b", "B.pdf", "Belge"),
        ]}
      />,
    );

    await user.click(screen.getByTestId("file-filter-tabular"));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "A.csv dosyasını kaldır" }));
    expect(screen.getByText("B.pdf")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add D.csv" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("B.pdf")).toBeInTheDocument();
    expect(screen.getByText("D.csv")).toBeInTheDocument();
  });

  it("uses active locale for case-insensitive search and sort (en vs tr)", () => {
    const items = [
      { id: "1", fileName: "Istanbul.csv", sizeBytes: 10, ext: "csv", category: "Tablo" as const, accepted: true, tabularCandidate: true },
      { id: "2", fileName: "alpha.csv", sizeBytes: 10, ext: "csv", category: "Tablo" as const, accepted: true, tabularCandidate: true },
    ];
    expect(computeFilteredCartView(items, { tab: "all", query: "istan", locale: "en" }).visibleCount).toBe(1);
    expect(computeFilteredCartView(items, { tab: "all", query: "istan", locale: "tr" }).visibleCount).toBe(0);
  });
});

describe("TASK-0050 intake/parsing (0001-0100, 0301-1800)", () => {
  it("covers selection impact, conflicts, resume checkpoint, eligibility, CSV, workbook, headers, types, currency, ratio, calendar, blanks, duplicates, measure/group advice, and scope preview", () => {
    const base = [
      { id: "1", fileName: "A.csv", sizeBytes: 100, accepted: true, tabularCandidate: true, sha256: "h1" },
      { id: "2", fileName: "B.pdf", sizeBytes: 200, accepted: true, tabularCandidate: false, sha256: "h2" },
      { id: "3", fileName: "a.csv", sizeBytes: 300, accepted: true, tabularCandidate: true, sha256: "h1" },
    ];
    const impact = evaluateSelectionImpact(base, base.slice(1), true, "tabular");
    expect(impact.removedIds).toEqual(["1"]);
    expect(impact.shouldResetSearch).toBe(true);
    expect(impact.byteDelta).toBe(-100);

    const conflicts = resolveFilenameConflicts(base);
    expect(conflicts.hasConflict).toBe(true);
    expect(conflicts.nameCollisions).toEqual([["1", "3"]]);
    expect(conflicts.duplicateContents).toEqual([["1", "3"]]);

    expect(validateResumeCheckpoint({ uploadedBytes: 50, totalBytes: 100, expectedSha256: "abc", observedSha256: "abc" })).toMatchObject({ resumable: true, progressPct: 50 });
    expect(validateResumeCheckpoint({ uploadedBytes: 50, totalBytes: 100, expectedSha256: "abc", observedSha256: "xyz" }).reason).toBe("hash-mismatch");

    expect(inspectFileEligibility({ fileName: "ok.csv", sizeBytes: 10, maxBytes: 100, allowedExts: ["csv"] }).eligible).toBe(true);
    expect(inspectFileEligibility({ fileName: "bad.exe", sizeBytes: 10, maxBytes: 100, allowedExts: ["csv"] }).reason).toBe("unsupported-extension");
    expect(inspectFileEligibility({ fileName: "empty.csv", sizeBytes: 0, maxBytes: 100, allowedExts: ["csv"] }).reason).toBe("empty-file");

    expect(inspectCsvReadability("\uFEFFa;b\n1;2")).toMatchObject({ hasBom: true, delimiter: ";", readable: true, rowCount: 2 });
    expect(inspectCsvReadability("a,b\n\"unclosed")).toMatchObject({ unclosedQuote: true, readable: false });

    const nav = buildWorkbookNavigator([
      { name: "Empty", index: 0, rows: 0 },
      { name: "Hidden", index: 1, rows: 5, hidden: true },
      { name: "Sales", index: 2, rows: 20 },
    ]);
    expect(nav.defaultSheet).toBe("Sales");
    expect(nav.emptyNames).toEqual(["Empty"]);
    expect(nav.hiddenNames).toEqual(["Hidden"]);

    expect(suggestHeaderRepair([" ", "Tutar", "tutar"])).toMatchObject({ repaired: ["Sütun 1", "Tutar", "tutar (2)"], hasDuplicates: true });
    expect(inferColumnSemanticType(["001", "002"])).toBe("id");
    expect(inferColumnSemanticType(["2026-01-01", "2026-02-01"])).toBe("date");
    expect(inferColumnSemanticType(["12,5", "40"])).toBe("number");

    expect(parseStrictCurrency("1.234,50 TL")).toMatchObject({ ok: true, value: 1234.5, currency: "TRY" });
    expect(parseStrictCurrency("invalid")).toMatchObject({ ok: false, value: null });
    expect(parseStrictRatio("12,5%")).toMatchObject({ ok: true, fraction: 0.125, displayPct: 12.5 });
    expect(parseStrictRatio("1/0")).toMatchObject({ ok: false, fraction: null });

    expect(interpretCalendarValue("2024-02-29")).toMatchObject({ valid: true, quarter: "2024-Q1" });
    expect(interpretCalendarValue("2025-02-29").valid).toBe(false);
    expect(evaluateBlankPolicy([null, "", 0, "0", 10])).toMatchObject({ empty: 2, zero: 2, nonEmpty: 3, missingPct: 40 });
    expect(detectDuplicateRecords([{ id: "1" }, { id: "1" }, { id: "2" }], ["id"]).duplicateRowCount).toBe(1);

    expect(adviseMeasureColumn([{ name: "id", values: [1, 2] }, { name: "Tutar", values: [10, 20] }]).candidates.map(c => c.name)).toEqual(["Tutar"]);
    expect(adviseGroupColumn([{ name: "Bölge", values: ["A", "B", "A"] }])[0].recommended).toBe(true);
    expect(buildPreRunScopePreview({ sourceCount: 2, includedRows: 100, excludedEmptyRows: 3, unit: "TRY", groupCount: 4 }).ready).toBe(true);
  });
});

describe("TASK-0050 analysis/reporting, archive/resilience, local-experiments, and 0048/0049 deep checks", () => {
  it("covers analysis reporting (1801-3000) and source coordinates (0048/143)", () => {
    expect(buildPreAnalysisConfirmation({ fileCount: 1, hasTitle: true, hasBusiness: true, hasObjective: true, hasConflict: false }).ready).toBe(true);
    expect(resolveActiveAnalysisPhase({ status: "running", elapsedMs: 5000, timeoutMs: 2000 }).canRecheckReadOnly).toBe(true);
    expect(composeExecutiveSummary({ sourceCount: 1, rowCount: 10, metrics: [{ label: "Net", value: 90, unit: "TRY" }, { label: "Boş", value: null, unit: "TRY" }], findingCount: 2 }).missingMetricCount).toBe(1);

    const inspect = buildFindingInspectionState({ findingId: "f1", anchor: { sourceId: "s1", row: 4, sheet: "Q1" }, availableSourceIds: ["s1"] });
    expect(inspect).toMatchObject({ sourceAvailable: true, targetRow: 4, returnFocusFindingId: "f1" });
    expect(formatSourceCoordinate({ sheet: "Q1", row: 4, colLetter: "B" })).toEqual({ valid: true, label: "Q1!B4" });
    expect(formatSourceCoordinate({ row: 0 }).valid).toBe(false);

    expect(explainMetricCalculation({ aggregation: "sum", includedRows: 9, excludedRows: 1, unit: "TRY", value: 90 }).explanationKey).toBe("agg.sum");
    expect(comparePeriodsSafely(-10, 10)).toMatchObject({ status: "negative-base", pct: null, diff: 20 });
    expect(comparePeriodsSafely(0, 10)).toMatchObject({ status: "zero-base", pct: null, diff: 10 });
    expect(comparePeriodsSafely(50, 75)).toMatchObject({ status: "comparable", pct: 50, diff: 25 });
    expect(summarizeDistribution([10, 20, 30, 40])).toMatchObject({ min: 10, median: 25, mean: 25, max: 40 });
    expect(sortReportRowsStably([{ v: null }, { v: 20 }, { v: 10 }], r => r.v, "asc").map(r => r.v)).toEqual([10, 20, null]);
    expect(searchSourceAnchors([{ row: 1, text: "Alpha" }, { row: 2, text: "Beta" }], "beta").map(r => r.row)).toEqual([2]);
    expect(auditCitationConsistency([{ id: "f1", sourceIds: ["missing"] }], ["s1"]).brokenFindingIds).toEqual(["f1"]);
    expect(buildWarningCenter([{ code: "LOW", severity: "low", message: "l" }, { code: "HI", severity: "high", message: "h" }, { code: "HI", severity: "high", message: "h" }]).items[0]).toMatchObject({ code: "HI", count: 2 });
    expect(preparePrintReadModel({ title: "Rapor", isStale: true, sectionCount: 3, sourceCount: 1 })).toMatchObject({ canPrint: false, reason: "stale-artifact" });
  });

  it("covers archive/resilience (0201-0300, 3001-4500), local experiments (4501-4800), and 0048/0049 deep checks", () => {
    const encoded = encodeArchiveRoundTrip({ lastOpenedId: "a2", query: "satış", status: "completed", scrollY: 120 });
    expect(decodeArchiveRoundTrip(encoded)).toEqual({ lastOpenedId: "a2", query: "satış", status: "completed", scrollY: 120 });
    expect(decodeArchiveRoundTrip("{broken")).toBeNull();
    expect(pickNeighborAfterDelete(["a1", "a2", "a3"], "a2")).toBe("a3");
    expect(pickNeighborAfterDelete(["a1", "a2"], "a2")).toBe("a1");

    expect(classifyRetentionSchedule(1000 + 2 * 86_400_000, 1000).bucket).toBe("expiring-soon");
    expect(preflightDeletionBatch([{ id: "a1" }, { id: "a1" }, { id: "a2", deleting: true }])).toEqual({ allowedIds: ["a1"], blockedIds: ["a2"], canProceed: false });
    expect(evaluatePersonalQuota(2, 2).exhausted).toBe(true);
    expect(evaluateProjectQuota(12, 12).blocked).toBe(true);
    expect(evaluateInviteGate({ invited: false, signedIn: true, hasCompletedReport: true })).toMatchObject({ canStartNewAnalysis: false, canReadExistingReport: true });
    expect(reconcileCrossTabEvent(3, 2).apply).toBe(false);
    expect(planReconnectRetry(1, 4, 1000)).toEqual({ retry: true, delayMs: 2000 });
    expect(resolveActionableError("functions/unavailable")).toMatchObject({ retryable: true, action: "reload" });
    expect(validateLocaleSwitch("ar")).toEqual({ locale: "ar", dir: "rtl", valid: true });
    expect(checkMobileTaskPath({ viewportWidth: 320, scrollWidth: 320, minTargetHeight: 32 }).passed).toBe(true);
    expect(checkReadabilityMetrics(4.6).passesAA).toBe(true);
    expect(resolveKeyboardRoute(0, 3, "ArrowUp")).toBe(2);
    expect(reconcileLocalSummary(90, [30, 60]).reconciled).toBe(true);

    expect(verifyLocalPatchCycle(["a", "b"], ["x", "b"], ["a", "b"])).toEqual({ restoredExact: true, changedCount: 1, ok: true });
    expect(buildLocalExportManifest({ files: ["cleaned-table.json"], sourceStale: false, rowCount: 2 }).exportAllowed).toBe(true);
    expect(scrubLocalSensitiveFields("from secret.csv", ["secret.csv"])).toEqual({ clean: "from [redacted]", scrubbedCount: 1, leaked: false });

    const groups = groupUnreadableFiles([
      { id: "1", fileName: "ok.csv", sizeBytes: 10, ext: "csv", category: "Tablo", accepted: true, tabularCandidate: true },
      { id: "2", fileName: "bad.exe", sizeBytes: 0, ext: "exe", category: "Belge", accepted: false, tabularCandidate: false, rejectionReason: "unsupported" },
    ]);
    expect(groups.canContinueWithValid).toBe(true);
    expect(groups.excludedIds).toEqual(["2"]);

    const archive = summarizeArchiveCollectionsAndRetention(
      [{ id: "r1", ownerUid: "u1", collection: "q1", createdAt: 100, betaExpiresAt: 100 + 3 * 86_400_000, sourceSha256: "h" }],
      "u1",
      100,
    );
    expect(archive).toMatchObject({ totalOwned: 1, latestId: "r1", expiringWithin7Days: 1 });
  });
});
