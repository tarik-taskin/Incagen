// TASK-0047/001-490: Hazırlık, geri alınabilir düzeltme, belge denetimi, rapor inceleme/dipnot
// ve yedek/çıktı denetimini aynı yerel/emülatör çalışma alanında birleştirir.
// Derleme zamanı bayrağı arkasında tutulur; cloud-preview üretim paketinde yer almaz.
import { useMemo, useRef, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { buildPreparationSummary, classifyReportRows, parseRegionalNumber } from "../files/task47-prep";
import { createEditHistory, findAndSuggestEdits, inspectAndCleanWhitespace } from "../files/task47-cleanup";
import { auditDocumentSequence, buildValidationVoucher, evaluateDiscountChain } from "../files/task47-doc-audit";
import { auditExportBundle, buildSourceFootnoteAppendix, buildVarianceTree, exportWorkspaceRecipe, nextGridCell } from "./task47-review-ops";

type Tab47 = "prep" | "cleanup" | "audit" | "review" | "backup";

interface Task47LocalWorkbenchProps {
  table: AnalysisTable;
  tables?: readonly AnalysisTable[];
}

// Yalnız yerel/emülatör kipinde yüklenen ve özgün tabloyu değiştirmeyen 5 sekmeli çalışma alanı.
export default function Task47LocalWorkbench({ table, tables }: Task47LocalWorkbenchProps) {
  return <Task47LocalWorkbenchInner key={table.sourceId} table={table} pool={tables ?? [table]} />;
}

function Task47LocalWorkbenchInner({ table, pool }: { table: AnalysisTable; pool: readonly AnalysisTable[] }) {
  useLocale();
  const [tab, setTab] = useState<Tab47>("prep");
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [seqInput, setSeqInput] = useState("A009,A011");
  const [discountInput, setDiscountInput] = useState("100");
  const [activeCell, setActiveCell] = useState({ row: 0, col: 0 });
  const [historyTick, setHistoryTick] = useState(0);
  const [historyCount, setHistoryCount] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef(createEditHistory());

  const sampleRows = useMemo(() => table.sampleRows ?? [], [table.sampleRows]);

  const prepSummary = useMemo(() => {
    const classified = classifyReportRows(
      sampleRows.map(r => ({
        id: String(r.row),
        text: String(r.values[0] ?? ""),
        amount: typeof r.values[1] === "number" ? r.values[1] : null,
      })),
    );
    const regionalCheck = sampleRows.length > 0 ? parseRegionalNumber(String(sampleRows[0].values[1] ?? ""), { locale: "tr" }) : null;
    const summary = buildPreparationSummary({
      steps: pool.map(tb => ({
        id: tb.sourceId,
        role: tb.sheet || "table",
        ready: (tb.sampleRows?.length ?? 0) > 0,
        severity: 2,
        affectsTotal: true,
        calcName: tb.fileName,
      })),
      recentChanges: [],
    });
    return { classified, regionalCheck, summary };
  }, [pool, sampleRows]);

  const cleanupPreview = useMemo(() => {
    const clean = inspectAndCleanWhitespace(
      sampleRows.map(r => ({ key: String(r.row), value: String(r.values[0] ?? "") })),
    );
    const find = findText
      ? findAndSuggestEdits(
        sampleRows.map(r => ({ row: r.row, visible: true, cells: Object.fromEntries(table.columns.map((c, idx) => [c, String(r.values[idx] ?? "")])) })),
        findText,
        replaceText,
        { allowBlankReplace: false },
      )
      : null;
    return { clean, find };
  }, [findText, replaceText, sampleRows, table.columns]);

  const auditSummary = useMemo(() => {
    const seqTokens = seqInput.split(",").map(s => s.trim()).filter(Boolean).map(raw => ({ raw }));
    const seq = auditDocumentSequence(seqTokens);
    const baseNum = Number(discountInput) || 0;
    const disc = evaluateDiscountChain(baseNum, [
      { id: "d1", kind: "percent", value: 10 },
      { id: "d2", kind: "percent", value: 10 },
    ]);
    const voucher = buildValidationVoucher({
      startCount: sampleRows.length,
      addedCount: 0,
      removedCount: 0,
      exclusionsByReason: {},
      balancesByCurrency: {},
      unexplainedDiff: 0,
      filters: {},
      version: "v1",
    });
    return { seq, disc, voucher };
  }, [discountInput, sampleRows.length, seqInput]);

  const reviewSummary = useMemo(() => {
    const tree = buildVarianceTree(20, [
      { id: "web", label: "Web", amount: 30, count: 1 },
      { id: "store", label: "Magaza", amount: -50, count: 1 },
      { id: "dealer", label: "Bayi", amount: 40, count: 1 },
    ]);
    const footnotes = buildSourceFootnoteAppendix(
      sampleRows.slice(0, 3).map((r, i) => ({
        text: `${t("Satır")} ${r.row}`,
        sourceAlias: `${t("Kaynak")} ${i + 1}`,
        coords: `R${r.row}`,
      })),
    );
    return { tree, footnotes };
  }, [sampleRows]);

  const recipeJson = useMemo(() => exportWorkspaceRecipe({
    version: 1,
    mappings: Object.fromEntries(pool.map((tb, i) => [`source-${i + 1}`, tb.columns[0] ?? ""])),
    requiredSources: pool.map((_, i) => `source-${i + 1}`),
  }), [pool]);

  const bundleAudit = useMemo(() => auditExportBundle(
    ["recipe.json"],
    [{ name: "recipe.json", content: recipeJson }],
    pool.map(tb => tb.fileName),
  ), [pool, recipeJson]);

  const applyDemoEdit = () => {
    if (!findText || !replaceText) return;
    historyRef.current.apply({ cell: `${activeCell.row}:${activeCell.col}`, before: findText, after: replaceText });
    setHistoryCount(historyRef.current.activeSteps().length);
    setHistoryTick(v => v + 1);
  };

  const undoDemoEdit = () => {
    historyRef.current.undo();
    setHistoryCount(historyRef.current.activeSteps().length);
    setHistoryTick(v => v + 1);
  };

  const onGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const allowed = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Enter", "Escape"] as const;
    if (!allowed.includes(e.key as typeof allowed[number])) return;
    e.preventDefault();
    const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
    const next = nextGridCell(activeCell, e.key as typeof allowed[number], {
      rows: Math.max(1, sampleRows.length),
      cols: Math.max(1, table.columns.length),
      rtl: isRtl,
      invalidRows: [Math.min(1, Math.max(0, sampleRows.length - 1))],
    });
    setActiveCell({ row: next.row, col: next.col });
    if (next.action === "cancel-return-focus") gridRef.current?.focus();
  };

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground" data-testid="t47-workbench">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span>{t("Kapsam özeti")}</span>
          <select
            data-testid="t47-tab"
            aria-label={t("Kapsam özeti")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={tab}
            onChange={e => setTab(e.target.value as Tab47)}
          >
            <option value="prep">{t("Hazır")}</option>
            <option value="cleanup">{t("Temizle")}</option>
            <option value="audit">{t("Belge")}</option>
            <option value="review">{t("Önizleme")}</option>
            <option value="backup">{t("İndir")}</option>
          </select>
        </label>
        <span>{t("Kaynak")}: {pool.length}</span>
      </div>

      {tab === "prep" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1" data-testid="t47-prep">
          <span>{t("Hazır")}: {prepSummary.summary.readyCount}</span>
          <span>{t("Boş")}: {prepSummary.summary.pendingCount}</span>
          <span>{t("Toplam")}: {prepSummary.classified.validTotal}</span>
          <span>{t("Satır")}: {prepSummary.classified.validTransactionCount}</span>
        </div>
      )}

      {tab === "cleanup" && (
        <div className="space-y-1.5" data-testid="t47-cleanup">
          <div className="flex flex-wrap items-center gap-1.5">
            <input aria-label="t47-find" className="w-24 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={findText} onChange={e => setFindText(e.target.value)} />
            <input aria-label="t47-replace" className="w-24 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={replaceText} onChange={e => setReplaceText(e.target.value)} />
            <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={applyDemoEdit}>{t("Kaynak")}</button>
            <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={undoDemoEdit}>{t("Geri al")}</button>
          </div>
          <div ref={gridRef} tabIndex={0} onKeyDown={onGridKeyDown} data-testid="t47-grid" className="rounded border border-border/60 px-2 py-1 text-foreground">
            {activeCell.row}:{activeCell.col} · {historyCount} · {historyTick} · {cleanupPreview.clean.leadingInvisibleCount}
          </div>
          {cleanupPreview.find && (
            <span data-testid="t47-find-count">{cleanupPreview.find.suggestions.length}</span>
          )}
        </div>
      )}

      {tab === "audit" && (
        <div className="space-y-1.5" data-testid="t47-audit">
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="t47-seq" className="w-28 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={seqInput} onChange={e => setSeqInput(e.target.value)} />
            <input type="number" aria-label="t47-discount-base" className="w-16 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={discountInput} onChange={e => setDiscountInput(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span data-testid="t47-seq-missing">{t("Fark")}: {auditSummary.seq.missing.join(",") || "—"}</span>
            <span data-testid="t47-disc-final">{t("Toplam")}: {auditSummary.disc.finalAmount}</span>
            <span>{t("Satır")}: {auditSummary.voucher.endCount}</span>
          </div>
        </div>
      )}

      {tab === "review" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1" data-testid="t47-review">
          <span>{t("Fark")}: {reviewSummary.tree.leafSum}</span>
          <span>{t("Kaynak")}: {reviewSummary.footnotes.footnotes.length}</span>
        </div>
      )}

      {tab === "backup" && (
        <div className="flex flex-wrap items-center gap-2" data-testid="t47-backup">
          <span data-testid="t47-audit-ok">{bundleAudit.ok ? t("Geçerli") : t("Fark")}</span>
          <button
            type="button"
            className="rounded border border-border px-1.5 py-0.5 text-foreground"
            onClick={() => downloadBlob(new Blob([recipeJson], { type: "application/json" }), "recipe.json")}
          >
            {t("İndir")}
          </button>
        </div>
      )}
    </div>
  );
}
