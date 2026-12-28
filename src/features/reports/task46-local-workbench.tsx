// TASK-0046/001-400 (C1-C3): Gerçek çok kaynaklı rol/tablo eşleme, üç belge mutabakatı,
// takvim/işlem günü hareketli pencere ve tüm alanlardan dosya adı temizlenmiş tek dosyalı çevrimdışı çıktı.
// Yalnız yerel/emülatör kipinde (localOcrSummaryEnabled) yüklenir; üretim derlemesine girmez.
import { useMemo, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { extractPhysicalNumericSeries, findRealDateColumn, findRealNumericColumn, isValidIsoCalendarDate, parseStrictNumericCell } from "../files/strict-table-values";
import { computeCoverageMatrix, createMultiSourceDraft } from "../files/task46-multi-source";
import { reconcileThreeWayMatch } from "../files/task46-reconciliation";
import { computeRollingWindow, type RollingWindowMode } from "../files/task46-time-analytics";
import { downloadBlob } from "./download-blob";
import { buildOfflineReportPackage } from "./task46-review-export";

type WorkbenchTab = "multi" | "match" | "time" | "export";
type RoleKey = "orders" | "shipments" | "invoices";

interface RoleAssignment {
  tableKey: string;
  keyCol: number;
  qtyCol: number;
}

interface Task46LocalWorkbenchProps {
  table: AnalysisTable;
  tables?: readonly AnalysisTable[];
}

// Tablo ve sayfa ikilisi için sıra bağımsız kararlı anahtar üretir.
function getTableKey(tb: AnalysisTable): string {
  return JSON.stringify([tb.sourceId, tb.sheet ?? ""]);
}

// Tablonun seçili sütunundaki benzersiz boş olmayan anahtarları çıkarır.
function extractKeys(tb: AnalysisTable | undefined, colIndex: number): string[] {
  if (!tb || colIndex < 0 || colIndex >= tb.columns.length) return [];
  return (tb.sampleRows ?? []).map(r => String(r.values[colIndex] ?? "").trim()).filter(Boolean);
}

// Seçili sütundaki katı sayısal değerlerin toplamını ve veri kalitesi sayaçlarını döndürür.
function summarizeRoleQty(tb: AnalysisTable | undefined, colIndex: number) {
  if (!tb || colIndex < 0 || colIndex >= tb.columns.length) {
    return { validCount: 0, emptyCount: 0, invalidCount: 0, sum: null as number | null };
  }
  const series = extractPhysicalNumericSeries(tb, colIndex);
  const sum = series.validCount > 0
    ? Number(series.validPoints.reduce((acc, p) => acc + p.value, 0).toFixed(4))
    : null;
  return {
    validCount: series.validCount,
    emptyCount: series.emptyCount,
    invalidCount: series.invalidCount,
    sum,
  };
}

// Yalnız gerçek tablo satırları ve kullanıcı girdileriyle çalışan, tamamen yerel deneysel çalışma alanı.
export default function Task46LocalWorkbench({ table, tables }: Task46LocalWorkbenchProps) {
  const pool = useMemo(() => {
    const map = new Map<string, AnalysisTable>();
    for (const candidate of tables ?? []) map.set(getTableKey(candidate), candidate);
    map.set(getTableKey(table), table);
    return [...map.values()];
  }, [table, tables]);
  const resetKey = `${getTableKey(table)}:${pool.map(getTableKey).join("|")}`;
  return <Task46LocalWorkbenchInner key={resetKey} table={table} pool={pool} />;
}

function Task46LocalWorkbenchInner({ table, pool }: { table: AnalysisTable; pool: readonly AnalysisTable[] }) {
  useLocale();
  const [tab, setTab] = useState<WorkbenchTab>("multi");
  const primaryKey = getTableKey(table);
  const primaryNumeric = findRealNumericColumn(table, 0);
  const [roles, setRoles] = useState<Record<RoleKey, RoleAssignment | null>>(() => ({
    orders: { tableKey: primaryKey, keyCol: 0, qtyCol: primaryNumeric },
    shipments: null,
    invoices: null,
  }));
  const [dateCol, setDateCol] = useState(() => {
    const idx = findRealDateColumn(table);
    return idx >= 0 ? String(idx) : "";
  });
  const [measureCol, setMeasureCol] = useState(() => {
    const dIdx = findRealDateColumn(table);
    const nIdx = findRealNumericColumn(table, dIdx);
    return nIdx >= 0 ? String(nIdx) : "";
  });
  const [groupCol, setGroupCol] = useState("");
  const [windowDays, setWindowDays] = useState("7");
  const [windowMode, setWindowMode] = useState<RollingWindowMode>("calendar");
  const [includePrivate, setIncludePrivate] = useState(false);

  const tableByKey = useMemo(() => {
    const map = new Map<string, AnalysisTable>();
    for (const tb of pool) map.set(getTableKey(tb), tb);
    return map;
  }, [pool]);

  const roleLabels: Record<RoleKey, string> = {
    orders: "1. dönem",
    shipments: "2. dönem",
    invoices: "Belge",
  };

  // Seçili kaynak rollerinden çok dosyalı taslağı kurar; boş roller eksik olarak raporlanır.
  const draft = useMemo(() => createMultiSourceDraft(t("Kapsam özeti"), [
    { role: "orders", expectedFiles: 1, fileIds: roles.orders ? [roles.orders.tableKey] : [] },
    { role: "shipments", expectedFiles: 1, fileIds: roles.shipments ? [roles.shipments.tableKey] : [] },
    { role: "invoices", expectedFiles: 1, fileIds: roles.invoices ? [roles.invoices.tableKey] : [] },
  ]), [roles]);

  const ordersTable = roles.orders ? tableByKey.get(roles.orders.tableKey) : undefined;
  const shipmentsTable = roles.shipments ? tableByKey.get(roles.shipments.tableKey) : undefined;
  const invoicesTable = roles.invoices ? tableByKey.get(roles.invoices.tableKey) : undefined;

  // C1: İki farklı rol eşlenmediyse kendi kendini ölçmez; kapsam bilinmiyor (null) döner.
  const ordersKeys = useMemo(() => extractKeys(ordersTable, roles.orders?.keyCol ?? -1), [ordersTable, roles.orders?.keyCol]);
  const shipmentsKeys = useMemo(() => extractKeys(shipmentsTable, roles.shipments?.keyCol ?? -1), [shipmentsTable, roles.shipments?.keyCol]);
  const coverage = useMemo(() => {
    if (!ordersTable || !shipmentsTable) return null;
    return computeCoverageMatrix(ordersKeys, shipmentsKeys);
  }, [ordersKeys, ordersTable, shipmentsKeys, shipmentsTable]);

  const missingLeftKeys = useMemo(() => {
    if (!ordersTable || !shipmentsTable) return [];
    const rightSet = new Set(shipmentsKeys);
    return [...new Set(ordersKeys)].filter(k => !rightSet.has(k));
  }, [ordersKeys, ordersTable, shipmentsKeys, shipmentsTable]);

  const missingRightKeys = useMemo(() => {
    if (!ordersTable || !shipmentsTable) return [];
    const leftSet = new Set(ordersKeys);
    return [...new Set(shipmentsKeys)].filter(k => !leftSet.has(k));
  }, [ordersKeys, ordersTable, shipmentsKeys, shipmentsTable]);

  const ordersQty = useMemo(() => summarizeRoleQty(ordersTable, roles.orders?.qtyCol ?? -1), [ordersTable, roles.orders?.qtyCol]);
  const shipmentsQty = useMemo(() => summarizeRoleQty(shipmentsTable, roles.shipments?.qtyCol ?? -1), [shipmentsTable, roles.shipments?.qtyCol]);
  const invoicesQty = useMemo(() => summarizeRoleQty(invoicesTable, roles.invoices?.qtyCol ?? -1), [invoicesTable, roles.invoices?.qtyCol]);

  // C1: Sabit 10/8/9 başlangıç sayısı kullanılmaz; üç rolün gerçek sayısal toplamı gereklidir.
  const threeWay = useMemo(() => {
    if (ordersQty.sum === null || shipmentsQty.sum === null || invoicesQty.sum === null) return null;
    return reconcileThreeWayMatch({
      orderedQty: ordersQty.sum,
      deliveredQty: shipmentsQty.sum,
      invoicedQty: invoicesQty.sum,
    });
  }, [invoicesQty.sum, ordersQty.sum, shipmentsQty.sum]);

  // C2: Satır indeksinden sahte tarih üretilmez; gerçek takvim ve katı sayısal sütun kullanılır.
  const rollingInfo = useMemo(() => {
    const sampleRows = table.sampleRows ?? [];
    if (dateCol === "" || measureCol === "") {
      return { ready: false, points: [], invalidDateCount: 0, missingValueCount: 0 };
    }
    const dIdx = Number(dateCol);
    const mIdx = Number(measureCol);
    const gIdx = groupCol === "" ? -1 : Number(groupCol);
    const win = Math.max(1, Number.parseInt(windowDays, 10) || 1);
    let invalidDateCount = 0;
    let missingValueCount = 0;
    const entries: Array<{ group: string; date: string; value: number | null }> = [];

    for (const row of sampleRows) {
      const rawDate = String(row.values[dIdx] ?? "").trim();
      if (!isValidIsoCalendarDate(rawDate)) {
        invalidDateCount += 1;
        continue;
      }
      const parsed = parseStrictNumericCell(row.values[mIdx]);
      if (parsed === null) missingValueCount += 1;
      const groupName = gIdx >= 0 ? String(row.values[gIdx] ?? "").trim() || "—" : t("Kaynak");
      entries.push({ group: groupName, date: rawDate, value: parsed });
    }

    const points = computeRollingWindow(entries, win, { mode: windowMode });
    return { ready: true, points, invalidDateCount, missingValueCount };
  }, [dateCol, groupCol, measureCol, table.sampleRows, windowDays, windowMode]);

  const latestPoint = rollingInfo.points.at(-1) ?? null;

  const activeTables = useMemo(() => {
    const seen = new Map<string, AnalysisTable>();
    for (const role of ["orders", "shipments", "invoices"] as const) {
      const key = roles[role]?.tableKey;
      const found = key ? tableByKey.get(key) : undefined;
      if (found) seen.set(key!, found);
    }
    if (seen.size === 0) seen.set(primaryKey, table);
    return [...seen.values()];
  }, [primaryKey, roles, table, tableByKey]);

  // C3: Tüm ham dosya adları title, toc, heading, body, metrics ve appendix alanlarından temizlenir.
  const offlinePkg = useMemo(() => {
    const rawNames = pool.map(tb => tb.fileName);
    const metrics: Array<{ label: string; value: string }> = [];
    if (coverage) {
      metrics.push({ label: "leftToRightPct", value: String(coverage.leftToRightPct ?? "—") });
      metrics.push({ label: "rightToLeftPct", value: String(coverage.rightToLeftPct ?? "—") });
    }
    if (threeWay) {
      metrics.push({ label: "invoicedOverDelivered", value: String(threeWay.invoicedOverDelivered) });
    }
    if (latestPoint) {
      metrics.push({ label: `${latestPoint.mode}:${latestPoint.date}`, value: latestPoint.sum === null ? "—" : String(latestPoint.sum) });
    }
    if (ordersQty.sum !== null) {
      metrics.push({ label: "ordersSum", value: String(ordersQty.sum) });
    }

    const sections = activeTables.map((tb, idx) => {
      const alias = `${t("Kaynak")} ${idx + 1}`;
      return {
        id: tb.sourceId,
        heading: `${tb.fileName} · ${alias}`,
        body: `${t("Satır")}: ${(tb.sampleRows ?? []).length}/${tb.rows}`,
        alias,
        privateNote: includePrivate ? `${t("Okuma notları")}: ${alias}` : undefined,
      };
    });

    return buildOfflineReportPackage({
      title: table.fileName,
      titleAlias: t("Kapsam özeti"),
      sections,
      metrics,
      appendix: activeTables.map((tb, idx) => ({
        alias: `${t("Kaynak")} ${idx + 1}`,
        rows: `${(tb.sampleRows ?? []).length}/${tb.rows}`,
      })),
      rawSourceNames: rawNames,
      syntheticMarkers: rawNames,
      includePrivateNotes: includePrivate,
    });
  }, [activeTables, coverage, includePrivate, latestPoint, ordersQty.sum, pool, table.fileName, threeWay]);

  const updateRole = (role: RoleKey, tableKey: string) => {
    if (!tableKey) {
      setRoles(prev => ({ ...prev, [role]: null }));
      return;
    }
    const tb = tableByKey.get(tableKey);
    if (!tb) return;
    setRoles(prev => ({
      ...prev,
      [role]: {
        tableKey,
        keyCol: 0,
        qtyCol: findRealNumericColumn(tb, 0),
      },
    }));
  };

  const renderRoleSelector = (role: RoleKey) => {
    const assignment = roles[role];
    const assignedTable = assignment ? tableByKey.get(assignment.tableKey) : undefined;
    return (
      <div key={role} className="flex flex-wrap items-center gap-1.5" data-testid={`t46-role-${role}`}>
        <span className="min-w-16 font-medium text-foreground">{t(roleLabels[role])}</span>
        <select
          aria-label={`role-${role}-table`}
          className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
          value={assignment?.tableKey ?? ""}
          onChange={e => updateRole(role, e.target.value)}
        >
          <option value="">{t("Gruplama yok")}</option>
          {pool.map((tb, idx) => {
            const key = getTableKey(tb);
            const label = tb.sheet ? `${tb.fileName} · ${tb.sheet}` : `${tb.fileName} (${idx + 1})`;
            return <option key={key} value={key}>{label}</option>;
          })}
        </select>
        {assignedTable && (
          <>
            <select
              aria-label={`role-${role}-key`}
              className="rounded border border-border bg-background px-1 py-0.5 text-[11px] text-foreground"
              value={String(assignment?.keyCol ?? 0)}
              onChange={e => setRoles(prev => prev[role] ? { ...prev, [role]: { ...prev[role]!, keyCol: Number(e.target.value) } } : prev)}
            >
              {assignedTable.columns.map((col, idx) => <option key={`${col}-k-${idx}`} value={idx}>{col}</option>)}
            </select>
            <select
              aria-label={`role-${role}-qty`}
              className="rounded border border-border bg-background px-1 py-0.5 text-[11px] text-foreground"
              value={String(assignment?.qtyCol ?? -1)}
              onChange={e => setRoles(prev => prev[role] ? { ...prev, [role]: { ...prev[role]!, qtyCol: Number(e.target.value) } } : prev)}
            >
              <option value="-1">{t("Alan seç")}</option>
              {assignedTable.columns.map((col, idx) => <option key={`${col}-q-${idx}`} value={idx}>{col}</option>)}
            </select>
            <button
              type="button"
              className="rounded border border-border px-1.5 py-0.5 text-foreground"
              aria-label={`clear-${role}`}
              onClick={() => updateRole(role, "")}
            >
              {t("Temizle")}
            </button>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span>{t("Kaynak")}</span>
          <select
            data-testid="t46-tab"
            aria-label={t("Dönem")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={tab}
            onChange={e => setTab(e.target.value as WorkbenchTab)}
          >
            <option value="multi">{t("Kaynak")}</option>
            <option value="match">{t("Belge")}</option>
            <option value="time">{t("Dönem")}</option>
            <option value="export">{t("İndir")}</option>
          </select>
        </label>
        <span>{t("Önizleme")}: {(table.sampleRows ?? []).length}/{table.rows}</span>
      </div>

      {tab === "multi" && (
        <div className="space-y-1.5" data-testid="t46-multi">
          {(["orders", "shipments", "invoices"] as const).map(renderRoleSelector)}
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span data-testid="t46-missing-roles">{t("Boş")}: {draft.missingRoles().length}</span>
            <span data-testid="t46-coverage">
              {t("Geçerli")}: {coverage ? `${coverage.leftToRightPct ?? "—"}% / ${coverage.rightToLeftPct ?? "—"}%` : "—"}
            </span>
            <span data-testid="t46-orders-stats">
              {t("Satır")}: {ordersQty.validCount} · {t("Boş")}: {ordersQty.emptyCount} · {t("Toplam")}: {ordersQty.sum ?? "—"}
            </span>
            {coverage && (missingLeftKeys.length > 0 || missingRightKeys.length > 0) && (
              <span data-testid="t46-unmatched-keys">
                {t("Fark")}: [{missingLeftKeys.join(",") || "—"}] / [{missingRightKeys.join(",") || "—"}]
              </span>
            )}
          </div>
        </div>
      )}

      {tab === "match" && (
        <div className="space-y-1.5" data-testid="t46-match">
          {(["orders", "shipments", "invoices"] as const).map(renderRoleSelector)}
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{ordersQty.sum ?? "—"} / {shipmentsQty.sum ?? "—"} / {invoicesQty.sum ?? "—"}</span>
            <span data-testid="t46-threeway-diff">
              {t("Fark")}: {threeWay ? threeWay.invoicedOverDelivered : "—"}
            </span>
          </div>
        </div>
      )}

      {tab === "time" && (
        <div className="space-y-1.5" data-testid="t46-time">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="time-date-col"
              className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={dateCol}
              onChange={e => setDateCol(e.target.value)}
            >
              <option value="">{t("Tarih")}</option>
              {table.columns.map((col, idx) => <option key={`${col}-d-${idx}`} value={idx}>{col}</option>)}
            </select>
            <select
              aria-label="time-measure-col"
              className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={measureCol}
              onChange={e => setMeasureCol(e.target.value)}
            >
              <option value="">{t("Ölçüm alanı")}</option>
              {table.columns.map((col, idx) => <option key={`${col}-m-${idx}`} value={idx}>{col}</option>)}
            </select>
            <select
              aria-label="time-group-col"
              className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={groupCol}
              onChange={e => setGroupCol(e.target.value)}
            >
              <option value="">{t("Gruplama yok")}</option>
              {table.columns.map((col, idx) => <option key={`${col}-g-${idx}`} value={idx}>{col}</option>)}
            </select>
            <select
              aria-label="time-mode"
              className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={windowMode}
              onChange={e => setWindowMode(e.target.value as RollingWindowMode)}
            >
              <option value="calendar">calendar</option>
              <option value="transaction">transaction</option>
            </select>
            <input
              type="number"
              min={1}
              aria-label={t("Aralık")}
              className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground"
              value={windowDays}
              onChange={e => setWindowDays(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1" data-testid="t46-time-result">
            {rollingInfo.ready && latestPoint ? (
              <>
                <span>{latestPoint.mode}</span>
                <span>{latestPoint.windowStart}..{latestPoint.date}</span>
                <span data-testid="t46-time-sum">{t("Toplam")}: {latestPoint.sum ?? "—"}</span>
                <span>{t("Satır")}: {latestPoint.validEntries} · {t("Boş")}: {latestPoint.missingEntries}</span>
              </>
            ) : (
              <span>—</span>
            )}
          </div>
        </div>
      )}

      {tab === "export" && (
        <div className="flex flex-wrap items-center gap-2" data-testid="t46-export">
          <label className="inline-flex items-center gap-1">
            <input
              type="checkbox"
              aria-label={`${t("Özel")} ${t("Okuma notları")}`}
              checked={includePrivate}
              onChange={e => setIncludePrivate(e.target.checked)}
            />
            <span>{t("Özel")} {t("Okuma notları")}</span>
          </label>
          <button
            type="button"
            className="rounded border border-border px-1.5 py-0.5 text-foreground"
            onClick={() => downloadBlob(new Blob([offlinePkg.serialized], { type: "application/json" }), offlinePkg.files[0])}
          >
            {t("İndir")}
          </button>
          <span data-testid="t46-export-count">{offlinePkg.files.length}</span>
          <span>{offlinePkg.files[0]}</span>
        </div>
      )}
    </div>
  );
}
