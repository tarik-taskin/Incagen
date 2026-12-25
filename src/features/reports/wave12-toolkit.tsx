// TASK-0041/201-220, 0042/151-190, 0043/171-200, D2: Katı veri kökenli hesap defteri, dağılım/IQR ve senaryo araçları.
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { extractPhysicalNumericSeries, findRealNumericColumn } from "../files/strict-table-values";
import { buildAuditLedger, evaluateScenario, inspectDistribution } from "../files/wave12-analytics";

interface Wave12ToolkitProps {
  table: AnalysisTable;
}

// Gerçek önizleme satırlarını (row.row) ve katı sayısal değerleri kullanır; boşluk/null sıfıra çevrilmez ve sabit taban/örnek uydurmaz.
export default function Wave12Toolkit({ table }: Wave12ToolkitProps) {
  useLocale();
  const [revDeltaPct, setRevDeltaPct] = useState(10);

  const numIdx = findRealNumericColumn(table);
  const series = numIdx >= 0 ? extractPhysicalNumericSeries(table, numIdx) : null;
  const entries = (series?.validPoints ?? []).map(p => ({ rowRef: p.row, value: p.value }));

  const ledger = buildAuditLedger(entries, 5);
  const dist = inspectDistribution(entries.map(v => v.value), 3);

  // Negatif veya sıfır taban yerine kesinlikle 1000 ikame edilmez.
  const canEvaluateScenario = ledger.includedCount > 0 && ledger.roundedSum > 0;
  const scen = canEvaluateScenario
    ? evaluateScenario({
        revenue: ledger.roundedSum,
        fixedCost: 0,
        variableCost: 0,
        revenueDeltaPct: revDeltaPct,
        variableDeltaPct: 0,
      })
    : null;

  return (
    <details className="mt-2 border-t border-border/40 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Dağılım, senaryo ve üretim")}</summary>
      <div className="mt-2 space-y-2">
        {!series || series.validCount === 0 ? (
          <span>{t("Gerekli sütunlar bulunamadı")}</span>
        ) : (
          <>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <span>{t("Önizleme")}: {series.sampleCount}/{series.totalTableRows}</span>
              <span>{t("Satır")}: {series.firstPhysicalRow}–{series.lastPhysicalRow}</span>
              <span>Σ: {ledger.roundedSum} ({ledger.includedCount})</span>
              <span>IQR: {dist.iqr ?? "—"}</span>
              <span>Med: {dist.median ?? "—"}</span>
            </div>
            {series.isPartialSample && (
              <p className="text-[11px] text-amber-800 dark:text-amber-200">
                {t("Önizleme kapsamıdır; tam tablo toplamı değildir")}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
              {canEvaluateScenario && scen ? (
                <>
                  <label className="inline-flex items-center gap-1">
                    <span>Δ%</span>
                    <input
                      type="number"
                      aria-label="Δ%"
                      className="w-14 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground"
                      value={revDeltaPct}
                      onChange={e => setRevDeltaPct(Number(e.target.value) || 0)}
                    />
                  </label>
                  <span>
                    {t("Senaryo")}: {scen.scenarioProfit} ({scen.profitDelta >= 0 ? "+" : ""}{scen.profitDelta})
                  </span>
                </>
              ) : (
                <span>{t("Pozitif taban olmadığı için yüzde senaryosu kapalı")}</span>
              )}
            </div>
          </>
        )}
      </div>
    </details>
  );
}
