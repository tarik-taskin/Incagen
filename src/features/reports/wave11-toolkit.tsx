// TASK-0041/181-200, 0042/121-150, 0043/121-160, D2: Gerçek tarih ve katı sayısal sütunlara dayalı oran, yüzdelik ve hareketli ölçümler.
import { lazy, Suspense, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { extractPhysicalNumericSeries, findRealDateColumn, findRealNumericColumn } from "../files/strict-table-values";
import {
  buildDensityGrid2D,
  computePercentileRanks,
  computeRatioComparison,
  computeRollingMetrics,
} from "../files/wave11-analytics";

const Wave12Toolkit = lazy(() => import("./wave12-toolkit"));

interface Wave11ToolkitProps {
  table: AnalysisTable;
}

// Tarih sütunu yoksa sahte 2026-01 tarihleri veya YTD üretmez; iki sayısal sütun yoksa oran/2B hesaplamaz.
export default function Wave11Toolkit({ table }: Wave11ToolkitProps) {
  useLocale();
  const [windowDays, setWindowDays] = useState(2);

  const firstNumIdx = findRealNumericColumn(table);
  const secondNumIdx = firstNumIdx >= 0 ? findRealNumericColumn(table, firstNumIdx) : -1;
  const dateColIdx = findRealDateColumn(table);

  const firstSeries = firstNumIdx >= 0 ? extractPhysicalNumericSeries(table, firstNumIdx) : null;
  const numericValues = (firstSeries?.validPoints ?? []).map(p => ({ id: `R${p.row}`, value: p.value }));
  const percentiles = computePercentileRanks(numericValues, 50);

  const hasTwoNumericCols = firstNumIdx >= 0 && secondNumIdx >= 0;
  const secondSeries = hasTwoNumericCols ? extractPhysicalNumericSeries(table, secondNumIdx) : null;
  const pairedRows = hasTwoNumericCols && firstSeries && secondSeries
    ? (table.sampleRows ?? []).map(r => {
        const num = firstSeries.validPoints.find(p => p.row === r.row)?.value ?? null;
        const den = secondSeries.validPoints.find(p => p.row === r.row)?.value ?? null;
        return { num, den };
      })
    : [];

  const ratio = hasTwoNumericCols ? computeRatioComparison(pairedRows) : null;
  const grid = hasTwoNumericCols
    ? buildDensityGrid2D(pairedRows.map(p => ({ x: p.num, y: p.den })), 2, 2)
    : null;

  // Yalnız gerçek tarih sütunu mevcutsa hareketli metrik ve YTD hesaplanır.
  const rolling = dateColIdx >= 0 && firstSeries
    ? computeRollingMetrics(
        firstSeries.validPoints.map(p => ({
          date: String((table.sampleRows ?? []).find(r => r.row === p.row)?.values[dateColIdx] ?? "").trim(),
          value: p.value,
          rowRef: p.row,
        })).filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date)),
        windowDays,
      )
    : null;

  return (
    <details className="mt-2 border-t border-border/40 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Oran, yüzdelik ve stok sayımı")}</summary>
      <div className="mt-2 space-y-2">
        {!firstSeries || firstSeries.validCount === 0 ? (
          <span>{t("Gerekli sütunlar bulunamadı")}</span>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span>{t("Önizleme")}: {firstSeries.sampleCount}/{firstSeries.totalTableRows}</span>
              <span>P50: {percentiles.thresholdValue ?? "—"}</span>
              {rolling ? (
                <>
                  <label className="inline-flex items-center gap-1">
                    <span>{t("Pencere")}</span>
                    <select
                      aria-label={t("Pencere")}
                      className="rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground"
                      value={windowDays}
                      onChange={e => setWindowDays(Number(e.target.value))}
                    >
                      {[2, 7, 30].map(w => (
                        <option key={w} value={w}>{w}</option>
                      ))}
                    </select>
                  </label>
                  <span>YTD: {rolling.points.at(-1)?.ytd ?? "—"}</span>
                </>
              ) : (
                <span>{t("Tarih sütunu yok")}</span>
              )}
            </div>
            {ratio && grid ? (
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <span>Σ/Σ: {ratio.ratioOfTotals ?? "—"}</span>
                <span>Avg(r): {ratio.averageOfRatios ?? "—"}</span>
                <span>2B: {grid.totalInCells}/{grid.validPairs}</span>
                <span>{t("Ücretli iş")}: 0</span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <span>{t("Gerekli sütunlar bulunamadı")}</span>
                <span>{t("Ücretli iş")}: 0</span>
              </div>
            )}
          </>
        )}
        <Suspense fallback={null}>
          <Wave12Toolkit table={table} />
        </Suspense>
      </div>
    </details>
  );
}
