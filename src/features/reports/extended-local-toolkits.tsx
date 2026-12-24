// TASK-0041/221-260, 0042/191-230, 0043/201-260: Düz (sekmeli) tembel yüklenen yerel araç paneli (derin iç içe details yok).
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import {
  buildEvidenceIndex,
  computeConcentration,
  detectIqrOutliers,
  summarizeReadingQueue,
} from "../files/wave13-analytics";
import {
  buildPdfDocumentIndex,
  checkTableContinuation,
  evaluateCapacityPlan,
  linkPageFootnotes,
} from "../files/wave13-documents";
import {
  analyzeAppointments,
  analyzeSupportQueue,
  computeProjectDurations,
  evaluateWorkDeliveries,
  reconcileEventCheckIns,
} from "../files/wave14-workflows";
import { auditClaimConfidence, createEvidenceHistory, diffSavedReports, searchReportEntries } from "../files/wave15-evidence";
import { diffDocumentParagraphs, exploreJsonStructure, inspectPresentationSlides, parseNdjsonLines } from "../files/wave15-formats";
import { analyzeWebSessions, calculateShippingCharge, computeFuelEfficiency, reconcileMeterReadings, summarizeSurveyScale } from "../files/wave15-domains";
import { buildReviewPackageManifest, computeChartViewConfig, filterHistoryRecords } from "../files/wave16-review";
import { buildPivotSummary, unionTablesVertically, unpivotWideTable } from "../files/wave16-transforms";
import { compareLikeForLikeStores, evaluateForecastAccuracy, evaluatePeriodCloseChecklist } from "../files/wave16-domains";
import {
  checkDeletionPreflight,
  classifyNumericRanges,
  evaluateRentalCalendar,
  maskSensitiveColumns,
  reconcileExpenseSheet,
  reconcileMarketplacePayout,
  splitTextField,
  summarizeBulkSelection,
  summarizeQuotaStatus,
} from "../files/wave17-modules";
import {
  buildAccessibleChartSpec,
  buildSessionGlossary,
  evaluateMaintenanceAndPicking,
  inspectDocumentBlocks,
  manageEvidenceBookmarks,
  summarizeContentArchive,
  validateReviewRecipe,
} from "../files/wave18-gaps";

type CategoryKey = "outliers" | "documents" | "workflows" | "formats" | "transforms" | "controls";

interface ExtendedLocalToolkitsProps {
  table: AnalysisTable;
}

