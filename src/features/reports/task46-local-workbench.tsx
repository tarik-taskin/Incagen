// TASK-0046/001-400: Çok dosyalı planlama, üç belge mutabakatı, zaman analizi ve çevrimdışı paket önizlemesi.
// Yalnız yerel/emülatör kipinde (localOcrSummaryEnabled) yüklenir; üretim paketinde görünmez.
import { useMemo, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { computeCoverageMatrix, createMultiSourceDraft } from "../files/task46-multi-source";
import { reconcileThreeWayMatch } from "../files/task46-reconciliation";
import { computeRollingWindow } from "../files/task46-time-analytics";
import { buildOfflineReportPackage } from "./task46-review-export";

type WorkbenchTab = "multi" | "match" | "time" | "export";

interface Task46LocalWorkbenchProps {
  table: AnalysisTable;
}

// Yalnız gerçek tablo satırları ve kullanıcı girdileriyle çalışan, tamamen yerel deneysel çalışma alanı.
export default function Task46LocalWorkbench({ table }: Task46LocalWorkbenchProps) {
  return <Task46LocalWorkbenchInner key={table.sourceId} table={table} />;
}

function Task46LocalWorkbenchInner({ table }: Task46LocalWorkbenchProps) {
  useLocale();
  const [tab, setTab] = useState<WorkbenchTab>("multi");
  const [orderedDraft, setOrderedDraft] = useState("10");
  const [deliveredDraft, setDeliveredDraft] = useState("8");
  const [invoicedDraft, setInvoicedDraft] = useState("9");
  const [windowDays, setWindowDays] = useState("7");
  const [includePrivate, setIncludePrivate] = useState(false);

  const sampleRows = useMemo(() => table.sampleRows ?? [], [table.sampleRows]);
  const draft = useMemo(() => createMultiSourceDraft(table.fileName, [
    { role: "orders", expectedFiles: 1, fileIds: [table.sourceId] },
    { role: "shipments", expectedFiles: 1, fileIds: [] },
    { role: "invoices", expectedFiles: 1, fileIds: [] },
  ]), [table.fileName, table.sourceId]);

  const coverage = useMemo(() => {
    const keys = sampleRows.map(r => String(r.values[0] ?? "").trim()).filter(Boolean);
    return computeCoverageMatrix(keys, keys);
  }, [sampleRows]);

  const threeWay = useMemo(() => reconcileThreeWayMatch({
    orderedQty: Number(orderedDraft) || 0,
    deliveredQty: Number(deliveredDraft) || 0,
    invoicedQty: Number(invoicedDraft) || 0,
  }), [deliveredDraft, invoicedDraft, orderedDraft]);

  const rolling = useMemo(() => {
    const win = Math.max(1, Number(windowDays) || 1);
    const pts = sampleRows.map((r, i) => ({
      group: table.fileName,
      date: `2026-01-${String(Math.min(28, i + 1)).padStart(2, "0")}`,
      value: Number(r.values[1] ?? 0) || 0,
    }));
    return computeRollingWindow(pts, win);
  }, [sampleRows, table.fileName, windowDays]);

  const offlinePkg = useMemo(() => buildOfflineReportPackage({
    title: table.fileName,
    sections: [{
      id: table.sourceId,
      heading: table.fileName,
      body: `${t("Satır")}: ${sampleRows.length}`,
      alias: t("Kaynak"),
      privateNote: includePrivate ? t("Önizleme") : undefined,
    }],
    includePrivateNotes: includePrivate,
  }), [includePrivate, sampleRows.length, table.fileName, table.sourceId]);

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span>{t("Kaynak")}</span>
          <select
            data-testid="t46-tab"
            aria-label={t("Dönem")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={tab}
            onChange={e => setTab(e.target.value as WorkbenchTab)}
          >
            <option value="multi">{t("Kaynak")}</option>
            <option value="match">{t("Belge")}</option>
            <option value="time">{t("Dönem")}</option>
            <option value="export">{t("İndir")}</option>
          </select>
        </label>
        <span>{t("Önizleme")}: {sampleRows.length}/{table.rows}</span>
      </div>

      {tab === "multi" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1" data-testid="t46-multi">
          <span>{t("Boş")}: {draft.missingRoles().length}</span>
          <span>{t("Geçerli")}: {coverage.leftToRightPct ?? 0}%</span>
        </div>
      )}

      {tab === "match" && (
        <div className="flex flex-wrap items-center gap-2" data-testid="t46-match">
          <input type="number" aria-label="ordered" className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={orderedDraft} onChange={e => setOrderedDraft(e.target.value)} />
          <input type="number" aria-label="delivered" className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={deliveredDraft} onChange={e => setDeliveredDraft(e.target.value)} />
          <input type="number" aria-label="invoiced" className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={invoicedDraft} onChange={e => setInvoicedDraft(e.target.value)} />
          <span>{t("Fark")}: {threeWay.invoicedOverDelivered}</span>
        </div>
      )}

      {tab === "time" && (
        <div className="flex flex-wrap items-center gap-2" data-testid="t46-time">
          <input type="number" aria-label={t("Aralık")} className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground" value={windowDays} onChange={e => setWindowDays(e.target.value)} />
          <span>{t("Satır")}: {rolling.length}</span>
        </div>
      )}

      {tab === "export" && (
        <div className="flex flex-wrap items-center gap-2" data-testid="t46-export">
          <label className="inline-flex items-center gap-1">
            <input type="checkbox" checked={includePrivate} onChange={e => setIncludePrivate(e.target.checked)} />
            <span>{t("Önizleme")}</span>
          </label>
          <button
            type="button"
            className="rounded border border-border px-1.5 py-0.5 text-foreground"
            onClick={() => downloadBlob(new Blob([offlinePkg.serialized], { type: "application/json" }), "offline-report.json")}
          >
            {t("İndir")}
          </button>
          <span>{offlinePkg.files.length}</span>
        </div>
      )}
    </div>
  );
}
