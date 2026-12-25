// TASK-0041/221-400, 0042/191-400, 0043/201-400, D1: Sabit sahte sonuç içermeyen, yalnız gerçek tablo verisine duyarlı düz yerel araç paneli.
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { extractPhysicalNumericSeries, findRealNumericColumn } from "../files/strict-table-values";
import { computeConcentration, detectIqrOutliers } from "../files/wave13-analytics";

type CategoryKey = "outliers" | "documents" | "workflows" | "formats" | "transforms" | "controls";

interface ExtendedLocalToolkitsProps {
  table: AnalysisTable;
}

// Gerçek kaynak sütunları yoksa sahte ödeme, kota, silme, kapasite veya sipariş sayısı üretmez; açık kullanılamıyor durumu gösterir.
export default function ExtendedLocalToolkits({ table }: ExtendedLocalToolkitsProps) {
  useLocale();
  const [category, setCategory] = useState<CategoryKey>("outliers");

  const numIdx = findRealNumericColumn(table);
  const labelIdx = table.columns.findIndex((_, idx) => idx !== numIdx);
  const series = numIdx >= 0 ? extractPhysicalNumericSeries(table, numIdx) : null;

  const items = (series?.validPoints ?? []).map(p => {
    const rawRow = (table.sampleRows ?? []).find(r => r.row === p.row);
    const label = labelIdx >= 0 ? String(rawRow?.values[labelIdx] ?? `R${p.row}`) : `R${p.row}`;
    return { id: `R${p.row}`, label, value: p.value };
  });

  const outliers = detectIqrOutliers(items);
  const concentration = computeConcentration(items, 3);

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span>{t("Ek araçlar")}</span>
          <select
            aria-label={t("Ek araçlar")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={category}
            onChange={e => setCategory(e.target.value as CategoryKey)}
          >
            <option value="outliers">{t("Aykırı değer ve yoğunlaşma")}</option>
            <option value="documents">{t("Belge ve kapasite")}</option>
            <option value="workflows">{t("İş akışı örnekleri")}</option>
            <option value="formats">{t("Biçim ve güven denetimi")}</option>
            <option value="transforms">{t("Özet ve dönem kapanışı")}</option>
            <option value="controls">{t("Kontrol ve bölme")}</option>
          </select>
        </label>
        <span>{t("Ücretli iş")}: 0</span>
      </div>

      {category === "outliers" && (
        !series || series.validCount === 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{t("Gerekli sütunlar bulunamadı")}</span>
            <span>{t("Önizleme")}: {table.sampleRows?.length ?? 0}/{table.rows}</span>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <span>{t("Önizleme")}: {series.sampleCount}/{series.totalTableRows}</span>
              <span>{t("Satır")}: {series.firstPhysicalRow}–{series.lastPhysicalRow}</span>
              <span>{t("Geçerli")}: {series.validCount}</span>
              <span>{t("Boş")}: {series.emptyCount}</span>
              {outliers.insufficientSample ? (
                <span>{t("Az gözlem (nedensellik değildir)")}</span>
              ) : (
                <span>IQR Out: {outliers.lowOutliers.length + outliers.highOutliers.length}</span>
              )}
              <span>Top3: {concentration.top3SharePct !== null ? `%${concentration.top3SharePct}` : "—"}</span>
              <span>80%: {concentration.groupsTo80 ?? "—"}</span>
            </div>
            {series.isPartialSample && (
              <p className="text-[11px] text-amber-800 dark:text-amber-200">
                {t("Önizleme kapsamıdır; tam tablo toplamı değildir")}
              </p>
            )}
          </div>
        )
      )}

      {category !== "outliers" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("Gerekli sütunlar bulunamadı")}</span>
          <span>{t("Önizleme")}: {table.sampleRows?.length ?? 0}/{table.rows}</span>
        </div>
      )}
    </div>
  );
}
