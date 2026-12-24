// TASK-0041/161-180, 0042/101-120, 0043/101-120: Tembel yüklenen stok defteri, transfer, sipariş-ödeme mutabakatı, takvim, yerel ölçüm önerisi ve filtre araçları.
import { lazy, Suspense, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { computeInventoryLedger, reconcileWarehouseTransfers } from "../files/inventory-ledger";
import { evaluateFilterGroup, suggestLocalMetrics, type ColumnDescriptor } from "../files/exploration-and-filters";
import { buildPeriodCalendar, reconcileOrdersAndPayments } from "../files/order-reconciliation-and-calendar";

const Wave11Toolkit = lazy(() => import("./wave11-toolkit"));

interface Wave10ToolkitProps {
  table: AnalysisTable;
}

// Kullanıcı açtığında yalnız yerelde çalışan (0 ücretli iş) filtre, ölçüm önerisi, takvim ve stok/transfer örneklerini gösterir.
export default function Wave10Toolkit({ table }: Wave10ToolkitProps) {
  useLocale();
  const [filterText, setFilterText] = useState("");
  const [negateFilter, setNegateFilter] = useState(false);
  const [filterDisabled, setFilterDisabled] = useState(false);
  const [fiscalMonth, setFiscalMonth] = useState(1);
  const [showOpsSample, setShowOpsSample] = useState(false);

  const rows = (table.sampleRows ?? []).map(r => r.values);
  const columns: ColumnDescriptor[] = table.columns.map((name, idx) => {
    const sample = rows.map(r => r[idx]).filter(v => v !== null && v !== undefined && String(v).trim() !== "");
    const allDates = sample.length > 0 && sample.every(v => /^\d{4}-\d{2}-\d{2}$/.test(String(v)));
    const allNumbers = sample.length > 0 && sample.every(v => Number.isFinite(Number(v)));
    return { name, kind: allDates ? "date" : allNumbers ? "numeric" : "category" };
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

  // Tarih sütunu varsa gerçek değerlerle takvim üretir; yoksa sentetik takvim örneği gösterir.
  const dateColIdx = columns.findIndex(c => c.kind === "date");
  const numColIdx = columns.findIndex(c => c.kind === "numeric");
  const calendarEntries = dateColIdx >= 0
    ? rows.map(r => ({ date: String(r[dateColIdx] ?? ""), value: numColIdx >= 0 ? Number(r[numColIdx]) || 0 : 1 }))
    : [
        { date: "2024-01-10", value: 10 },
        { date: "2024-02-29", value: 20 },
        { date: "2024-04-05", value: 30 },
      ];
  const calendar = buildPeriodCalendar(calendarEntries, { weekStartsOn: 1, fiscalYearStartMonth: fiscalMonth });

  const opsSample = showOpsSample
    ? {
        ledger: computeInventoryLedger([
          { rowId: "r1", warehouse: "W1", sku: "A", date: "2026-01-01", type: "opening", qty: 100, unit: "pcs" },
          { rowId: "r2", warehouse: "W1", sku: "A", date: "2026-01-02", type: "in", qty: 35, unit: "pcs", deliveryNoteId: "N1" },
          { rowId: "r3", warehouse: "W1", sku: "A", date: "2026-01-03", type: "out", qty: 42, unit: "pcs" },
        ]),
        transfers: reconcileWarehouseTransfers(
          [
            { transferId: "T1", direction: "dispatch", fromWarehouse: "W1", toWarehouse: "W2", qty: 20, dateMs: Date.UTC(2026, 0, 10), period: "2026-01" },
            { transferId: "T1", direction: "receipt", fromWarehouse: "W1", toWarehouse: "W2", qty: 12, dateMs: Date.UTC(2026, 0, 13), period: "2026-01" },
          ],
          "2026-01",
        ),
        orders: reconcileOrdersAndPayments(
          [
            { orderId: "O1", amount: 100, currency: "TRY", dueDateMs: Date.UTC(2026, 0, 1) },
            { orderId: "O2", amount: 50, currency: "USD", dueDateMs: Date.UTC(2026, 0, 1) },
          ],
          [
            { paymentId: "P1", orderId: "O1", amount: 60, currency: "TRY", paidDateMs: Date.UTC(2026, 0, 5) },
            { paymentId: "P2", orderId: "O2", amount: 50, currency: "TRY", paidDateMs: Date.UTC(2026, 0, 5) },
          ],
          Date.UTC(2026, 0, 20),
        ),
      }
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
        </div>

        <div className="border-t border-border/40 pt-2">
          <button
            type="button"
            className="cursor-pointer rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground"
            onClick={() => setShowOpsSample(prev => !prev)}
          >
            {t("Ödeme mutabakatı")}
          </button>
          {opsSample && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              <span>{t("Sentetik örnek")}</span>
              <span>W1::A = {opsSample.ledger.warehouseSkuBalances["W1::A"]}</span>
              <span>T1 = {opsSample.transfers.inTransitTotal}</span>
              <span>O1 = {opsSample.orders.rows[0]?.openBalance}</span>
              <span>{t("Kapsam dışı")}: {opsSample.orders.excludedCurrencyOrderIds.length}</span>
            </div>
          )}
        </div>
        <Suspense fallback={null}>
          <Wave11Toolkit table={table} />
        </Suspense>
      </div>
    </details>
  );
}
