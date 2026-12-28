// TASK-0047/C6 & TASK-0048/D4: Eski 0040 açıklarının arayüz, rapor kimliği, dönem farkı, RTL ve gerçek modal odak dönüşü kapanışı.
import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { getLocale, setLocale } from "../../i18n/runtime";
import { SourceDialog } from "./source-dialog";
import {
  analysisResultRequestKey,
  classifyResultLoadError,
  inspectArtifactIdentity,
  resetAnalysisResultLoader,
  verifyArtifactIdentity,
} from "./analysis-result-loader";
import { diffFullTableAudits, mergeServerAuditGroups } from "./audit-fix-list";
import { compareReportGroups } from "./group-compare";
import { comparePeriodTables } from "./local-period-comparison";
import { searchReportFindings } from "./report-search";
import { diffScopeForReuse } from "./scope-reuse";

afterEach(() => {
  cleanup();
  resetAnalysisResultLoader();
  setLocale("tr");
});

describe("TASK-0040 UI & report helper closure checks", () => {
  it("0040/051-054: separates legacy v1 from missing identity, rejects digest mismatch, and isolates late error keys", () => {
    expect(inspectArtifactIdentity(undefined, { requireIdentity: false })).toBe("legacy-unverified");
    expect(inspectArtifactIdentity(undefined, { requireIdentity: true })).toBe("missing-identity");
    expect(verifyArtifactIdentity({ attemptId: "att-1", artifactSha256: "a".repeat(64), preparationAttempt: "prep-1" }, { attemptId: "att-1", artifactSha256: "b".repeat(64) })).toBe(false);

    const kOld = analysisResultRequestKey("u1", "a1", "att-old", "a".repeat(64), "s-1", "p-1");
    const kNew = analysisResultRequestKey("u1", "a1", "att-new", "b".repeat(64), "s-1", "p-2");
    expect(kOld).not.toBe(kNew);
    expect(classifyResultLoadError({ code: "functions/not-found" })).toBe("not-found");
    expect(classifyResultLoadError({ code: "functions/permission-denied" })).toBe("unauthorized");
    expect(classifyResultLoadError({ code: "functions/unavailable" })).toBe("recoverable");
  });

  it("0040/109-120: diffs server totals (not clipped 50 list) and refuses exact delta on incomplete scans", () => {
    const prev = { unscannedRows: 0, countsByCode: { "invalid-measure": 501 }, issues: [{ code: "invalid-measure", row: 2 }] };
    const next = { unscannedRows: 0, countsByCode: { "invalid-measure": 51 }, issues: [{ code: "invalid-measure", row: 2 }] };
    expect(diffFullTableAudits(prev, next)).toMatchObject({ mode: "server-totals", deltaTotal: -450 });
    expect(diffFullTableAudits({ ...prev, unscannedRows: 10 }, next).mode).toBe("incomplete-scan");

    const groups = mergeServerAuditGroups({ "invalid-measure": 501, "blank-measure": 12 }, [{ code: "invalid-measure", row: 2 }]);
    expect(groups.find(g => g.code === "blank-measure")?.count).toBe(12);
  });

  it("0040/136-140: detects reversed measure/group columns on Jan -> Feb reuse and requires confirmation", () => {
    const diff = diffScopeForReuse(
      { sheet: "Ocak", measureName: "Tutar", groupName: "Kanal", aggregation: "sum", numberFormat: "tr", unit: "TRY" },
      { sourceId: "feb", fileName: "subat.csv", sheet: null, columns: ["Kanal", "Tutar"], rows: 4 },
      { measureIndex: 0, groupIndex: 1 },
    );
    expect(diff.requiresConfirmation).toBe(true);
    expect(diff.sheetClearedForCsv).toBe(true);
    expect(diff.measure.columnIndex).toBe(1);
    expect(diff.group.columnIndex).toBe(0);
  });

  it("0040/148,156-160: combines source/kind/text report search and compares groups safely (125 vs 90 = 35, equal, zero/negative base)", () => {
    const res = {
      findings: [
        { id: "f1", title: "Web artışı", kind: "observation" as const, statements: [{ text: "Web 125", metricIds: ["m1"], evidence: [{ sourceId: "s1", sha256: "a".repeat(64), chunkId: "c1", locator: { rowStart: 2, rowEnd: 2 } }] }] },
        { id: "f2", title: "Mağaza yorumu", kind: "interpretation" as const, statements: [{ text: "Mağaza 90", metricIds: ["m2"], evidence: [{ sourceId: "s2", sha256: "b".repeat(64), chunkId: "c2", locator: { rowStart: 2, rowEnd: 2 } }] }] },
      ],
      metrics: [
        { id: "m1", label: "Web", unit: "TRY", method: "sum", status: "available" as const, value: 125, evidence: [{ sourceId: "s1", sha256: "a".repeat(64), chunkId: "c1", locator: { rowStart: 2, rowEnd: 2 } }] },
        { id: "m2", label: "Mağaza", unit: "TRY", method: "sum", status: "available" as const, value: 90, evidence: [{ sourceId: "s2", sha256: "b".repeat(64), chunkId: "c2", locator: { rowStart: 2, rowEnd: 2 } }] },
      ],
    };
    const srcs = [{ sourceId: "s1", fileName: "web.csv" }, { sourceId: "s2", fileName: "magaza.csv" }];
    expect(searchReportFindings(res, srcs, { query: "web", kind: "observation", sourceName: "web.csv" }).map(f => f.id)).toEqual(["f1"]);
    expect(searchReportFindings(res, srcs, { query: "web", kind: "interpretation", sourceName: "web.csv" })).toEqual([]);

    expect(compareReportGroups(res.metrics[0], res.metrics[1])).toMatchObject({ status: "comparable", delta: 35 });
    expect(compareReportGroups(res.metrics[0], { ...res.metrics[1], value: 125 }).status).toBe("equal");
    expect(compareReportGroups(res.metrics[0], { ...res.metrics[1], value: 0 })).toMatchObject({ status: "zero-base", percentDiff: null });
    expect(compareReportGroups(res.metrics[0], { ...res.metrics[1], value: -10 })).toMatchObject({ status: "negative-base", percentDiff: null });
  });

  it("0040/191-200: reconciles Web +30, Store -50, Dealer +40 (150 -> 170 = +20) and hides undefined % on negative base", () => {
    const p1 = {
      sourceId: "p1", fileName: "ocak.csv", sha256: "a".repeat(64), sheet: null, columns: ["Kanal", "Tutar"], rowNumbering: "file-line" as const,
      rows: [{ row: 2, values: ["Web", "100"] }, { row: 3, values: ["Magaza", "50"] }],
    };
    const p2 = {
      sourceId: "p2", fileName: "subat.csv", sha256: "b".repeat(64), sheet: null, columns: ["Kanal", "Tutar"], rowNumbering: "file-line" as const,
      rows: [{ row: 2, values: ["Web", "130"] }, { row: 3, values: ["Bayi", "40"] }],
    };
    const cmp = comparePeriodTables(
      p1, { sourceId: "p1", sheet: null, valueColumn: 1, groupColumn: 0, numberFormat: "tr", unit: "TRY" },
      p2, { sourceId: "p2", sheet: null, valueColumn: 1, groupColumn: 0, numberFormat: "tr", unit: "TRY" },
    );
    expect(cmp.status).toBe("comparable");
    expect(cmp.first?.total).toBe(150);
    expect(cmp.second?.total).toBe(170);
    expect(cmp.delta).toBe(20);
    const byGroup = Object.fromEntries(cmp.groups.map(g => [g.group, g.contribution]));
    expect(byGroup).toEqual({ Web: 30, Magaza: -50, Bayi: 40 });
    expect(cmp.groups.reduce((s, g) => s + g.contribution, 0)).toBe(20);

    // 195: İadeli/negatif tabanda yüzde gizlenir.
    const negCmp = comparePeriodTables(
      { ...p1, rows: [{ row: 2, values: ["Web", "-100"] }] }, { sourceId: "p1", sheet: null, valueColumn: 1, groupColumn: 0, numberFormat: "tr", unit: "TRY" },
      { ...p2, rows: [{ row: 2, values: ["Web", "20"] }] }, { sourceId: "p2", sheet: null, valueColumn: 1, groupColumn: 0, numberFormat: "tr", unit: "TRY" },
    );
    expect(negCmp.percentChange).toBeNull();
  });

  it("0040/203, 205: sets RTL document direction and restores focus to triggering button after SourceDialog close", async () => {
    setLocale("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(getLocale()).toBe("ar");
    setLocale("tr");
    expect(document.documentElement.dir).toBe("ltr");

    const user = userEvent.setup({ delay: null });
    const sampleSource = {
      sourceId: "src-focus-1",
      fileName: "focus.csv",
      sha256: "a".repeat(64),
      chunks: [{
        id: "c-1",
        locator: { rowStart: 2, rowEnd: 2 },
        table: { columns: ["Belge", "Tutar"], rows: [["F1", 100]] },
      }],
    };
    const selection = {
      title: "Odak testi",
      evidence: [{ sourceId: "src-focus-1", sha256: "a".repeat(64), chunkId: "c-1", locator: { rowStart: 2, rowEnd: 2 } }],
    };

    function ModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <main>
          <button type="button" data-testid="open-source-trigger" onClick={() => setOpen(true)}>
            Kaynağı aç
          </button>
          {open && <SourceDialog selection={selection} sources={[sampleSource]} onClose={() => setOpen(false)} />}
        </main>
      );
    }

    const origShowModal = HTMLDialogElement.prototype.showModal;
    const origClose = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    try {
      render(<ModalHarness />);
      const trigger = screen.getByTestId("open-source-trigger");
      trigger.focus();
      await user.click(trigger);
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Kaynak incelemesini kapat" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);
    } finally {
      HTMLDialogElement.prototype.showModal = origShowModal;
      HTMLDialogElement.prototype.close = origClose;
    }
  });
});
