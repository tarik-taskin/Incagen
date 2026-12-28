// TASK-0042/071-100, 0043/071-100, 0043/161-170, D1-D2: Gerçek tablo verisine bağlı ilişki, kayıt sınırı ve dönüşüm kaybı araçları.
import { lazy, Suspense, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { parseStrictNumericCell } from "../files/strict-table-values";
import { inspectCorrelation } from "../files/correlation-inspector";
import { inspectReadingDecisionLoss, simulateRecordLimit } from "../files/limits-and-decisions";
import { localOcrSummaryEnabled } from "./local-summary-flag";

const Wave10Toolkit = lazy(() => import("./wave10-toolkit"));
const ExtendedLocalToolkits = lazy(() => import("./extended-local-toolkits"));
// C4: Derleme zamanı koşulu sayesinde cloud-preview üretim manifestine deneysel JS parçaları hiç girmez.
const Task45WorkspacePanel =
  import.meta.env.VITE_FIREBASE_MODE !== "cloud" && import.meta.env.VITE_LOCAL_OCR_SUMMARY_ENABLED === "true"
    ? lazy(() => import("./task45-workspace-panel"))
    : null;
const Task46LocalWorkbench =
  import.meta.env.VITE_FIREBASE_MODE !== "cloud" && import.meta.env.VITE_LOCAL_OCR_SUMMARY_ENABLED === "true"
    ? lazy(() => import("./task46-local-workbench"))
    : null;
const Task47LocalWorkbench =
  import.meta.env.VITE_FIREBASE_MODE !== "cloud" && import.meta.env.VITE_LOCAL_OCR_SUMMARY_ENABLED === "true"
    ? lazy(() => import("./task47-local-workbench"))
    : null;

interface LocalAnalysisToolkitProps {
  table: AnalysisTable;
  tables?: readonly AnalysisTable[];
}

// Sabit sentetik örnek üretmeden yalnız gerçek tablo satırları üzerinde ilişki, kayıt sınırı ve dönüşüm kaybı incelemesi yapar.
export default function LocalAnalysisToolkit({ table, tables }: LocalAnalysisToolkitProps) {
  useLocale();
  const [leftCol, setLeftCol] = useState(0);
  const [rightCol, setRightCol] = useState(Math.min(1, Math.max(0, table.columns.length - 1)));
  const [rowLimitDraft, setRowLimitDraft] = useState(() => String(Math.max(10, table.rows)));
  const [headerRowsDraft, setHeaderRowsDraft] = useState("1");
  const [nonDataRowsDraft, setNonDataRowsDraft] = useState("0");

  const rowLimit = Math.max(1, Number.parseInt(rowLimitDraft, 10) || 1);
  const headerRows = Math.max(0, Math.min(20, Number.parseInt(headerRowsDraft, 10) || 0));
  const nonDataRows = Math.max(0, Math.min(50, Number.parseInt(nonDataRowsDraft, 10) || 0));

  const sampleRows = table.sampleRows ?? [];
  const rows = sampleRows.map(row => row.values);
  const corr = inspectCorrelation(
    rows.map(r => parseStrictNumericCell(r[leftCol])),
    rows.map(r => parseStrictNumericCell(r[rightCol])),
  );

  // Gerçek tablo satır sayısına göre başlık ve veri dışı satırların limite etkisini hesaplar.
  const limitSim = simulateRecordLimit({
    totalRawRows: Math.max(table.rows + headerRows + nonDataRows, rows.length + headerRows + nonDataRows),
    headerRows,
    nonDataRows,
    limit: rowLimit,
  });

  // Gerçek örneklem hücrelerinde baştaki sıfır ve kesir kaybı riskini yalnız bellekte ölçer.
  const beforeCells = rows.flatMap(r => r.map(v => (v === null || v === undefined ? "" : String(v))));
  const afterCells = beforeCells.map(v => (/^0\d+$/.test(v) ? String(Number(v)) : /^-?\d+\.\d{2,}$/.test(v) ? Number(v).toFixed(1) : v));
  const lossSummary = inspectReadingDecisionLoss(beforeCells, afterCells);

  return (
    <details className="mt-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Kohort, yapı farkı ve ilişki inceleme")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("Önizleme")}: {sampleRows.length}/{table.rows}</span>
          <span>{t("Hücre değeri içermez")}</span>
        </div>
        {table.columns.length >= 2 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
            <select
              aria-label={t("Birinci sütun")}
              className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={leftCol}
              onChange={e => setLeftCol(Number(e.target.value))}
            >
              {table.columns.map((col, idx) => (
                <option key={`${col}-l-${idx}`} value={idx}>{col}</option>
              ))}
            </select>
            <select
              aria-label={t("İkinci sütun")}
              className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={rightCol}
              onChange={e => setRightCol(Number(e.target.value))}
            >
              {table.columns.map((col, idx) => (
                <option key={`${col}-r-${idx}`} value={idx}>{col}</option>
              ))}
            </select>
            <span>Pearson: {corr.pearson ?? "—"} · Spearman: {corr.spearman ?? "—"}</span>
            {corr.smallSampleWarning && (
              <span className="font-medium text-amber-800 dark:text-amber-200">{t("Az gözlem (nedensellik değildir)")}</span>
            )}
          </div>
        )}
        <div className="space-y-1 border-t border-border/40 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1">
              <span>{t("Kayıt sınırı")}</span>
              <input
                type="number"
                min={1}
                aria-label={t("Kayıt sınırı")}
                className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
                value={rowLimitDraft}
                onChange={e => setRowLimitDraft(e.target.value)}
              />
            </label>
            <label className="inline-flex items-center gap-1">
              <span>{t("Başlık satırı")}</span>
              <input
                type="number"
                min={0}
                max={20}
                aria-label={t("Başlık satırı")}
                className="w-12 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
                value={headerRowsDraft}
                onChange={e => setHeaderRowsDraft(e.target.value)}
              />
            </label>
            <label className="inline-flex items-center gap-1">
              <span>{t("Veri dışı satır")}</span>
              <input
                type="number"
                min={0}
                max={50}
                aria-label={t("Veri dışı satır")}
                className="w-12 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
                value={nonDataRowsDraft}
                onChange={e => setNonDataRowsDraft(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{t("Kapsam dışı")}: {limitSim.excludedRowCount} (%{Math.round(limitSim.excludedRatio * 100)})</span>
            <span>{t("Aralık")}: {limitSim.firstAddress || "—"}–{limitSim.lastAddress || "—"}</span>
            <span>{t("Sessiz kırpılma yok")}</span>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{t("Etkilenen hücre")}: {lossSummary.affectedCells}</span>
            <span>{t("Baş sıfır kaybı")}: {lossSummary.leadingZeroLosses}</span>
            <span>{t("Kesir kaybı")}: {lossSummary.precisionLosses}</span>
            {lossSummary.requiresExplicitApproval && (
              <span className="font-medium text-amber-800 dark:text-amber-200">{t("Ayrı onay gerekir")}</span>
            )}
          </div>
        </div>
        <Suspense fallback={null}>
          <Wave10Toolkit table={table} />
        </Suspense>
        <Suspense fallback={null}>
          <ExtendedLocalToolkits table={table} />
        </Suspense>
        {localOcrSummaryEnabled && Task45WorkspacePanel && Task46LocalWorkbench && Task47LocalWorkbench && (
          <>
            <Suspense fallback={null}>
              <Task45WorkspacePanel table={table} />
            </Suspense>
            <Suspense fallback={null}>
              <Task46LocalWorkbench table={table} tables={tables} />
            </Suspense>
            <Suspense fallback={null}>
              <Task47LocalWorkbench table={table} tables={tables} />
            </Suspense>
          </>
        )}
      </div>
    </details>
  );
}
