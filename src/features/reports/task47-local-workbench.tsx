// TASK-0047/001-490 & TASK-0048/D1-D3: Hazırlık, gerçek geri alınabilir düzeltme (editedRows),
// belge denetimi, rapor inceleme/dipnot ve yedek/çıktı denetimini aynı yerel/emülatör çalışma alanında birleştirir.
// Derleme zamanı bayrağı arkasında tutulur; cloud-preview üretim paketinde yer almaz.
import { useMemo, useRef, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { buildPreparationSummary, classifyReportRows, parseRegionalNumber } from "../files/task47-prep";
import { findAndSuggestEdits, inspectAndCleanWhitespace } from "../files/task47-cleanup";
import { auditDocumentSequence, buildValidationVoucher, evaluateDiscountChain } from "../files/task47-doc-audit";
import { resolveLocaleDirection } from "./task48-ux-resilience";
import { aggregateExplicitColumn, auditLocalExperimentExport, reconcileRefreshedSource } from "./task49-local-workbench-ops";
import { buildLocalExportManifest, scrubLocalSensitiveFields } from "./task50-local-experiments";
import {
  auditExportBundle,
  buildSourceFootnoteAppendix,
  buildVarianceTree,
  exportWorkspaceRecipe,
  nextGridCell,
  restoreWorkspaceRecipe,
} from "./task47-review-ops";

type Tab47 = "prep" | "cleanup" | "audit" | "review" | "backup";
type TableRow = NonNullable<AnalysisTable["sampleRows"]>[number];
interface EditSnapshot {
  cell: string;
  before: string;
  after: string;
  prevRows: TableRow[];
  nextRows: TableRow[];
}

interface Task47LocalWorkbenchProps {
  table: AnalysisTable;
  tables?: readonly AnalysisTable[];
}

// Özgün satırları değiştirmeden derin kopyalar.
function cloneRows(rows: readonly TableRow[]): TableRow[] {
  return rows.map(r => ({ row: r.row, values: [...r.values] }));
}

// E2: Açıkça seçilen ölçü sütunundaki değeri okur; boş/geçersiz hücrede başka sütuna (ör. kimlik/Belge) sessizce düşmez.
function readMeasureCell(values: readonly unknown[], measureColIdx: number): { status: "valid"; value: number } | { status: "missing" | "invalid"; value: null } {
  if (measureColIdx < 0 || measureColIdx >= values.length) return { status: "missing", value: null };
  const raw = values[measureColIdx];
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    return { status: "missing", value: null };
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return { status: "valid", value: raw };
  }
  if (typeof raw === "string") {
    const parsed = parseRegionalNumber(raw, { locale: "tr" });
    if (parsed.ok && typeof parsed.value === "number" && Number.isFinite(parsed.value)) {
      return { status: "valid", value: parsed.value };
    }
  }
  return { status: "invalid", value: null };
}

// E2: Başlığa göre varsayılan ölçü sütununu belirler; tutar/amount/net başlığı önceliklidir, yoksa 1. indeks (sütun >= 2) seçilir.
function pickDefaultMeasureColumn(columns: readonly string[]): number {
  const amountIdx = columns.findIndex(col => /tutar|amount|net|fiyat|price|total|toplam|gelir|revenue/i.test(col));
  if (amountIdx >= 0) return amountIdx;
  if (columns.length >= 2) return 1;
  return 0;
}

// E3: Kaynak içeriği ve şeması değiştiğinde deterministik imza üretir.
function computeSourceSignature(table: AnalysisTable): string {
  return JSON.stringify([table.sourceId, table.sheet ?? "", table.columns, table.rows, table.sampleRows ?? []]);
}

// Yalnız yerel/emülatör kipinde yüklenen ve özgün tabloyu değiştirmeyen 5 sekmeli çalışma alanı.
export default function Task47LocalWorkbench({ table, tables }: Task47LocalWorkbenchProps) {
  // Sayfa (sheet) değişiminde de düzenleme geçmişi sıfırlansın diye anahtara sayfa adı dahil edilir.
  return (
    <Task47LocalWorkbenchInner
      key={`${table.sourceId}::${table.sheet ?? ""}`}
      table={table}
      pool={tables ?? [table]}
    />
  );
}

