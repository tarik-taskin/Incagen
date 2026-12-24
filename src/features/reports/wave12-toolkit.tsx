// TASK-0041/201-220, 0042/151-190, 0043/171-200: Tembel yüklenen hesap defteri, dağılım/IQR, tedarik/BOM/üretim verimi, gün içi desen ve senaryo araçları.
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import {
  analyzeIntradayHours,
  buildAuditLedger,
  compareReferencePeriods,
  evaluateScenario,
  inspectDistribution,
} from "../files/wave12-analytics";
import {
  allocateLandedUnitPrices,
  computeProductionYield,
  explodeBom,
  reconcilePurchaseOrders,
} from "../files/wave12-operations";

interface Wave12ToolkitProps {
  table: AnalysisTable;
}

// Kullanıcı açtığında yerelde çalışan (0 ücretli iş) hesap defteri, dağılım, senaryo ve üretim/tedarik örneklerini gösterir.
export default function Wave12Toolkit({ table }: Wave12ToolkitProps) {
  useLocale();
  const [revDeltaPct, setRevDeltaPct] = useState(10);
  const [showOps, setShowOps] = useState(false);

  const rows = (table.sampleRows ?? []).map(r => r.values);
  const numIdx = table.columns.findIndex((_, idx) => rows.some(r => Number.isFinite(Number(r[idx])) && String(r[idx] ?? "").trim() !== ""));
  const vals = numIdx >= 0 ? rows.map((r, i) => ({ rowRef: i + 2, value: Number(r[numIdx]) })).filter(x => Number.isFinite(x.value)) : [];

  const ledger = buildAuditLedger(vals, 5);
  const dist = inspectDistribution(vals.map(v => v.value), 3);
  const scen = evaluateScenario({
    revenue: ledger.roundedSum > 0 ? ledger.roundedSum : 1000,
    fixedCost: 200,
    variableCost: 500,
    revenueDeltaPct: revDeltaPct,
    variableDeltaPct: 0,
  });
  const intra = analyzeIntradayHours([{ hour: 9, count: 5 }, { hour: 10, count: 8 }, { hour: 11, count: 7 }], [9, 10, 11]);
  const ref = compareReferencePeriods(
    { startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2026, 0, 10), total: 120 },
    { startMs: Date.UTC(2025, 11, 22), endMs: Date.UTC(2025, 11, 31), total: 100 },
  );

  const ops = showOps
    ? {
        pos: reconcilePurchaseOrders([{ poId: "PO1", orderedQty: 10, receivedQty: 6, closed: true }]),
        landed: allocateLandedUnitPrices([{ sku: "A", currency: "TRY", packPrice: 100, unitsPerPack: 10, discountPct: 10, weightKg: 5, qty: 10 }], 50),
        bom: explodeBom("P", 2, [{ parent: "P", component: "C", qtyPerParent: 3, scrapPct: 10 }]),
        yield: computeProductionYield({ goodQty: 100, defectQty: 10, reworkQty: 15, shiftMinutes: 480, downtimes: [{ startMin: 60, endMin: 120 }, { startMin: 90, endMin: 180 }] }),
      }
    : null;

  return (
    <details className="mt-2 border-t border-border/40 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Dağılım, senaryo ve üretim")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>Σ: {ledger.roundedSum} ({ledger.includedCount})</span>
          <span>IQR: {dist.iqr ?? "—"}</span>
          <span>Med: {dist.median ?? "—"}</span>
          <span>Peak3h: {intra.peak3HourSum}</span>
          <span>ΔRef: %{ref.changePct ?? "—"}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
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
          <span>{t("Sentetik örnek")}: {scen.scenarioProfit} ({scen.profitDelta >= 0 ? "+" : ""}{scen.profitDelta})</span>
        </div>
        <div>
          <button
            type="button"
            className="cursor-pointer rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground"
            onClick={() => setShowOps(prev => !prev)}
          >
            {t("Üretim ve tedarik")}
          </button>
          {ops && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              <span>PO: {ops.pos[0]?.pendingQty}</span>
              <span>Unit: {ops.landed.items[0]?.landedUnitPrice}</span>
              <span>BOM C: {ops.bom.components.C}</span>
              <span>FPY: %{Math.round(ops.yield.fpy * 100)}</span>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}
