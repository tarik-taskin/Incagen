// TASK-0042/071-080, 0043/071-080, 0043/161-170: Tembel yüklenen yerel analiz araçları (kohort, yapı farkı, ilişki inceleme).
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { computeCustomerCohorts } from "../files/customer-cohorts";
import { compareSheetStructures } from "../files/sheet-structure-diff";
import { inspectCorrelation } from "../files/correlation-inspector";

interface LocalAnalysisToolkitProps {
  table: AnalysisTable;
}

// Kohort elde tutma, sayfa yapı farkı ve Pearson/Spearman ilişki özetini yalnız kullanıcı açtığında yerelde gösterir.
export default function LocalAnalysisToolkit({ table }: LocalAnalysisToolkitProps) {
  useLocale();
  const [leftCol, setLeftCol] = useState(0);
  const [rightCol, setRightCol] = useState(Math.min(1, Math.max(0, table.columns.length - 1)));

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
      </div>
    </details>
  );
}
