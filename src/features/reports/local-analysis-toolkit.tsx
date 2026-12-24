// TASK-0042/071-100, 0043/071-100, 0043/161-170: Tembel yüklenen yerel analiz araçları (kohort, yapı farkı, ilişki, teslimat SLA, abonelik MRR, kayıt sınırı ve dönüşüm kaybı inceleme).
import { lazy, Suspense, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { computeCustomerCohorts } from "../files/customer-cohorts";
import { compareSheetStructures } from "../files/sheet-structure-diff";
import { inspectCorrelation } from "../files/correlation-inspector";
import { computeDeliverySla, computeSubscriptionBridge } from "../files/delivery-and-subscriptions";
import { inspectReadingDecisionLoss, simulateRecordLimit } from "../files/limits-and-decisions";

const Wave10Toolkit = lazy(() => import("./wave10-toolkit"));
const ExtendedLocalToolkits = lazy(() => import("./extended-local-toolkits"));

interface LocalAnalysisToolkitProps {
  table: AnalysisTable;
}

// Kohort elde tutma, sayfa yapı farkı, Pearson/Spearman ilişki, kayıt sınırı simülasyonu,
// dönüşüm kaybı incelemesi ve sentetik OTIF/MRR örneklerini yalnız kullanıcı açtığında yerelde gösterir.
export default function LocalAnalysisToolkit({ table }: LocalAnalysisToolkitProps) {
  useLocale();
  const [leftCol, setLeftCol] = useState(0);
  const [rightCol, setRightCol] = useState(Math.min(1, Math.max(0, table.columns.length - 1)));
  const [rowLimitDraft, setRowLimitDraft] = useState(() => String(Math.max(10, table.rows)));
  const [headerRowsDraft, setHeaderRowsDraft] = useState("1");
  const [nonDataRowsDraft, setNonDataRowsDraft] = useState("0");
  const [showOpsExamples, setShowOpsExamples] = useState(false);

  const rowLimit = Math.max(1, Number.parseInt(rowLimitDraft, 10) || 1);
  const headerRows = Math.max(0, Math.min(20, Number.parseInt(headerRowsDraft, 10) || 0));
  const nonDataRows = Math.max(0, Math.min(50, Number.parseInt(nonDataRowsDraft, 10) || 0));

  const rows = (table.sampleRows ?? []).map(row => row.values);
  const cohortDemo = computeCustomerCohorts(
    [
      { customerId: "c1", month: "2026-01" },
      { customerId: "c1", month: "2026-02" },
      { customerId: "c2", month: "2026-01" },
    ],
    { maxObservedMonth: "2026-02" },
  );
  const diffDemo = compareSheetStructures(
    { name: "Q1", headerDepth: 1, columns: table.columns.map(name => ({ name, type: "auto" })) },
    { name: "Q2", headerDepth: 1, columns: table.columns.map(name => ({ name, type: "auto" })) },
  );
  const corr = inspectCorrelation(rows.map(r => r[leftCol]), rows.map(r => r[rightCol]));

  // 0043/081-090: Tablo satır sayısına göre başlık ve veri dışı satırların limite etkisini hesaplar.
  const limitSim = simulateRecordLimit({
    totalRawRows: Math.max(table.rows + headerRows + nonDataRows, rows.length + headerRows + nonDataRows),
    headerRows,
    nonDataRows,
    limit: rowLimit,
  });

  // 0043/091-100: Örneklem hücrelerinde baştaki sıfır ve kesir kaybı riskini yalnız bellekte ölçer.
  const beforeCells = rows.flatMap(r => r.map(v => (v === null || v === undefined ? "" : String(v))));
  const afterCells = beforeCells.map(v => (/^0\d+$/.test(v) ? String(Number(v)) : /^-?\d+\.\d{2,}$/.test(v) ? Number(v).toFixed(1) : v));
  const lossSummary = inspectReadingDecisionLoss(beforeCells, afterCells);

  // 0042/081-100: Kullanıcı açtığında gösterilen sentetik OTIF ve abonelik MRR örnek hesapları.
  const slaExample = showOpsExamples
    ? computeDeliverySla(
        [
          { orderId: "S1", carrier: "A", committedMs: 1000, deliveredMs: 900, orderedQty: 5, deliveredQty: 5 },
          { orderId: "S2", carrier: "A", committedMs: 1000, deliveredMs: 1500, orderedQty: 5, deliveredQty: 4 },
          { orderId: "S3", carrier: "B", committedMs: 1000, deliveredMs: null, orderedQty: 2, deliveredQty: 0 },
          { orderId: "S4", carrier: "B", committedMs: 1000, deliveredMs: null, orderedQty: 1, deliveredQty: 0, cancelledBeforeDelivery: true },
        ],
        2000,
      )
    : null;
  const subscriptionExample = showOpsExamples
    ? computeSubscriptionBridge({
        startingActive: 100,
        newCount: 15,
        reactivatedCount: 3,
        churnedCount: 5,
        pausedCount: 2,
        startingMrr: 10000,
        newMrr: 1500,
        expansionMrr: 400,
        contractionMrr: 200,
        churnedMrr: 500,
        actualEndingActive: 111,
      })
    : null;

  return (
    <details className="mt-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Kohort, yapı farkı ve ilişki inceleme")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("M1 elde tutma")}: %{Math.round((cohortDemo.rows[0]?.m1RetentionRate ?? 0) * 100)}</span>
          <span>{t("Yapı uyumlu")}: {diffDemo.compatibleForSharedSelection ? t("Evet") : t("Hayır")}</span>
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
        <div className="border-t border-border/40 pt-2">
          <button
            type="button"
            className="cursor-pointer rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground"
            onClick={() => setShowOpsExamples(prev => !prev)}
          >
            {showOpsExamples ? t("Örnek hesaplamaları gizle") : t("OTIF ve MRR örneğini göster")}
          </button>
          {slaExample && subscriptionExample && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              <span>{t("Sentetik örnek")}</span>
              <span>OTIF: %{Math.round(slaExample.otifRate * 100)} ({t("İptal hariç")}: {slaExample.excludedCancelledIds.length})</span>
              <span>MRR: {subscriptionExample.endingMrr} ({t("Aktif")}: {subscriptionExample.computedEndingActive})</span>
            </div>
          )}
        </div>
        <Suspense fallback={null}>
          <Wave10Toolkit table={table} />
        </Suspense>
        <Suspense fallback={null}>
          <ExtendedLocalToolkits table={table} />
        </Suspense>
      </div>
    </details>
  );
}
