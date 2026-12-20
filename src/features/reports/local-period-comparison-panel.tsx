import { useEffect, useMemo, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { GitCompareArrows, Table as TableIcon, TriangleAlert, X } from "lucide-react";
import type { Analysis } from "../../../functions/src/contracts";
import type { LocalComparisonTable } from "../../../functions/src/analysis/local-summary";
import { Button } from "../../components/ui/button";
import { Table } from "../../components/ui/table";
import { getServices } from "../../lib/firebase";
import { useAuth } from "../../lib/auth-context";
import { userError } from "../../lib/errors";
import { localeTag, t } from "../../i18n/runtime";
import {
  comparePeriodTables,
  type ComparisonNumberFormat,
  type PeriodMetricSummary,
  type PeriodScopeSelection,
} from "./local-period-comparison";

function tableKey(table: Pick<LocalComparisonTable, "sourceId" | "sheet">): string {
  return JSON.stringify([table.sourceId, table.sheet ?? null]);
}

function tableDisplayLabel(table: LocalComparisonTable): string {
  return `${table.fileName}${table.sheet ? ` · ${table.sheet}` : ""} (${table.sourceId})`;
}

function defaultSelection(table: LocalComparisonTable | undefined): PeriodScopeSelection {
  return {
    sourceId: table?.sourceId ?? "",
    sheet: table?.sheet ?? null,
    valueColumn: table && table.columns.length > 1 ? 1 : 0,
    groupColumn: table && table.columns.length > 1 ? 0 : null,
    numberFormat: "plain",
    unit: "TRY",
  };
}

// Yalnız yerel emülatörde hazırlanmış iki CSV/XLSX kapsamı arasında deterministik dönem karşılaştırması sunar.
export function LocalPeriodComparisonPanel({ analysis }: { analysis: Analysis }) {
  const { user } = useAuth();
  const [tables, setTables] = useState<LocalComparisonTable[] | null>(null);
  const [error, setError] = useState("");
  const [firstScope, setFirstScope] = useState<PeriodScopeSelection | null>(null);
  const [secondScope, setSecondScope] = useState<PeriodScopeSelection | null>(null);
  const [inspectingPeriod, setInspectingPeriod] = useState<{ label: string; summary: PeriodMetricSummary; filterRows?: number[] } | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const storageKey = useMemo(
    () => `incagen:local-comparison:${user?.uid ?? "anon"}:${analysis.id}:${analysis.artifactAttempt ?? ""}`,
    [user?.uid, analysis.id, analysis.artifactAttempt],
  );

  useEffect(() => {
    let active = true;
    httpsCallable<{ id: string }, { id: string; tables: LocalComparisonTable[] }>(
      getServices().functions,
      "getLocalComparisonTables",
    )({ id: analysis.id })
      .then(res => {
        if (!active) return;
        const loaded = res.data.tables;
        setTables(loaded);
        let restored: { first?: PeriodScopeSelection; second?: PeriodScopeSelection } | null = null;
        try {
          const raw = sessionStorage.getItem(storageKey);
          if (raw) restored = JSON.parse(raw) as { first?: PeriodScopeSelection; second?: PeriodScopeSelection };
        } catch {
          restored = null;
        }
        const findTable = (sel?: PeriodScopeSelection) => sel
          ? loaded.find(item => item.sourceId === sel.sourceId && item.sheet === sel.sheet)
          : undefined;
        // 080: Kaydedilmiş ikinci tablo kaybolduysa ilk tabloya sessizce dönme; kullanıcıdan yeni seçim iste.
        const savedFirstMissing = Boolean(restored?.first && !findTable(restored.first));
        const savedSecondMissing = Boolean(restored?.second && !findTable(restored.second));
        const t1 = savedFirstMissing ? undefined : (findTable(restored?.first) ?? loaded[0]);
        const t2 = savedSecondMissing ? undefined : (findTable(restored?.second) ?? loaded[1] ?? loaded[0]);
        setFirstScope(restored?.first && findTable(restored.first) ? restored.first : t1 ? defaultSelection(t1) : null);
        setSecondScope(restored?.second && findTable(restored.second) ? restored.second : t2 ? defaultSelection(t2) : null);
        if (savedFirstMissing || savedSecondMissing) {
          setError(t("Önceki karşılaştırma tablosu artık mevcut değil; lütfen tabloyu yeniden seçin."));
        }
      })
      .catch(err => {
        if (active) setError(userError(err));
      });
    return () => { active = false; };
  }, [analysis.id, storageKey]);

  useEffect(() => {
    if (!firstScope || !secondScope) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ first: firstScope, second: secondScope }));
    } catch {
      // Depolama doluysa sessiz geç.
    }
  }, [storageKey, firstScope, secondScope]);

  useEffect(() => {
    if (!inspectingPeriod) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setInspectingPeriod(null);
        openerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspectingPeriod]);

  const firstTable = useMemo(
    () => tables?.find(item => firstScope && item.sourceId === firstScope.sourceId && item.sheet === firstScope.sheet) ?? null,
    [tables, firstScope],
  );
  const secondTable = useMemo(
    () => tables?.find(item => secondScope && item.sourceId === secondScope.sourceId && item.sheet === secondScope.sheet) ?? null,
    [tables, secondScope],
  );

  const comparison = useMemo(() => {
    if (!firstScope || !secondScope) return null;
    return comparePeriodTables(firstTable, firstScope, secondTable, secondScope);
  }, [firstTable, firstScope, secondTable, secondScope]);

  if (tables !== null && tables.length < 2 && !error) return null;

  const numFmt = new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 4 });
  const pctFmt = new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 2 });

  const renderScopeControls = (
    periodId: "first" | "second",
    title: string,
    table: LocalComparisonTable | null,
    scope: PeriodScopeSelection | null,
    setScope: (next: PeriodScopeSelection) => void,
  ) => {
    if (!tables || !scope) return null;
    const cols = table?.columns ?? [];
    return (
      <fieldset className="rounded-2xl border border-border/70 bg-background/50 p-4 space-y-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-primary dark:text-secondary">{t(title)}</legend>
        <div>
          <label htmlFor={`cmp-${periodId}-table`} className="mb-1 block text-xs font-medium">{t("Analiz tablosu")}</label>
          <select
            id={`cmp-${periodId}-table`}
            value={table ? tableKey(table) : ""}
            onChange={e => {
              const nextTable = tables.find(item => tableKey(item) === e.target.value);
              if (nextTable) {
                setScope({
                  ...scope,
                  sourceId: nextTable.sourceId,
                  sheet: nextTable.sheet,
                  valueColumn: nextTable.columns.length > 1 ? Math.min(scope.valueColumn, nextTable.columns.length - 1) : 0,
                  groupColumn: scope.groupColumn !== null && scope.groupColumn < nextTable.columns.length ? scope.groupColumn : null,
                });
              }
            }}
            className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
          >
            {tables.map(item => (
              <option key={tableKey(item)} value={tableKey(item)}>{tableDisplayLabel(item)}</option>
            ))}
          </select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`cmp-${periodId}-measure`} className="mb-1 block text-xs font-medium">{t("Ölçüm alanı")}</label>
            <select
              id={`cmp-${periodId}-measure`}
              value={String(scope.valueColumn)}
              onChange={e => setScope({ ...scope, valueColumn: Number(e.target.value) })}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
            >
              {cols.map((col, idx) => <option key={idx} value={String(idx)}>{col}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`cmp-${periodId}-group`} className="mb-1 block text-xs font-medium">{t("Gruplama")}</label>
            <select
              id={`cmp-${periodId}-group`}
              value={scope.groupColumn === null ? "none" : String(scope.groupColumn)}
              onChange={e => setScope({ ...scope, groupColumn: e.target.value === "none" ? null : Number(e.target.value) })}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
            >
              <option value="none">{t("Gruplama yok")}</option>
              {cols.map((col, idx) => <option key={idx} value={String(idx)}>{col}</option>)}
            </select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`cmp-${periodId}-unit`} className="mb-1 block text-xs font-medium">{t("Birim")}</label>
            <select
              id={`cmp-${periodId}-unit`}
              value={scope.unit}
              onChange={e => setScope({ ...scope, unit: e.target.value })}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
            >
              {["TRY", "USD", "EUR", "number", "percent"].map(unit => <option key={unit} value={unit}>{unit}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`cmp-${periodId}-fmt`} className="mb-1 block text-xs font-medium">{t("Sayı biçimi")}</label>
            <select
              id={`cmp-${periodId}-fmt`}
              value={scope.numberFormat}
              onChange={e => setScope({ ...scope, numberFormat: e.target.value as ComparisonNumberFormat })}
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
            >
              <option value="plain">1234.56</option>
              <option value="tr">1.234,56</option>
              <option value="en">1,234.56</option>
            </select>
          </div>
        </div>
      </fieldset>
    );
  };

  const maxBar = comparison?.first && comparison?.second
    ? Math.max(Math.abs(comparison.first.total), Math.abs(comparison.second.total), 1)
    : 1;

  return (
    <section
      className="mt-6 rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6"
      aria-labelledby="local-period-comparison-title"
      data-testid="local-period-comparison"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary dark:text-secondary">
            <GitCompareArrows className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("Yerel dönem karşılaştırma prototipi")}</span>
          </div>
          <h2 id="local-period-comparison-title" className="mt-1 text-xl font-semibold tracking-tight">
            {t("İki dönemli tablo karşılaştırması")}
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {t("İki görünür CSV veya XLSX sayfasının toplamını ve grup değişimini yerel ondalık aritmetikle karşılaştırır.")}
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300">
          {t(error)}
        </p>
      )}

      {tables && tables.length >= 2 && (
        <div className="mt-5 space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            {renderScopeControls("first", "1. dönem", firstTable, firstScope, setFirstScope)}
            {renderScopeControls("second", "2. dönem", secondTable, secondScope, setSecondScope)}
          </div>

          {comparison && comparison.warnings.length > 0 && (
            <ul role="status" className="space-y-1.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
              {comparison.warnings.map((w, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t(w)}</span>
                </li>
              ))}
            </ul>
          )}

          {comparison && (
            <div className="space-y-5">
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-border bg-background/60 p-4">
                  <dt className="text-xs text-muted-foreground">{t("1. dönem toplamı")}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">
                    {comparison.first ? `${numFmt.format(comparison.first.total)} ${comparison.first.unit}` : "—"}
                  </dd>
                  {comparison.first && (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="mt-1 h-auto px-0 text-xs"
                      onClick={e => {
                        openerRef.current = e.currentTarget;
                        setInspectingPeriod({ label: t("1. dönem satırları"), summary: comparison.first! });
                      }}
                    >
                      <TableIcon className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                      {t("1. dönem satırları")} ({comparison.first.physicalRows.length})
                    </Button>
                  )}
                </div>

                <div className="rounded-2xl border border-border bg-background/60 p-4">
                  <dt className="text-xs text-muted-foreground">{t("2. dönem toplamı")}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">
                    {comparison.second ? `${numFmt.format(comparison.second.total)} ${comparison.second.unit}` : "—"}
                  </dd>
                  {comparison.second && (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="mt-1 h-auto px-0 text-xs"
                      onClick={e => {
                        openerRef.current = e.currentTarget;
                        setInspectingPeriod({ label: t("2. dönem satırları"), summary: comparison.second! });
                      }}
                    >
                      <TableIcon className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                      {t("2. dönem satırları")} ({comparison.second.physicalRows.length})
                    </Button>
                  )}
                </div>

                <div className="rounded-2xl border border-border bg-background/60 p-4">
                  <dt className="text-xs text-muted-foreground">{t("Fark")}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums" data-testid="period-delta-value">
                    {comparison.delta !== null && comparison.first
                      ? `${comparison.delta > 0 ? "+" : ""}${numFmt.format(comparison.delta)} ${comparison.first.unit}`
                      : "—"}
                  </dd>
                </div>

                <div className="rounded-2xl border border-border bg-background/60 p-4">
                  <dt className="text-xs text-muted-foreground">{t("Yüzde değişim")}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums" data-testid="period-percent-value">
                    {comparison.percentChange !== null
                      ? `${comparison.percentChange > 0 ? "+" : ""}${pctFmt.format(comparison.percentChange)}%`
                      : "—"}
                  </dd>
                </div>
              </dl>

              {comparison.first && comparison.second && (comparison.status === "comparable" || comparison.status === "zero-base") && (
                <div className="rounded-2xl border border-border bg-background/40 p-4" role="region" aria-label={t("Dönem karşılaştırma grafiği")}>
                  <div className="space-y-3 text-xs">
                    {[
                      { label: t("1. dönem"), value: comparison.first.total, unit: comparison.first.unit },
                      { label: t("2. dönem"), value: comparison.second.total, unit: comparison.second.unit },
                    ].map(bar => (
                      <div key={bar.label} className="space-y-1">
                        <div className="flex justify-between gap-2 font-medium">
                          <span>{bar.label}</span>
                          <span className="tabular-nums">{numFmt.format(bar.value)} {bar.unit}</span>
                        </div>
                        <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary dark:bg-secondary"
                            style={{ width: `${Math.min(100, Math.round((Math.abs(bar.value) / maxBar) * 100))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {comparison.groups.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {t("Fark")}: <strong className="tabular-nums text-foreground">
                        {comparison.groups.reduce((s, r) => s + r.contribution, 0) > 0 ? "+" : ""}
                        {numFmt.format(Number(comparison.groups.reduce((s, r) => s + r.contribution, 0).toFixed(6)))}
                      </strong>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => {
                        const esc = (v: unknown) => {
                          const s = String(v ?? "");
                          const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
                          return `"${safe.replace(/"/g, "\"\"")}"`;
                        };
                        const header = ["group", "status", "firstValue", "secondValue", "contribution", "unit", "firstRows", "secondRows"].join(",");
                        const rows = comparison.groups.map(r => [
                          esc(r.group),
                          esc(r.presence),
                          r.firstValue ?? "",
                          r.secondValue ?? "",
                          r.contribution,
                          esc(comparison.first?.unit ?? ""),
                          esc(r.firstPhysicalRows.join(";")),
                          esc(r.secondPhysicalRows.join(";")),
                        ].join(","));
                        const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = "local-period-comparison.csv";
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                    >
                      {t("CSV indir")}
                    </Button>
                  </div>
                <div className="overflow-x-auto rounded-2xl border border-border">
                  <Table aria-label={t("Grup karşılaştırması")}>
                    <thead>
                      <tr>
                        <th scope="col">{t("Grup")}</th>
                        <th scope="col">{t("Durum")}</th>
                        <th scope="col">{t("1. dönem")} ({comparison.first?.unit})</th>
                        <th scope="col">{t("2. dönem")} ({comparison.second?.unit})</th>
                        <th scope="col">{t("Fark")}</th>
                        <th scope="col">{t("Kaynak")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...comparison.groups]
                        .sort((a, b) => (Math.abs(b.contribution) - Math.abs(a.contribution)) || a.group.localeCompare(b.group))
                        .map(row => (
                        <tr key={row.group}>
                          <td className="font-medium"><bdi dir="auto">{row.group}</bdi></td>
                          <td>
                            {row.presence === "common" ? t("İki dönemde ortak")
                              : row.presence === "addedInSecond" ? t("2. dönemde eklendi")
                              : t("2. dönemde bulunmuyor")}
                          </td>
                          <td className="tabular-nums">{row.firstValue !== null ? numFmt.format(row.firstValue) : "—"}</td>
                          <td className="tabular-nums">{row.secondValue !== null ? numFmt.format(row.secondValue) : "—"}</td>
                          <td className="tabular-nums">{`${row.contribution > 0 ? "+" : ""}${numFmt.format(row.contribution)}`}</td>
                          <td>
                            <div className="flex flex-wrap gap-1">
                              {row.firstPhysicalRows.length > 0 && comparison.first && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px]"
                                  onClick={e => {
                                    openerRef.current = e.currentTarget;
                                    setInspectingPeriod({ label: `${row.group} · ${t("1. dönem")}`, summary: comparison.first!, filterRows: row.firstPhysicalRows });
                                  }}
                                >
                                  {t("1. dönem")}: {row.firstPhysicalRows.join(",")}
                                </Button>
                              )}
                              {row.secondPhysicalRows.length > 0 && comparison.second && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px]"
                                  onClick={e => {
                                    openerRef.current = e.currentTarget;
                                    setInspectingPeriod({ label: `${row.group} · ${t("2. dönem")}`, summary: comparison.second!, filterRows: row.secondPhysicalRows });
                                  }}
                                >
                                  {t("2. dönem")}: {row.secondPhysicalRows.join(",")}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {inspectingPeriod && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="period-source-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-border bg-card p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="period-source-dialog-title" className="text-lg font-semibold">
                  {inspectingPeriod.label} — <bdi dir="auto">{inspectingPeriod.summary.fileName}{inspectingPeriod.summary.sheet ? ` · ${inspectingPeriod.summary.sheet}` : ""}</bdi>
                </h3>
                <p className="text-xs text-muted-foreground">{inspectingPeriod.summary.sourceId} · {inspectingPeriod.summary.measureName}</p>
              </div>
              <Button ref={closeRef} type="button" variant="outline" size="sm" onClick={() => { setInspectingPeriod(null); openerRef.current?.focus(); }} aria-label={t("Kapat")}>
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-border">
              <Table>
                <thead>
                  <tr>
                    <th scope="col">{inspectingPeriod.summary.rowNumbering === "file-line" ? t("Dosya satırı") : t("Kayıt sırası")}</th>
                    {inspectingPeriod.summary.rows[0]?.values.map((_, idx) => (
                      <th scope="col" key={idx}>{idx + 1}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {inspectingPeriod.summary.rows
                    .filter(r => !inspectingPeriod.filterRows || inspectingPeriod.filterRows.includes(r.row))
                    .map(r => (
                      <tr key={r.row}>
                        <th scope="row" className="tabular-nums">{r.row}</th>
                        {r.values.map((val, cIdx) => (
                          <td key={cIdx}><bdi dir="auto">{val === null || val === undefined ? "—" : String(val)}</bdi></td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </Table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