// Kullanıcı açtığında düz kategori seçiciyle IQR/Pareto, belge/kapasite ve operasyon iş akışlarını yerelde gösterir.
export default function ExtendedLocalToolkits({ table }: ExtendedLocalToolkitsProps) {
  useLocale();
  const [category, setCategory] = useState<CategoryKey>("outliers");

  const rows = (table.sampleRows ?? []).map(r => r.values);
  const numIdx = table.columns.findIndex((_, idx) => rows.some(r => String(r[idx] ?? "").trim() !== "" && Number.isFinite(Number(r[idx]))));
  const labelIdx = table.columns.findIndex((_, idx) => idx !== numIdx);

  const items = numIdx >= 0
    ? rows
        .map((r, i) => ({
          id: `R${i + 2}`,
          label: labelIdx >= 0 ? String(r[labelIdx] ?? `R${i + 2}`) : `R${i + 2}`,
          value: Number(r[numIdx]),
        }))
        .filter(x => Number.isFinite(x.value))
    : [];

  const outliers = detectIqrOutliers(items);
  const concentration = computeConcentration(items, 3);
  const queue = summarizeReadingQueue([
    { id: "F1", reviewed: true, evidenceOpened: true, requiredEvidenceCount: 1, attachedEvidenceCount: 1 },
    { id: "F2", reviewed: false, evidenceOpened: false, requiredEvidenceCount: 1, attachedEvidenceCount: 1 },
  ]);
  const evidence = buildEvidenceIndex([
    { sourceId: table.sourceId, fileName: table.fileName, page: 1, kind: "table", findingId: "F1", reachable: true },
  ]);

  const capacity = evaluateCapacityPlan(100, [
    { jobId: "J1", machine: "M1", startMin: 0, endMin: 70 },
    { jobId: "J2", machine: "M1", startMin: 50, endMin: 110 },
  ]);
  const pdfIndex = buildPdfDocumentIndex([
    { title: "Giriş", depth: 1, filePage: 1, printedLabel: "ii" },
    { title: "Özet", depth: 1, filePage: 3, printedLabel: "1" },
  ]);
  const cont = checkTableContinuation(
    { headers: table.columns, rows: rows.map(r => r.map(v => String(v ?? ""))) },
    { headers: table.columns, rows: [] },
  );
  const footnotes = linkPageFootnotes(
    [{ page: 1, symbol: "*", cellRef: "B2" }],
    [{ page: 1, symbol: "*", text: "KDV hariç", isScaleNote: true }],
  );

  const duration = computeProjectDurations({
    startMin: 0,
    endMin: 180,
    breaks: [{ startMin: 30, endMin: 60 }, { startMin: 45, endMin: 75 }],
    budgetHours: 2,
  });
  const delivery = evaluateWorkDeliveries([
    { id: "W1", originalDueDay: 5, currentDueDay: 7, completedDay: 6 },
    { id: "W2", originalDueDay: 5, currentDueDay: 5, completedDay: null },
  ]);
  const support = analyzeSupportQueue([
    { id: "T1", openedMin: 0, firstHumanReplyMin: 20, targetMin: 20 },
    { id: "T2", openedMin: 0, firstHumanReplyMin: 45, targetMin: 30, reopened: true },
  ]);
  const appointments = analyzeAppointments(
    [
      { id: "B1", room: "R1", startMin: 0, endMin: 60 },
      { id: "B2", room: "R1", startMin: 30, endMin: 90 },
    ],
    240,
  );
  const events = reconcileEventCheckIns(["u1"], [], [{ attendeeId: "u1", sessionId: "S1" }, { attendeeId: "u2", sessionId: "S1" }]);

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span>{t("Ek araçlar")}</span>
          <select
            aria-label={t("Ek araçlar")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={category}
            onChange={e => setCategory(e.target.value as CategoryKey)}
          >
            <option value="outliers">{t("Aykırı değer ve yoğunlaşma")}</option>
            <option value="documents">{t("Belge ve kapasite")}</option>
            <option value="workflows">{t("İş akışı örnekleri")}</option>
            <option value="formats">{t("Biçim ve güven denetimi")}</option>
            <option value="transforms">{t("Özet ve dönem kapanışı")}</option>
            <option value="controls">{t("Kontrol ve bölme")}</option>
          </select>
        </label>
        <span>{t("Ücretli iş")}: 0</span>
      </div>

      {category === "outliers" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>IQR Out: {outliers.lowOutliers.length + outliers.highOutliers.length}</span>
          <span>Top3: {concentration.top3SharePct !== null ? `%${concentration.top3SharePct}` : "—"}</span>
          <span>80%: {concentration.groupsTo80 ?? "—"}</span>
          <span>Queue: {queue.reviewedCount}/{queue.total}</span>
          <span>Idx: {Object.keys(evidence.byFile).length}</span>
        </div>
      )}

      {category === "documents" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("Sentetik örnek")}</span>
          <span>Overload: {capacity.overloadMinutes}dk</span>
          <span>PDF: {pdfIndex.entries.length}</span>
          <span>Cont: {cont.canMerge ? t("Evet") : t("Hayır")}</span>
          <span>FN: {footnotes.links.length}</span>
        </div>
      )}

      {category === "workflows" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("Sentetik örnek")}</span>
          <span>Dur: {duration.decimalHours}sa</span>
          <span>Open: {delivery.openCount}</span>
          <span>SLA P90: {support.p90ResponseMin ?? "—"}dk</span>
          <span>Room Δ: {appointments.roomConflicts.length}</span>
          <span>Check-in: {events.uniqueCheckIns}</span>
        </div>
      )}

      {category === "formats" && (() => {
        const hist = createEvidenceHistory(5);
        hist.visit(table.sourceId);
        const search = searchReportEntries(table.columns.map((c, i) => ({ id: `${i}`, text: c, isHeading: true })), table.columns[0] ?? "");
        const conf = auditClaimConfidence([{ id: "c1", text: "X caused Y", kind: "commentary", hasSource: false }]);
        const repDiff = diffSavedReports([{ name: "A", value: 10, sourceId: "s1", method: "sum" }], [{ name: "A", value: 12, sourceId: "s1", method: "sum" }]);
        const slides = inspectPresentationSlides([{ number: 1, title: "T", body: "B" }]);
        const json = exploreJsonStructure({ rows: rows.length });
        const nd = parseNdjsonLines('{"ok":1}');
        const pdiff = diffDocumentParagraphs(["a"], ["a", "b 2"]);
        const survey = summarizeSurveyScale([1, 2, 4, 5, 5], 1, 5, true, 5);
        const web = analyzeWebSessions([{ sessionId: "s1", path: "/a", tsMs: 1 }, { sessionId: "s1", path: "/b", tsMs: 2 }]);
        const ship = calculateShippingCharge([{ lengthCm: 50, widthCm: 40, heightCm: 30, actualKg: 2 }], 5000, 10, 5);
        const meter = reconcileMeterReadings([{ ts: "1", value: 100 }, { ts: "2", value: 150 }]);
        const fuel = computeFuelEfficiency(200, 12);
        return (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>Hist: {hist.state().stack.length}</span>
            <span>Find: {search.count}</span>
            <span>Conf: {conf.issues.length}</span>
            <span>DiffQ: {repDiff.analysisQuotaConsumed}</span>
            <span>Slides: {slides.totalSlides}</span>
            <span>JSON: {json.rootKind}/{nd.validCount}/{pdiff.numericChanged.length}</span>
            <span>Survey: {survey.avg ?? "—"}</span>
            <span>Web: {web.totalTransitions}</span>
            <span>Ship: {ship.expectedTotal}</span>
            <span>kWh: {meter.totalConsumption}</span>
            <span>L/100: {fuel.lPer100Km}</span>
          </div>
        );
      })()}

      {category === "transforms" && (() => {
        const manifest = buildReviewPackageManifest([{ name: "ozet.csv", kind: "summary", bytes: 100, sha256: "a" }]);
        const hist = filterHistoryRecords([{ id: "1", status: "done", fileType: "csv", createdAtMs: 1, name: table.fileName }], {});
        const chartCfg = computeChartViewConfig([{ label: "A", value: -5 }, { label: "B", value: 10 }], { columnCount: 8 });
        const union = unionTablesVertically([{ tableId: "t1", hash: "h1", columns: table.columns, rows: [] }], "common");
        const unpiv = unpivotWideTable([{ id: 1, m1: 10 }], ["id"], ["m1"]);
        const pivot = buildPivotSummary([{ r: "Ege", c: "Oca", v: 10 }], "r", "c", "v");
        const lfl = compareLikeForLikeStores([{ storeId: "S1", openInBoth: true, areaSqm: 100, prevSales: 100, currSales: 120 }]);
        const fc = evaluateForecastAccuracy([{ period: "2026-01", forecast: 80, actual: 100 }]);
        const close = evaluatePeriodCloseChecklist([{ id: "c1", required: true, passed: true }], 0, 0);
        return (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>Pkg: {manifest.fileCount}</span>
            <span>Hist: {hist.matched.length}</span>
            <span>Chart: {chartCfg.recommendedOrientation}</span>
            <span>Union: {union.columns.length}</span>
            <span>Unpiv: {unpiv.rows.length}</span>
            <span>Pivot: {pivot.grandTotal}</span>
            <span>LFL: %{lfl.lflGrowthPct}</span>
            <span>WAPE: %{fc.wapePct}</span>
            <span>Close: {close.ready ? t("Evet") : t("Hayır")}</span>
          </div>
        );
      })()}

      {category === "controls" && (() => {
        const bulk = summarizeBulkSelection([table.sourceId], [table.sourceId], { [table.sourceId]: table.rows });
        const del = checkDeletionPreflight({ selectedIds: [table.sourceId], activeJobIds: [], snapshotVersion: 1, currentVersion: 1 });
        const quota = summarizeQuotaStatus({ prepUsed: 1, prepLimit: 5, analysisUsed: 1, analysisReserved: 0, analysisLimit: 3, fetchedAgeMs: 5000 });
        const ranges = classifyNumericRanges([10, 50], [{ label: "low", min: 0, max: 30 }, { label: "high", min: 30, max: null }]);
        const split = splitTextField("A-B-C", "-", 2);
        const mask = maskSensitiveColumns([{ col: "x" }], ["col"]);
        const exp = reconcileExpenseSheet([{ receiptId: "R1", amount: 120, currency: "TRY", personalAmount: 20, fxRate: 1 }], [60, 40]);
        const pay = reconcileMarketplacePayout({ grossSales: 1000, commission: 100, serviceFee: 50, campaignCredit: 20, refunds: 100, heldAmount: 70, receivedPayout: 700 });
        const rent = evaluateRentalCalendar(10, 2, [{ id: "K1", asset: "A1", startH: 0, endH: 4 }]);
        const chartSpec = buildAccessibleChartSpec([{ name: "A", values: [10, null, 20] }], { yAxisMin: 5 });
        const docBlocks = inspectDocumentBlocks([{ id: 1, style: "heading", text: "H", internalTarget: "#a" }, { id: 2, style: "body", text: "X", deleted: true }]);
        const glossary = buildSessionGlossary([{ abbr: "AR", expansion: "Accounts Receivable", section: "S1" }]);
        const bms = manageEvidenceBookmarks([{ sourceId: table.sourceId, range: "R1", label: "L" }], [table.sourceId]);
        const recipe = validateReviewRecipe({ name: "M", version: 1, requiredColumns: [] }, []);
        const archive = summarizeContentArchive([{ contentId: "c1", dayIndex: 1, views: 10, uniqueReach: 5, watchMinutes: 20, durationMinutes: 4 }], 7);
        const mp = evaluateMaintenanceAndPicking([{ equipmentId: "E1", part: "P1", completed: true, deferredCount: 0, dueDateMs: null }], [{ orderId: "O1", requested: 5, picked: 4, packed: 4 }]);
        return (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>Bulk: {bulk.selectedCount}</span>
            <span>DelOK: {del.canProceed ? t("Evet") : t("Hayır")}</span>
            <span>Q: {quota.analysisRemaining}</span>
            <span>Rng: {ranges.counts.low}/{ranges.counts.high}</span>
            <span>Split: {split.parts.length}</span>
            <span>Mask: {String(mask.maskedRows[0]?.col ?? "")}</span>
            <span>Exp: {exp.combinedTotal}</span>
            <span>Pay: {pay.expectedNet}</span>
            <span>Rent: {rent.idleHours}s</span>
            <span>A11yChart: {chartSpec.truncatedAxis ? "!" : "OK"}</span>
            <span>Docs: {docBlocks.keptBlocks.length}</span>
            <span>Gloss: {glossary.length}</span>
            <span>BM: {bms.bookmarks.length}</span>
            <span>Recipe: {recipe.valid ? t("Evet") : t("Hayır")}</span>
            <span>Arch: {archive.uniqueEntries}</span>
            <span>Pick: {mp.pickShortages.length}</span>
          </div>
        );
      })()}
    </div>
  );
}
