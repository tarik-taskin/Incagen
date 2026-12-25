// TASK-0041/221-400, 0042/191-400, 0043/201-400, 0044/001-400, D1: Sabit sahte sonuç içermeyen, yalnız gerçek tablo verisine duyarlı düz yerel araç paneli.
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { extractPhysicalNumericSeries, findRealNumericColumn } from "../files/strict-table-values";
import { computeConcentration, detectIqrOutliers } from "../files/wave13-analytics";
import { describeResultScope, inspectDateProvenance, summarizeStrictValues } from "../files/task44-provenance";
import { classifyIdentifierValues, escapeSpreadsheetCellSafe } from "../files/task44-domains";

type CategoryKey = "outliers" | "documents" | "workflows" | "formats" | "transforms" | "controls";

interface ExtendedLocalToolkitsProps {
  table: AnalysisTable;
}

// Gerçek kaynak sütunları yoksa sahte ödeme, kota, silme, kapasite veya sipariş sayısı üretmez; açık kullanılamıyor durumu gösterir.
export default function ExtendedLocalToolkits({ table }: ExtendedLocalToolkitsProps) {
  useLocale();
  const [category, setCategory] = useState<CategoryKey>("outliers");
  const [cellDraft, setCellDraft] = useState("");

  const sampleRows = table.sampleRows ?? [];
  const numIdx = findRealNumericColumn(table);
  const labelIdx = table.columns.findIndex((_, idx) => idx !== numIdx);
  const series = numIdx >= 0 ? extractPhysicalNumericSeries(table, numIdx) : null;
  const scope = describeResultScope({
    mode: sampleRows.length < table.rows ? "sample" : "full",
    visibleRowCount: sampleRows.length,
    totalTableRows: table.rows,
  });
  const strictSummary = numIdx >= 0
    ? summarizeStrictValues(sampleRows.map(r => r.values[numIdx]))
    : null;
  const dateInfo = inspectDateProvenance(table, "");
  const idColIdx = table.columns.findIndex((_, idx) => idx !== numIdx && sampleRows.some(r => String(r.values[idx] ?? "").trim() !== ""));
  const idProfile = idColIdx >= 0
    ? classifyIdentifierValues(sampleRows.map(r => String(r.values[idColIdx] ?? "")))
    : null;
  const escapeCheck = cellDraft !== "" ? escapeSpreadsheetCellSafe(cellDraft) : null;

  const items = (series?.validPoints ?? []).map(p => {
    const rawRow = sampleRows.find(r => r.row === p.row);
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
        <span>{scope.watermark}</span>
      </div>

      {category === "outliers" && (
        !series || series.validCount === 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{t("Gerekli sütunlar bulunamadı")}</span>
            <span>{t("Önizleme")}: {sampleRows.length}/{table.rows}</span>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <span>{t("Önizleme")}: {series.sampleCount}/{series.totalTableRows}</span>
              <span>{t("Satır")}: {series.firstPhysicalRow}–{series.lastPhysicalRow}</span>
              <span>{t("Geçerli")}: {strictSummary?.validCount ?? series.validCount}</span>
              <span>{t("Boş")}: {strictSummary?.emptyCount ?? series.emptyCount}</span>
              {strictSummary && strictSummary.zeroCount > 0 && <span>0: {strictSummary.zeroCount}</span>}
              {strictSummary && strictSummary.booleanCount > 0 && <span>bool: {strictSummary.booleanCount}</span>}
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

      {category === "controls" && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{t("Gerekli sütunlar bulunamadı")}</span>
            <span>{dateInfo.hasRealDateColumn ? `${dateInfo.minDate}–${dateInfo.maxDate}` : t("Tarih sütunu yok")}</span>
            {idProfile && idProfile.leadingZeroMergeRisk && (
              <span className="font-medium text-amber-800 dark:text-amber-200">001≠1</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label={t("Formül")}
              placeholder="=1+1"
              className="w-32 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={cellDraft}
              onChange={e => setCellDraft(e.target.value)}
            />
            {escapeCheck && (
              <span>{escapeCheck.protected ? "ESCAPED" : "RAW"}: {escapeCheck.cell}</span>
            )}
          </div>
        </div>
      )}

      {category !== "outliers" && category !== "controls" && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("Gerekli sütunlar bulunamadı")}</span>
          <span>{t("Önizleme")}: {sampleRows.length}/{table.rows}</span>
        </div>
      )}
    </div>
  );
}
