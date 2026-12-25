// TASK-0045/001-400: Belge zinciri, finans mutabakatı, rapor araçları ve düzenlenebilir kalite kurallarını
// gerçek tablo satırlarına bağlayan, tembel yüklenen yerel çalışma paneli (ücretli çağrı = 0).
import { useMemo, useRef, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { extractPhysicalNumericSeries, findRealNumericColumn } from "../files/strict-table-values";
import { allocateLandedCost, intakeDocuments } from "../files/task45-supply-chain";
import { addMonthsPreservingMonthEnd, allocateBulkReceipt, buildBalanceBridge } from "../files/task45-finance-chain";
import { chunkColumnsForPrint, createReadingListStore, sliceSourceRowLens } from "./task45-report-tools";
import { evaluateQualityRules, exportRulesBundle, importRulesBundle, type QualityRule } from "../files/task45-quality-rules";

type PanelTab = "chain" | "finance" | "report" | "rules";

interface Task45WorkspacePanelProps {
  table: AnalysisTable;
}

// Tüm sekmeleri mevcut tablonun gerçek satırları ve kullanıcı girdileriyle çalıştırır.
export default function Task45WorkspacePanel({ table }: Task45WorkspacePanelProps) {
  useLocale();
  const [tab, setTab] = useState<PanelTab>("chain");
  const [allocCents, setAllocCents] = useState("100");
  const [paymentDraft, setPaymentDraft] = useState("250");
  const [lensRowDraft, setLensRowDraft] = useState(String(table.sampleRows?.[0]?.row ?? 2));
  const [lensRadius, setLensRadius] = useState("1");
  const [printSize, setPrintSize] = useState<"A4" | "Letter">("A4");
  const [readingCount, setReadingCount] = useState(0);
  const [minDraft, setMinDraft] = useState("0");
  const [maxDraft, setMaxDraft] = useState("1000");
  const [bundleStatus, setBundleStatus] = useState("");

  const readingListRef = useRef(createReadingListStore());
  const sampleRows = useMemo(() => table.sampleRows ?? [], [table.sampleRows]);
  const numIdx = findRealNumericColumn(table);
  const numColName = numIdx >= 0 ? table.columns[numIdx] : "";
  const series = useMemo(
    () => (numIdx >= 0 ? extractPhysicalNumericSeries(table, numIdx) : null),
    [numIdx, table],
  );

  // 001-100: Gerçek satırlardan belge kabul ve kuruş kayıpsız masraf dağıtım önizlemesi
  const intakeSummary = useMemo(() => {
    const rows = sampleRows.map((r, i) => ({
      fileId: table.sourceId,
      row: r.row,
      docNumber: String(r.values[0] ?? "").trim() || `ROW-${i + 1}`,
      amount: series?.validPoints.find(p => p.row === r.row)?.value ?? null,
    }));
    return intakeDocuments(rows, { [table.sourceId]: "order" });
  }, [sampleRows, series, table.sourceId]);

  const landedSplit = useMemo(() => {
    const cents = Math.round(Number(allocCents));
    if (!Number.isFinite(cents) || sampleRows.length === 0) return null;
    const items = sampleRows.map(r => {
      const val = Math.max(0, series?.validPoints.find(p => p.row === r.row)?.value ?? 1);
      return { id: `R${r.row}`, qty: 1, weight: 1, volume: 1, value: val > 0 ? val : 1 };
    });
    return allocateLandedCost(cents, items, "weight");
  }, [allocCents, sampleRows, series]);

  // 101-200: Gerçek sayısal satırlara toplu tahsilat dağıtımı ve bakiye köprüsü
  const receiptAlloc = useMemo(() => {
    const amt = Number(paymentDraft);
    if (!Number.isFinite(amt) || !series || series.validPoints.length === 0) return null;
    const invoices = series.validPoints.map(p => ({
      invoiceId: `R${p.row}`,
      customerId: "C1",
      dueDate: `2026-01-${String(Math.min(28, p.row)).padStart(2, "0")}`,
      openBalance: Math.max(0, p.value),
    }));
    return allocateBulkReceipt({ customerId: "C1", amount: amt }, invoices);
  }, [paymentDraft, series]);

  const bridgeSummary = useMemo(() => {
    if (!series || series.validPoints.length < 2) return null;
    const mid = Math.floor(series.validPoints.length / 2);
    const startRows = series.validPoints.slice(0, mid).map(p => ({ id: `R${p.row}`, amount: p.value, date: "2026-01-01" }));
    const endRows = series.validPoints.slice(mid).map(p => ({ id: `R${p.row}`, amount: p.value, date: "2026-01-02" }));
    return buildBalanceBridge(startRows, endRows);
  }, [series]);

  // 201-300: Satır merceği ve A4/Letter sütun grubu bölücüsü
  const lensResult = useMemo(() => {
    const target = Number(lensRowDraft);
    const rad = Number(lensRadius);
    if (!Number.isFinite(target) || !Number.isFinite(rad)) return null;
    return sliceSourceRowLens(sampleRows, target, rad);
  }, [lensRadius, lensRowDraft, sampleRows]);

  const printChunks = useMemo(
    () => chunkColumnsForPrint(table.columns, table.columns[0] ?? "ID", printSize, false),
    [printSize, table.columns],
  );

  // 301-400: Düzenlenebilir zorunluluk ve aralık kuralı
  const activeRules = useMemo<QualityRule[]>(() => {
    if (!numColName) return [];
    const minVal = minDraft.trim() === "" ? null : Number(minDraft);
    const maxVal = maxDraft.trim() === "" ? null : Number(maxDraft);
    return [
      { id: "r-req", version: 1, name: "Required", enabled: true, severity: "block", field: numColName, kind: "required" },
      { id: "r-rng", version: 1, name: "Range", enabled: true, severity: "warn", field: numColName, kind: "range", min: Number.isFinite(minVal) ? minVal : null, max: Number.isFinite(maxVal) ? maxVal : null },
    ];
  }, [maxDraft, minDraft, numColName]);

  const rulesEval = useMemo(() => {
    if (activeRules.length === 0) return null;
    const rows = sampleRows.map(r => {
      const data: Record<string, unknown> = {};
      table.columns.forEach((col, i) => { data[col] = r.values[i]; });
      return { row: r.row, data };
    });
    return evaluateQualityRules(rows, activeRules);
  }, [activeRules, sampleRows, table.columns]);

  const handleAddReading = () => {
    const res = readingListRef.current.add({ findingId: `${table.sourceId}:${lensRowDraft}`, section: tab });
    if (res.added) setReadingCount(readingListRef.current.list().length);
  };

  const handleUndoClear = () => {
    if (readingListRef.current.undoClear()) setReadingCount(readingListRef.current.list().length);
  };

  const handleRoundTripRules = () => {
    const exported = exportRulesBundle(activeRules, 1);
    const imported = importRulesBundle(exported, activeRules, 1);
    setBundleStatus(imported.ok ? `v1 OK (${imported.rules.length})` : imported.reason ?? "err");
  };

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span>Chain & Rules</span>
          <select
            aria-label="Chain and rules view"
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={tab}
            onChange={e => setTab(e.target.value as PanelTab)}
          >
            <option value="chain">Chain (001–100)</option>
            <option value="finance">Finance (101–200)</option>
            <option value="report">Report Lens (201–300)</option>
            <option value="rules">Quality Rules (301–400)</option>
          </select>
        </label>
        <span>{t("Önizleme")}: {sampleRows.length}/{table.rows}</span>
      </div>

      {tab === "chain" && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span>Docs: {intakeSummary.acceptedCount}</span>
            <span>Missing#: {intakeSummary.missingDocNumberCount}</span>
            <label className="inline-flex items-center gap-1">
              <span>Cents</span>
              <input
                type="number"
                aria-label="Allocation cents"
                className="w-16 rounded border border-border bg-background px-1 py-0.5 text-foreground"
                value={allocCents}
                onChange={e => setAllocCents(e.target.value)}
              />
            </label>
            {landedSplit && !landedSplit.stopped && (
              <span>Split: {landedSplit.allocations.slice(0, 3).map(a => `${a.id}=${a.cents}`).join(", ")}</span>
            )}
          </div>
        </div>
      )}

      {tab === "finance" && (
        !series || series.validCount === 0 ? (
          <span>{t("Gerekli sütunlar bulunamadı")} (numeric)</span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1">
              <span>Pay</span>
              <input
                type="number"
                aria-label="Receipt amount"
                className="w-16 rounded border border-border bg-background px-1 py-0.5 text-foreground"
                value={paymentDraft}
                onChange={e => setPaymentDraft(e.target.value)}
              />
            </label>
            {receiptAlloc && (
              <span>Credit: {receiptAlloc.unappliedCredit}</span>
            )}
            {bridgeSummary && (
              <span>Bridge: {bridgeSummary.reconciles ? "OK" : bridgeSummary.unexplained}</span>
            )}
            <span>Jan31+1m: {addMonthsPreservingMonthEnd("2024-01-31", 1)}</span>
          </div>
        )
      )}

      {tab === "report" && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1">
            <span>Row</span>
            <input
              type="number"
              aria-label="Target row"
              className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground"
              value={lensRowDraft}
              onChange={e => setLensRowDraft(e.target.value)}
            />
          </label>
          <label className="inline-flex items-center gap-1">
            <span>±</span>
            <input
              type="number"
              aria-label="Neighbor radius"
              className="w-12 rounded border border-border bg-background px-1 py-0.5 text-foreground"
              value={lensRadius}
              onChange={e => setLensRadius(e.target.value)}
            />
          </label>
          {lensResult?.found && (
            <span>Rows: {lensResult.rows.map(r => r.row).join(",")}</span>
          )}
          <select
            aria-label="Print size"
            className="rounded border border-border bg-background px-1 py-0.5 text-foreground"
            value={printSize}
            onChange={e => setPrintSize(e.target.value as "A4" | "Letter")}
          >
            <option value="A4">A4</option>
            <option value="Letter">Letter</option>
          </select>
          <span>Groups: {printChunks.groups.length}</span>
          <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleAddReading}>
            +List ({readingCount})
          </button>
          <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleUndoClear}>
            Undo
          </button>
        </div>
      )}

      {tab === "rules" && (
        !rulesEval ? (
          <span>{t("Gerekli sütunlar bulunamadı")} (numeric)</span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1">
              <span>Min</span>
              <input
                type="number"
                aria-label="Rule min"
                className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground"
                value={minDraft}
                onChange={e => setMinDraft(e.target.value)}
              />
            </label>
            <label className="inline-flex items-center gap-1">
              <span>Max</span>
              <input
                type="number"
                aria-label="Rule max"
                className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground"
                value={maxDraft}
                onChange={e => setMaxDraft(e.target.value)}
              />
            </label>
            <span>Violations: {rulesEval.violations.length} (Rows: {rulesEval.uniqueRowsWithViolations})</span>
            {rulesEval.rounded100Warning && <span className="text-amber-800 dark:text-amber-200">~100%</span>}
            <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleRoundTripRules}>
              Export/Import
            </button>
            {bundleStatus && <span>{bundleStatus}</span>}
          </div>
        )
      )}
    </div>
  );
}
