// TASK-0041/161-180, 0042/101-120, 0043/101-120, D1-D2: Gerçek sütunlara dayalı yerel ölçüm önerisi, filtre ve takvim.
import { lazy, Suspense, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { findRealDateColumn, findRealNumericColumn, parseStrictNumericCell } from "../files/strict-table-values";
import { evaluateFilterGroup, suggestLocalMetrics, type ColumnDescriptor } from "../files/exploration-and-filters";
import { buildPeriodCalendar } from "../files/order-reconciliation-and-calendar";

const Wave11Toolkit = lazy(() => import("./wave11-toolkit"));

interface Wave10ToolkitProps {
  table: AnalysisTable;
}

// Kullanıcı açtığında yalnız gerçek tablo satırlarıyla çalışan (0 ücretli iş) filtre, ölçüm önerisi ve takvim araçlarını gösterir.
export default function Wave10Toolkit({ table }: Wave10ToolkitProps) {
  useLocale();
  const [filterText, setFilterText] = useState("");
  const [negateFilter, setNegateFilter] = useState(false);
  const [filterDisabled, setFilterDisabled] = useState(false);
  const [fiscalMonth, setFiscalMonth] = useState(1);

  const rows = (table.sampleRows ?? []).map(r => r.values);
  const dateColIdx = findRealDateColumn(table);
  const numColIdx = findRealNumericColumn(table);
  const columns: ColumnDescriptor[] = table.columns.map((name, idx) => {
    const nonEmpty = rows.map(r => r[idx]).filter(v => v !== null && v !== undefined && String(v).trim() !== "");
    if (idx === dateColIdx) return { name, kind: "date" };
    if (nonEmpty.length > 0 && nonEmpty.every(v => parseStrictNumericCell(v) !== null)) return { name, kind: "numeric" };
    return { name, kind: "category" };
  });

  const metricInfo = suggestLocalMetrics(columns, rows);
  const textColIdx = Math.max(0, columns.findIndex(c => c.kind === "category"));
  const filterResult = evaluateFilterGroup(
    rows,
    filterText.trim()
      ? [{
          id: "f1",
          columnIndex: textColIdx,
          columnName: columns[textColIdx]?.name ?? "",
          operator: "contains",
          value: filterText.trim(),
          negate: negateFilter,
          disabled: filterDisabled,
        }]
      : [],
    "all",
  );

  // Tarih sütunu yoksa sahte 2024 takvimi üretilmez.
  const calendarEntries = dateColIdx >= 0
    ? rows
        .map(r => ({
          date: String(r[dateColIdx] ?? "").trim(),
          value: numColIdx >= 0 ? (parseStrictNumericCell(r[numColIdx]) ?? 0) : 1,
        }))
        .filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date))
    : [];
  const calendar = calendarEntries.length > 0
    ? buildPeriodCalendar(calendarEntries, { weekStartsOn: 1, fiscalYearStartMonth: fiscalMonth })
    : null;

  return (
    <details className="mt-2 border-t border-border/40 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Stok, takvim ve filtre araçları")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("Ücretli iş")}: {metricInfo.paidJobsTriggered}</span>
          <span>
            {metricInfo.suggestions.filter(s => s.computable).length}/{metricInfo.suggestions.length} {t("Aktif")}
          </span>
          {metricInfo.suggestions[0]?.sampleSummary && (
            <span>{metricInfo.suggestions[0].sampleSummary}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
          <input
            type="text"
            aria-label={t("Filtre")}
            placeholder={columns[textColIdx]?.name ?? t("Filtre")}
            className="w-28 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={filterText}
            onChange={e => setFilterText(e.target.value)}
          />
          <label className="inline-flex items-center gap-1">
            <input type="checkbox" checked={negateFilter} onChange={e => setNegateFilter(e.target.checked)} />
            <span>NOT</span>
          </label>
          <label className="inline-flex items-center gap-1">
            <input type="checkbox" checked={filterDisabled} onChange={e => setFilterDisabled(e.target.checked)} />
            <span>{t("Hayır")}</span>
          </label>
          <span>{t("Eşleşen satır")}: {filterResult.matchedIndices.length}/{rows.length}</span>
          <span className="truncate">{filterResult.summaryText}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
          {calendar ? (
            <>
              <label className="inline-flex items-center gap-1">
                <span>{t("Mali yıl başı")}</span>
                <select
                  aria-label={t("Mali yıl başı")}
                  className="rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground"
                  value={fiscalMonth}
                  onChange={e => setFiscalMonth(Number(e.target.value))}
                >
                  {[1, 4, 7, 10].map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>
              <span>{t("Eksik ay")}: {calendar.missingMonths.length ? calendar.missingMonths.join(", ") : "—"}</span>
              {calendar.hasLeapDay && <span>29/02</span>}
            </>
          ) : (
            <span>{t("Tarih sütunu yok")}</span>
          )}
        </div>
        <Suspense fallback={null}>
          <Wave11Toolkit table={table} />
        </Suspense>
      </div>
    </details>
  );
}
