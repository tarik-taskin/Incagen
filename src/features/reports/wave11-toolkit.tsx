// TASK-0041/181-200, 0042/121-150, 0043/121-160: Tembel yüklenen hareketli ölçümler, hedef, oran/yüzdelik, 2B yoğunluk ve stok sayım/SKT/kapsama araçları.
import { lazy, Suspense, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import {
  buildDensityGrid2D,
  computePercentileRanks,
  computeRatioComparison,
  computeRollingMetrics,
  evaluateTargets,
} from "../files/wave11-analytics";
import { computeDaysOfCover, inspectBatchExpiries, reconcilePhysicalCount } from "../files/wave11-metrics";

const Wave12Toolkit = lazy(() => import("./wave12-toolkit"));

interface Wave11ToolkitProps {
  table: AnalysisTable;
}

// Kullanıcı açtığında yerelde çalışan (0 ücretli iş) hareketli ortalama, oran karşılaştırma, yüzdelik, 2B yoğunluk ve stok metriklerini gösterir.
export default function Wave11Toolkit({ table }: Wave11ToolkitProps) {
  useLocale();
  const [windowDays, setWindowDays] = useState(2);
  const [showStockSamples, setShowStockSamples] = useState(false);

  const rows = (table.sampleRows ?? []).map(r => r.values);
  const numCols = table.columns
    .map((name, idx) => ({ name, idx }))
    .filter(({ idx }) => rows.some(r => typeof r[idx] === "number" || (typeof r[idx] === "string" && r[idx] !== "" && Number.isFinite(Number(r[idx])))));

  const firstNumIdx = numCols[0]?.idx ?? -1;
  const secondNumIdx = numCols[1]?.idx ?? firstNumIdx;
  const numericValues = firstNumIdx >= 0
    ? rows.map((r, i) => ({ id: `R${i + 2}`, value: Number(r[firstNumIdx]) })).filter(x => Number.isFinite(x.value))
    : [];

  const percentiles = computePercentileRanks(numericValues, 50);
  const ratio = computeRatioComparison(
    firstNumIdx >= 0 && secondNumIdx >= 0
      ? rows.map(r => ({ num: Number(r[firstNumIdx]), den: Number(r[secondNumIdx]) }))
      : [{ num: 1, den: 2 }, { num: 9, den: 10 }],
  );
  const grid = buildDensityGrid2D(
    firstNumIdx >= 0 && secondNumIdx >= 0
      ? rows.map(r => ({ x: Number(r[firstNumIdx]), y: Number(r[secondNumIdx]) }))
      : [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    2,
    2,
  );
  const rolling = computeRollingMetrics(
    numericValues.map((v, i) => ({ date: `2026-01-${String(Math.min(28, i + 1)).padStart(2, "0")}`, value: v.value, rowRef: i + 2 })),
    windowDays,
  );
  const targets = evaluateTargets([
    { group: table.columns[firstNumIdx] ?? "M1", actual: numericValues.reduce((s, x) => s + x.value, 0), target: 100, unit: "" },
  ]);

  const stockSamples = showStockSamples
    ? {
        count: reconcilePhysicalCount([
          { sku: "A", bin: "R1", expectedQty: 10, countedQty: 12 },
          { sku: "B", bin: "R2", expectedQty: 10, countedQty: 7 },
          { sku: "C", bin: "R3", expectedQty: 5, countedQty: null },
        ]),
        exp: inspectBatchExpiries(
          [
            { sku: "A", lot: "L1", warehouse: "W1", expiryDate: "2026-01-05", qty: 4 },
            { sku: "B", lot: "L2", warehouse: "W2", expiryDate: "2025-12-20", qty: 2 },
          ],
          "2026-01-01",
        ),
        cover: computeDaysOfCover([
          { date: "2026-01-01", endingBalance: 0, dailyOutflow: 2 },
          { date: "2026-01-02", endingBalance: 10, dailyOutflow: 2 },
        ]),
      }
    : null;

  return (
    <details className="mt-2 border-t border-border/40 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Oran, yüzdelik ve stok sayımı")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1">
            <span>Pencere</span>
            <select
              aria-label="Pencere"
              className="rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground"
              value={windowDays}
              onChange={e => setWindowDays(Number(e.target.value))}
            >
              {[2, 7, 30].map(w => (
                <option key={w} value={w}>{w}g</option>
              ))}
            </select>
          </label>
          <span>YTD: {rolling.points.at(-1)?.ytd ?? 0}</span>
          <span>P50: {percentiles.thresholdValue ?? "—"}</span>
          <span>2B: {grid.totalInCells}/{grid.validPairs}</span>
          <span>{targets.rows[0]?.attainmentPct !== null && targets.rows[0]?.attainmentPct !== undefined ? `%${targets.rows[0].attainmentPct}` : "—"}</span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>Σ/Σ: {ratio.ratioOfTotals ?? "—"}</span>
          <span>Avg(r): {ratio.averageOfRatios ?? "—"}</span>
          <span>{t("Ücretli iş")}: 0</span>
        </div>
        <div>
          <button
            type="button"
            className="cursor-pointer rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground"
            onClick={() => setShowStockSamples(prev => !prev)}
          >
            {t("Sentetik örnek")}
          </button>
          {stockSamples && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              <span>Δ: +{stockSamples.count.overage[0]?.diff ?? 0} / {stockSamples.count.shortage[0]?.diff ?? 0}</span>
              <span>SKT≤7g: {stockSamples.exp.due7DaysQty}</span>
              <span>Cover: {stockSamples.cover.daysOfCover ?? "—"}g</span>
            </div>
          )}
        </div>
        <Suspense fallback={null}>
          <Wave12Toolkit table={table} />
        </Suspense>
      </div>
    </details>
  );
}