// Tablo verisinden gerçek CSV çıktısı üretir (özel not sütunu hariç tutulabilir).
function serializeRowsCsv(columns: readonly string[], rows: readonly TableRow[], excludePrivateNote: boolean): string {
  const esc = (val: unknown) => {
    const s = String(val ?? "");
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const headerCols = excludePrivateNote ? columns : [...columns, "private_note"];
  const lines = [headerCols.map(esc).join(",")];
  for (const r of rows) {
    const vals = r.values.slice(0, columns.length);
    if (!excludePrivateNote) vals.push("");
    lines.push(vals.map(esc).join(","));
  }
  return lines.join("\n");
}

function Task47LocalWorkbenchInner({ table, pool }: { table: AnalysisTable; pool: readonly AnalysisTable[] }) {
  useLocale();
  const [tab, setTab] = useState<Tab47>("prep");
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [seqInput, setSeqInput] = useState("");
  const [discountInput, setDiscountInput] = useState("");
  const [discountStepsInput, setDiscountStepsInput] = useState("");
  const [recipePaste, setRecipePaste] = useState("");
  const [recipeStatus, setRecipeStatus] = useState<string>("");
  const [excludePrivateNote, setExcludePrivateNote] = useState(true);
  const [downloadError, setDownloadError] = useState<string>("");
  const [lastExportCheck, setLastExportCheck] = useState<string>("");
  const [editNotice, setEditNotice] = useState<string>("");
  const [activeCell, setActiveCell] = useState({ row: 0, col: 0 });
  const [measureColIdx, setMeasureColIdx] = useState(() => pickDefaultMeasureColumn(table.columns));

  // D2 + E3: Özgün kaynak satırları salt okunur kalır; düzenleme yokken kaynak yenilenirse editedRows güncellenir,
  // düzenleme varken kaynak değişirse bayat uyarı çıkar ve dışa aktarım kilitlenir.
  const sourceSignature = useMemo(() => computeSourceSignature(table), [table]);
  const [syncedSignature, setSyncedSignature] = useState(sourceSignature);
  const [sourceStale, setSourceStale] = useState(false);
  const originalRows = useMemo(() => cloneRows(table.sampleRows ?? []), [table.sampleRows]);
  const [editedRows, setEditedRows] = useState<TableRow[]>(() => cloneRows(table.sampleRows ?? []));
  const [undoStack, setUndoStack] = useState<EditSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditSnapshot[]>([]);
  const gridRef = useRef<HTMLDivElement>(null);

  if (sourceSignature !== syncedSignature) {
    const decision = reconcileRefreshedSource({
      previousSignature: syncedSignature,
      nextSignature: sourceSignature,
      pendingEditCount: undoStack.length,
    });
    setSyncedSignature(sourceSignature);
    if (decision.action === "auto-refresh") {
      setEditedRows(cloneRows(table.sampleRows ?? []));
      setSourceStale(false);
      setRedoStack([]);
      const defaultCol = pickDefaultMeasureColumn(table.columns);
      if (measureColIdx >= table.columns.length) setMeasureColIdx(defaultCol);
    } else if (decision.action === "require-review-or-reset") {
      setSourceStale(true);
    }
  }

  const effectiveMeasureCol = measureColIdx < table.columns.length ? measureColIdx : pickDefaultMeasureColumn(table.columns);
  const keyColIdx = effectiveMeasureCol === 0 && table.columns.length >= 2 ? 1 : 0;

  const prepSummary = useMemo(() => {
    const classified = classifyReportRows(
      editedRows.map(r => {
        const read = readMeasureCell(r.values, effectiveMeasureCol);
        return {
          id: String(r.row),
          text: String(r.values[keyColIdx] ?? ""),
          amount: read.status === "valid" ? read.value : null,
        };
      }),
    );
    const regionalCheck = editedRows.length > 0
      ? parseRegionalNumber(String(editedRows[0].values[effectiveMeasureCol] ?? ""), { locale: "tr" })
      : null;
    const summary = buildPreparationSummary({
      steps: pool.map(tb => ({
        id: tb.sourceId,
        role: tb.sheet || "table",
        ready: tb.sourceId === table.sourceId && (tb.sheet ?? "") === (table.sheet ?? "")
          ? editedRows.length > 0
          : (tb.sampleRows?.length ?? 0) > 0,
        severity: 2,
        affectsTotal: true,
        calcName: tb.fileName,
      })),
      recentChanges: undoStack.map(s => s.cell),
    });
    return { classified, regionalCheck, summary };
  }, [editedRows, effectiveMeasureCol, keyColIdx, pool, table.sheet, table.sourceId, undoStack]);

  const cleanupPreview = useMemo(() => {
    const clean = inspectAndCleanWhitespace(
      editedRows.map(r => ({ key: String(r.row), value: String(r.values[keyColIdx] ?? "") })),
    );
    const find = findText
      ? findAndSuggestEdits(
        editedRows.map(r => ({
          row: r.row,
          visible: true,
          cells: Object.fromEntries(table.columns.map((c, idx) => [c, String(r.values[idx] ?? "")])),
        })),
        findText,
        replaceText,
        { allowBlankReplace: false },
      )
      : null;
    return { clean, find };
  }, [editedRows, findText, keyColIdx, replaceText, table.columns]);

  // D1 + E2: Sabit varsayılanlar yok; yalnız açık ölçü sütunundan hesaplanır, eksik/sıfır ayrı sayılır.
  const auditSummary = useMemo(() => {
    const effectiveSeqTokens = seqInput.trim() !== ""
      ? seqInput.split(",").map(s => s.trim()).filter(Boolean).map(raw => ({ raw }))
      : editedRows.map(r => ({ raw: String(r.values[keyColIdx] ?? "").trim() })).filter(x => x.raw !== "");
    const seq = auditDocumentSequence(effectiveSeqTokens);

    const agg = aggregateExplicitColumn(
      editedRows.map(r => ({
        row: r.row,
        cells: r.values.map(v => (typeof v === "string" || typeof v === "number" || v === null ? v : String(v))),
      })),
      effectiveMeasureCol,
      table.columns,
    );
    let rowTotal = 0;
    let validMeasureCount = 0;
    let missingMeasureCount = 0;
    let zeroMeasureCount = 0;
    for (const r of editedRows) {
      const read = readMeasureCell(r.values, effectiveMeasureCol);
      if (read.status === "valid") {
        rowTotal += read.value;
        validMeasureCount += 1;
        if (read.value === 0) zeroMeasureCount += 1;
      } else {
        missingMeasureCount += 1;
      }
    }
    if (!agg.ok && missingMeasureCount === 0) missingMeasureCount = agg.missingCount;
    const hasCustomBase = discountInput.trim() !== "";
    const baseNum = hasCustomBase ? (Number(discountInput) || 0) : rowTotal;

    const customSteps = discountStepsInput
      .split(",")
      .map(s => s.trim())
      .filter(Boolean)
      .map((raw, idx) => ({ id: `d${idx + 1}`, kind: "percent" as const, value: Number(raw) }))
      .filter(step => Number.isFinite(step.value) && step.value > 0);
    const disc = evaluateDiscountChain(baseNum, customSteps);

    const voucher = buildValidationVoucher({
      startCount: originalRows.length,
      addedCount: Math.max(0, editedRows.length - originalRows.length),
      removedCount: Math.max(0, originalRows.length - editedRows.length),
      exclusionsByReason: missingMeasureCount > 0 ? { missingMeasure: missingMeasureCount } : {},
      balancesByCurrency: {},
      unexplainedDiff: 0,
      filters: {},
      version: `v${1 + undoStack.length}`,
    });
    return {
      seq,
      disc,
      voucher,
      baseNum,
      validMeasureCount,
      missingMeasureCount,
      zeroMeasureCount,
      hasData: validMeasureCount > 0 || hasCustomBase,
    };
  }, [discountInput, discountStepsInput, editedRows, effectiveMeasureCol, keyColIdx, originalRows.length, seqInput, table.columns, undoStack.length]);

  // D1 + E2: Sabit 30/-50/40 fark ağacı kaldırıldı; yalnız açık ölçü sütunundaki gerçek değerler kullanılır.
  const reviewSummary = useMemo(() => {
    const causes = editedRows
      .map(r => {
        const read = readMeasureCell(r.values, effectiveMeasureCol);
        if (read.status !== "valid") return null;
        const label = String(r.values[keyColIdx] ?? "").trim() || `${t("Satır")} ${r.row}`;
        return { id: `r-${r.row}`, label, amount: read.value, count: 1 };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const total = Number(causes.reduce((s, c) => s + c.amount, 0).toFixed(2));
    const tree = buildVarianceTree(total, causes);
    const footnotes = buildSourceFootnoteAppendix(
      editedRows.slice(0, 3).map((r, i) => ({
        text: `${t("Satır")} ${r.row}: ${String(r.values[keyColIdx] ?? "")}`,
        sourceAlias: `${t("Kaynak")} ${i + 1}`,
        coords: `R${r.row}`,
      })),
    );
    return { tree, footnotes, hasData: causes.length > 0 };
  }, [editedRows, effectiveMeasureCol, keyColIdx]);

  const recipeJson = useMemo(() => exportWorkspaceRecipe({
    version: 1,
    mappings: Object.fromEntries(pool.map((tb, i) => [`source-${i + 1}`, tb.columns[0] ?? ""])),
    requiredSources: pool.map((_, i) => `source-${i + 1}`),
  }), [pool]);

  const cleanedTableCsv = useMemo(
    () => serializeRowsCsv(table.columns, editedRows, excludePrivateNote),
    [editedRows, excludePrivateNote, table.columns],
  );

  const cleanedTableJson = useMemo(() => JSON.stringify({
    sourceAlias: "source-1",
    sheet: table.sheet || null,
    columns: table.columns,
    rows: editedRows.map(r => ({ row: r.row, values: r.values })),
    privateNotesIncluded: !excludePrivateNote,
  }, null, 2), [editedRows, excludePrivateNote, table.columns, table.sheet]);

  const bundleAudit = useMemo(() => {
    const base = auditExportBundle(
      ["recipe.json", "cleaned-table.json"],
      [
        { name: "recipe.json", content: recipeJson },
        { name: "cleaned-table.json", content: cleanedTableJson },
      ],
      pool.map(tb => tb.fileName),
    );
    const localAudit = auditLocalExperimentExport({
      payload: cleanedTableJson,
      forbiddenNames: pool.map(tb => tb.fileName),
      sourceStale,
    });
    const scrubbed = scrubLocalSensitiveFields(cleanedTableJson, pool.map(tb => tb.fileName));
    const manifest = buildLocalExportManifest({
      files: ["recipe.json", "cleaned-table.json"],
      sourceStale,
      rowCount: editedRows.length,
    });
    return { ...base, localOk: localAudit.ok && !scrubbed.leaked && manifest.exportAllowed };
  }, [cleanedTableJson, editedRows.length, pool, recipeJson, sourceStale]);

  // D2: Yalnız gerçek eşleşme varsa düzenleme uygulanır; 0 eşleşmede geçmiş artmaz ve durum bildirilir.
  const applyDemoEdit = () => {
    const suggestions = cleanupPreview.find?.suggestions ?? [];
    if (!findText || !replaceText || suggestions.length === 0) {
      setEditNotice("no-match");
      return;
    }

    const prevRows = cloneRows(editedRows);
    const nextRows = cloneRows(editedRows);
    let applied = 0;

    for (const s of suggestions) {
      const colIdx = table.columns.indexOf(s.col);
      if (colIdx < 0) continue;
      const targetRow = nextRows.find(r => r.row === s.row);
      if (!targetRow) continue;
      if (String(targetRow.values[colIdx] ?? "") !== s.oldValue) continue;
      targetRow.values[colIdx] = s.newValue;
      applied += 1;
    }

    if (applied === 0) {
      setEditNotice("no-match");
      return;
    }
    setEditedRows(nextRows);
    setUndoStack(prev => [
      ...prev,
      { cell: `${suggestions[0].row}:${suggestions[0].col}`, before: findText, after: replaceText, prevRows, nextRows },
    ]);
    setRedoStack([]);
    setEditNotice(`applied:${applied}`);
  };

  // D2: Son uygulanan düzenlemeyi tam olarak geri alır ve yineleme yığınına ekler.
  const undoDemoEdit = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setEditedRows(cloneRows(last.prevRows));
    setUndoStack(prev => prev.slice(0, -1));
    setRedoStack(prev => [...prev, last]);
  };

  // D2: Geri alınan son düzenlemeyi yeniden uygular.
  const redoDemoEdit = () => {
    if (redoStack.length === 0) return;
    const last = redoStack[redoStack.length - 1];
    setEditedRows(cloneRows(last.nextRows));
    setRedoStack(prev => prev.slice(0, -1));
    setUndoStack(prev => [...prev, last]);
  };

  const handleRestoreRecipe = () => {
    const raw = recipePaste.trim();
    if (!raw) {
      setRecipeStatus("empty");
      return;
    }
    const available = pool.map((_, i) => `source-${i + 1}`);
    const result = restoreWorkspaceRecipe(raw, 1, available);
    setRecipeStatus(result.ok ? "restored" : result.reason ?? "invalid");
  };

  const handleDownload = (content: string, mime: string, fileName: string) => {
    if (sourceStale) {
      setDownloadError("stale-source");
      return;
    }
    setDownloadError("");
    try {
      downloadBlob(new Blob([content], { type: mime }), fileName);
      // İndirilen içeriğin yeniden ayrıştırılabilir olduğunu doğrular.
      if (fileName.endsWith(".json")) {
        JSON.parse(content);
      }
      setLastExportCheck(`${fileName}:${content.length}`);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "download-failed");
    }
  };

  const onGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const allowed = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Enter", "Escape"] as const;
    if (!allowed.includes(e.key as typeof allowed[number])) return;
    e.preventDefault();
    const dir = typeof document !== "undefined" ? document.documentElement.dir : "ltr";
    const isRtl = resolveLocaleDirection(dir === "rtl" ? "ar" : "tr") === "rtl";
    const next = nextGridCell(activeCell, e.key as typeof allowed[number], {
      rows: Math.max(1, editedRows.length),
      cols: Math.max(1, table.columns.length),
      rtl: isRtl,
      invalidRows: [Math.min(1, Math.max(0, editedRows.length - 1))],
    });
    setActiveCell({ row: next.row, col: next.col });
    if (next.action === "cancel-return-focus") gridRef.current?.focus();
  };

  const historyCount = undoStack.length;
  const redoCount = redoStack.length;
  const matchCount = cleanupPreview.find?.suggestions.length ?? 0;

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
        {table.columns.length > 0 && (
          <label className="inline-flex items-center gap-1">
            <span>{t("Ölçüm")}</span>
            <select
              aria-label="t47-measure-col"
              data-testid="t47-measure-col"
              className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={effectiveMeasureCol}
              onChange={e => setMeasureColIdx(Number(e.target.value))}
            >
              {table.columns.map((col, idx) => (
                <option key={`${idx}-${col}`} value={idx}>{col}</option>
              ))}
            </select>
          </label>
        )}
        {sourceStale && (
          <span role="alert" data-testid="t47-source-stale" className="inline-flex items-center gap-1.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-900 dark:text-amber-100">
            <span>{t("Dikkat istiyor")}</span>
            <button
              type="button"
              data-testid="t47-reset-source"
              className="underline"
              onClick={() => {
                setEditedRows(cloneRows(table.sampleRows ?? []));
                setUndoStack([]);
                setRedoStack([]);
                setSourceStale(false);
                setEditNotice("reset-to-fresh");
              }}
            >
              {t("Geri al")}
            </button>
          </span>
        )}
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
            <button type="button" data-testid="t47-apply" className={`rounded border border-border px-1.5 py-0.5 text-foreground ${!findText || !replaceText || matchCount === 0 ? "opacity-60" : ""}`} onClick={applyDemoEdit}>{t("Kaynak")}</button>
            <button type="button" data-testid="t47-undo" className="rounded border border-border px-1.5 py-0.5 text-foreground disabled:opacity-50" disabled={historyCount === 0} onClick={undoDemoEdit}>{t("Geri al")}</button>
            <button type="button" data-testid="t47-redo" className="rounded border border-border px-1.5 py-0.5 text-foreground disabled:opacity-50" disabled={redoCount === 0} onClick={redoDemoEdit}>{t("Yinele")}</button>
          </div>
          <div ref={gridRef} tabIndex={0} onKeyDown={onGridKeyDown} data-testid="t47-grid" className="rounded border border-border/60 px-2 py-1 text-foreground">
            {activeCell.row}:{activeCell.col} · {historyCount} · {redoCount} · {cleanupPreview.clean.leadingInvisibleCount}
          </div>
          {cleanupPreview.find && (
            <span data-testid="t47-find-count">{matchCount}</span>
          )}
          {editNotice && (
            <span role="status" data-testid="t47-edit-notice" className="ms-2">{editNotice}</span>
          )}
        </div>
      )}

      {tab === "audit" && (
        <div className="space-y-1.5" data-testid="t47-audit">
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="t47-seq" placeholder={t("Belge")} className="w-28 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={seqInput} onChange={e => setSeqInput(e.target.value)} />
            <input type="number" aria-label="t47-discount-base" placeholder={String(auditSummary.baseNum)} className="w-16 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={discountInput} onChange={e => setDiscountInput(e.target.value)} />
            <input aria-label="t47-discount-steps" placeholder="%" className="w-16 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={discountStepsInput} onChange={e => setDiscountStepsInput(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span data-testid="t47-seq-missing">{t("Fark")}: {auditSummary.seq.missing.join(",") || "—"}</span>
            <span data-testid="t47-disc-final">{t("Toplam")}: {auditSummary.hasData ? auditSummary.disc.finalAmount : "—"}</span>
            <span data-testid="t47-missing-count">{t("Boş")}: {auditSummary.missingMeasureCount}</span>
            <span>{t("Satır")}: {auditSummary.voucher.endCount}</span>
          </div>
        </div>
      )}

      {tab === "review" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1" data-testid="t47-review">
          <span>{t("Fark")}: {reviewSummary.hasData ? reviewSummary.tree.leafSum : "—"}</span>
          <span>{t("Kaynak")}: {reviewSummary.footnotes.footnotes.length}</span>
        </div>
      )}

      {tab === "backup" && (
        <div className="space-y-1.5" data-testid="t47-backup">
          <div className="flex flex-wrap items-center gap-2">
            <span data-testid="t47-audit-ok">{bundleAudit.ok ? t("Geçerli") : t("Fark")}</span>
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" checked={excludePrivateNote} onChange={e => setExcludePrivateNote(e.target.checked)} />
              <span>{t("Kapsam özeti")}</span>
            </label>
            <button
              type="button"
              data-testid="t47-download-recipe"
              className="rounded border border-border px-1.5 py-0.5 text-foreground"
              onClick={() => handleDownload(recipeJson, "application/json", "recipe.json")}
            >
              recipe.json
            </button>
            <button
              type="button"
              data-testid="t47-download-csv"
              className="rounded border border-border px-1.5 py-0.5 text-foreground"
              onClick={() => handleDownload(cleanedTableCsv, "text/csv;charset=utf-8", "cleaned-table.csv")}
            >
              cleaned-table.csv
            </button>
            <button
              type="button"
              data-testid="t47-download-json"
              className="rounded border border-border px-1.5 py-0.5 text-foreground"
              onClick={() => handleDownload(cleanedTableJson, "application/json", "cleaned-table.json")}
            >
              cleaned-table.json
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              aria-label="t47-recipe-paste"
              className="w-40 rounded border border-border bg-background px-1 py-0.5 text-foreground"
              placeholder="recipe.json"
              value={recipePaste}
              onChange={e => setRecipePaste(e.target.value)}
            />
            <button
              type="button"
              data-testid="t47-restore-recipe"
              className="rounded border border-border px-1.5 py-0.5 text-foreground"
              onClick={handleRestoreRecipe}
            >
              {t("Yükle")}
            </button>
            {recipeStatus && <span data-testid="t47-recipe-status">{recipeStatus}</span>}
            {lastExportCheck && <span data-testid="t47-export-check">{lastExportCheck}</span>}
            {downloadError && <span data-testid="t47-download-error" role="alert">{downloadError}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
