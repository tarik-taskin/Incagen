// TASK-0041/111-130, 0042/011-030, 0043/011-020: Seçili tablo önizlemesinde yerel kategori, eksik değer, sütun anlamı, indirim ve iade araçları.
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { findCategoryVariants } from "../files/category-cleanup";
import { analyzeMissingValueImpact } from "../files/missing-values";
import { suggestColumnSemantics } from "../files/import-semantics";
import { computeDiscountAnalysis } from "../files/discount-analysis";
import { computeReturnsTracking } from "../files/returns-tracking";

interface Wave4ToolsControlProps {
  table: AnalysisTable;
}

// Kullanıcıya kategori varyantı, eksik değer payda etkisi, sütun anlamı önerisi ve indirim/iade kontrolünü yerelde sunar.
export function Wave4ToolsControl({ table }: Wave4ToolsControlProps) {
  useLocale();
  const [selectedCol, setSelectedCol] = useState(0);
  const [qty, setQty] = useState("3");
  const [listPrice, setListPrice] = useState("100");
  const [discPct, setDiscPct] = useState("10");
  const [soldQty, setSoldQty] = useState("10");
  const [retQty, setRetQty] = useState("2");

  const rows = (table.sampleRows ?? []).map(row => row.values);
  if (rows.length === 0 || table.columns.length === 0) return null;

  const colIdx = Math.min(selectedCol, table.columns.length - 1);
  const colName = table.columns[colIdx] ?? "";
  const colValues = rows.map(r => r[colIdx]);
  const variants = findCategoryVariants(colValues);
  const missing = analyzeMissingValueImpact(table.columns, rows, { measureColumn: colIdx });
  const semantics = suggestColumnSemantics(colName, colValues);

  const discount = computeDiscountAnalysis([
    {
      id: "sample",
      quantity: Math.max(0, Number(qty) || 0),
      listUnitPrice: Math.max(0, Number(listPrice) || 0),
      lineDiscountRate: Math.max(0, Math.min(1, (Number(discPct) || 0) / 100)),
    },
  ]);
  const returns = computeReturnsTracking(
    [{ orderId: "S1", month: "2026-01", quantity: Math.max(0, Number(soldQty) || 0), unitPrice: 100 }],
    [{ orderId: "S1", month: "2026-02", quantity: Math.max(0, Number(retQty) || 0), reason: "Genel", kind: "refund", processed: true }],
  );

  return (
    <details className="mt-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Kategori, eksik değer ve sütun önerileri")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1">
            <span>{t("İncelenen sütun")}</span>
            <select
              aria-label={t("İncelenen sütun")}
              className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={colIdx}
              onChange={e => setSelectedCol(Number(e.target.value))}
            >
              {table.columns.map((col, idx) => (
                <option key={`${col}-${idx}`} value={idx}>{col}</option>
              ))}
            </select>
          </label>
          <span>{t("Önerilen rol")}: {semantics.suggestedRoles.join(", ")}</span>
          {semantics.headerContentConflict && (
            <span className="font-medium text-amber-800 dark:text-amber-200">{t("Başlık ve içerik çelişkisi")}</span>
          )}
          {semantics.sampleExamples.length > 0 && (
            <span>{t("Örnekler")}: {semantics.sampleExamples.join(" · ")}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("Kategori varyantı")}: {variants.length}</span>
          <span>{t("Boş satır")}: {missing.blankRowIndices.length}</span>
          <span>{t("Boşluklu hücre")}: {missing.whitespaceOnlyCells.length}</span>
          <span>{t("Gerçek sıfır")}: {missing.genuineZeroCount}</span>
          <span>{t("Geçerli / dışlanan")}: {missing.averageDenominatorImpact.validCount} / {missing.averageDenominatorImpact.missingExcluded}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
          <span className="font-medium text-foreground">{t("İndirim")}:</span>
          <label className="inline-flex items-center gap-1">
            <span>{t("Adet")}</span>
            <input aria-label={t("İndirim adet")} type="number" className="w-14 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground tabular-nums" value={qty} onChange={e => setQty(e.target.value)} />
          </label>
          <label className="inline-flex items-center gap-1">
            <span>{t("Liste fiyatı")}</span>
            <input aria-label={t("Liste fiyatı")} type="number" className="w-16 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground tabular-nums" value={listPrice} onChange={e => setListPrice(e.target.value)} />
          </label>
          <label className="inline-flex items-center gap-1">
            <span>%</span>
            <input aria-label={t("İndirim oranı")} type="number" className="w-14 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground tabular-nums" value={discPct} onChange={e => setDiscPct(e.target.value)} />
          </label>
          <span>{t("Net")}: {discount.netTotal} ({t("İndirim")}: {discount.lineDiscountTotal})</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">{t("İade")}:</span>
          <label className="inline-flex items-center gap-1">
            <span>{t("Satış adedi")}</span>
            <input aria-label={t("Satış adedi")} type="number" className="w-14 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground tabular-nums" value={soldQty} onChange={e => setSoldQty(e.target.value)} />
          </label>
          <label className="inline-flex items-center gap-1">
            <span>{t("İade adedi")}</span>
            <input aria-label={t("İade adedi")} type="number" className="w-14 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground tabular-nums" value={retQty} onChange={e => setRetQty(e.target.value)} />
          </label>
          <span>{t("İade oranı")}: %{Math.round(returns.qtyReturnRate * 100)} · {t("Kalan adet")}: {returns.remainingQty}</span>
        </div>
      </div>
    </details>
  );
}
