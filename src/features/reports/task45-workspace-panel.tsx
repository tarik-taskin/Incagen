// TASK-0045/B1-B3: Yalnız gerçek kullanıcı sütun eşlemeleriyle çalışan, sahte varsayılan içermeyen ve
// yalnız yerel/emülatör kipinde yüklenen belge zinciri, tahsilat, satır merceği ve kural aracı.
import { useMemo, useRef, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { findRealDateColumn, findRealNumericColumn, parseStrictNumericCell } from "../files/strict-table-values";
import { allocateLandedCost, type ExpectedDocType, intakeDocuments } from "../files/task45-supply-chain";
import { allocateBulkReceipt, buildBalanceBridge } from "../files/task45-finance-chain";
import { chunkColumnsForPrint, createReadingListStore, sliceSourceRowLens } from "./task45-report-tools";
import { evaluateQualityRules, exportRulesBundle, importRulesBundle, type QualityRule } from "../files/task45-quality-rules";

type PanelTab = "chain" | "finance" | "report" | "rules";
type AllocMethod = "weight" | "volume" | "value";

interface Task45WorkspacePanelProps {
  table: AnalysisTable;
}

// Başlığa göre isteğe bağlı sütun indeksini bulur; bulunamazsa -1 döndürür (asla sahte sütun seçmez).
function findColByPattern(columns: readonly string[], pattern: RegExp): number {
  return columns.findIndex(c => pattern.test(c));
}

// Kaynak dosya kimliği değiştiğinde tüm yerel durum key üzerinden temizlenir.
export default function Task45WorkspacePanel({ table }: Task45WorkspacePanelProps) {
  return <Task45WorkspacePanelInner key={table.sourceId} table={table} />;
}

// Tüm sekmeleri yalnız kullanıcının seçtiği gerçek sütunlara bağlar; eksik sütunda açık uyarı verir.
function Task45WorkspacePanelInner({ table }: Task45WorkspacePanelProps) {
  useLocale();
  const sampleRows = useMemo(() => table.sampleRows ?? [], [table.sampleRows]);
  const [tab, setTab] = useState<PanelTab>("chain");

  // Belge kabul ve masraf dağıtımı (B1: ROW-1 veya eşit bölme varsayımı yok)
  const [docCol, setDocCol] = useState(() => findColByPattern(table.columns, /belge|doc|sipari|fatura|no\b|kod/i));
  const [expectedDocType, setExpectedDocType] = useState<ExpectedDocType>("order");
  const [basisMethod, setBasisMethod] = useState<AllocMethod>("weight");
  const [basisCol, setBasisCol] = useState(() => findColByPattern(table.columns, /a[ğg][ıi]rl[ıi]k|weight|hacim|volume|tutar|de[ğg]er|value/i));
  const [allocCents, setAllocCents] = useState("100");

  // Finans / Tahsilat / Bakiye köprüsü (B2: C1, Ocak 2026, 250, 2024-02-29 ve sahte H1/H2 yok)
  const [customerCol, setCustomerCol] = useState(() => findColByPattern(table.columns, /m[üu][şs]teri|customer|cari|taraf/i));
  const [dateCol, setDateCol] = useState(() => findRealDateColumn(table));
  const [amountCol, setAmountCol] = useState(() => findRealNumericColumn(table));
  const [periodCol, setPeriodCol] = useState(() => findColByPattern(table.columns, /d[öo]nem|period|ay\b|month/i));
  const [activeCustomer, setActiveCustomer] = useState("");
  const [paymentDraft, setPaymentDraft] = useState("");

  // Rapor merceği ve okuma listesi (B3: gerçek temizle + geri al + kaynak değişiminde sıfırlama)
  const [lensRowDraft, setLensRowDraft] = useState(() => String(sampleRows[0]?.row ?? ""));
  const [lensRadius, setLensRadius] = useState("1");
  const [printSize, setPrintSize] = useState<"A4" | "Letter">("A4");
  const [readingCount, setReadingCount] = useState(0);
  const [canUndoClear, setCanUndoClear] = useState(false);

  // Kalite kuralları ve dosya tabanlı dışa/içe aktarım (B3)
  const [minDraft, setMinDraft] = useState("");
  const [maxDraft, setMaxDraft] = useState("");
  const [importedRules, setImportedRules] = useState<QualityRule[] | null>(null);
  const [bundleStatus, setBundleStatus] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const readingListRef = useRef(createReadingListStore());

  // B1: Eksik belge numarasını uydurma ROW-1 yerine doğrudan missingDocNumberCount olarak bildirir.
  const intakeSummary = useMemo(() => {
    const rows = sampleRows.map(r => {
      const rawDoc = docCol >= 0 ? r.values[docCol] : null;
      const docNumber = rawDoc === null || rawDoc === undefined ? "" : String(rawDoc).trim();
      const amount = amountCol >= 0 ? parseStrictNumericCell(r.values[amountCol]) : null;
      return { fileId: table.sourceId, row: r.row, docNumber, amount };
    });
    return intakeDocuments(rows, { [table.sourceId]: expectedDocType });
  }, [amountCol, docCol, expectedDocType, sampleRows, table.sourceId]);

  // B1: Geçerli ölçüt sütunu ve belge numarası yoksa asla otomatik eşit bölme yapmaz.
  const landedSplit = useMemo(() => {
    if (basisCol < 0 || sampleRows.length === 0) return { ready: false as const, reason: "missing-basis" as const };
    const cents = Math.round(Number(allocCents));
    if (!Number.isFinite(cents)) return { ready: false as const, reason: "invalid-cents" as const };
    const items = sampleRows.map((r, idx) => {
      const rawDoc = docCol >= 0 ? r.values[docCol] : null;
      const id = rawDoc !== null && rawDoc !== undefined && String(rawDoc).trim() !== ""
        ? String(rawDoc).trim()
        : `R${r.row ?? idx}`;
      const basisVal = parseStrictNumericCell(r.values[basisCol]);
      const safeVal = basisVal !== null && basisVal > 0 ? basisVal : 0;
      return {
        id,
        qty: 1,
        weight: basisMethod === "weight" ? safeVal : 0,
        volume: basisMethod === "volume" ? safeVal : 0,
        value: basisMethod === "value" ? safeVal : 0,
      };
    });
    const res = allocateLandedCost(cents, items, basisMethod);
    if (res.stopped) return { ready: false as const, reason: res.reason ?? "stopped" };
    return { ready: true as const, ...res };
  }, [allocCents, basisCol, basisMethod, docCol, sampleRows]);

  // B2: Müşteri, tarih ve tutar sütunu seçiliyse gerçek tahsilat dağıtımı yapar; aksi halde açık uyarı verir.
  const availableCustomers = useMemo(() => {
    if (customerCol < 0) return [] as string[];
    return [...new Set(sampleRows.map(r => String(r.values[customerCol] ?? "").trim()).filter(Boolean))];
  }, [customerCol, sampleRows]);

  const financeReady = customerCol >= 0 && dateCol >= 0 && amountCol >= 0;
  const resolvedCustomer = activeCustomer || availableCustomers[0] || "";

  const receiptAlloc = useMemo(() => {
    if (!financeReady || !resolvedCustomer) return null;
    const amt = parseStrictNumericCell(paymentDraft);
    if (amt === null || amt <= 0) return null;
    const invoices = sampleRows.flatMap(r => {
      const cust = String(r.values[customerCol] ?? "").trim();
      const dueDate = String(r.values[dateCol] ?? "").trim();
      const bal = parseStrictNumericCell(r.values[amountCol]);
      if (!cust || !dueDate || bal === null || bal <= 0) return [];
      const docId = docCol >= 0 && String(r.values[docCol] ?? "").trim()
        ? String(r.values[docCol]).trim()
        : `R${r.row}`;
      return [{ invoiceId: docId, customerId: cust, dueDate, openBalance: bal }];
    });
    if (invoices.length === 0) return null;
    return allocateBulkReceipt({ customerId: resolvedCustomer, amount: amt }, invoices);
  }, [amountCol, customerCol, dateCol, docCol, financeReady, paymentDraft, resolvedCustomer, sampleRows]);

  // B2: Yalnız gerçek dönem sütununda en az iki ayrı dönem varsa bakiye köprüsü hesaplanır.
  const bridgeSummary = useMemo(() => {
    if (periodCol < 0 || amountCol < 0) return null;
    const periods = [...new Set(sampleRows.map(r => String(r.values[periodCol] ?? "").trim()).filter(Boolean))].sort();
    if (periods.length < 2) return null;
    const [pStart, pEnd] = periods;
    const toRows = (targetPeriod: string) => sampleRows.flatMap(r => {
      if (String(r.values[periodCol] ?? "").trim() !== targetPeriod) return [];
      const amt = parseStrictNumericCell(r.values[amountCol]);
      if (amt === null) return [];
      const key = docCol >= 0 && String(r.values[docCol] ?? "").trim()
        ? String(r.values[docCol]).trim()
        : `R${r.row}`;
      const d = dateCol >= 0 ? String(r.values[dateCol] ?? "").trim() : "";
      return [{ id: key, amount: amt, date: d }];
    });
    const startRows = toRows(pStart);
    const endRows = toRows(pEnd);
    if (startRows.length === 0 || endRows.length === 0) return null;
    return { pStart, pEnd, ...buildBalanceBridge(startRows, endRows) };
  }, [amountCol, dateCol, docCol, periodCol, sampleRows]);

  const lensResult = useMemo(() => {
    const target = Number(lensRowDraft);
    const rad = Number(lensRadius);
    if (!Number.isFinite(target) || !Number.isFinite(rad)) return null;
    return sliceSourceRowLens(sampleRows, target, rad);
  }, [lensRadius, lensRowDraft, sampleRows]);

  const printChunks = useMemo(
    () => chunkColumnsForPrint(table.columns, table.columns[0] ?? "", printSize, false),
    [printSize, table.columns],
  );

  const numColName = amountCol >= 0 ? table.columns[amountCol] : "";
  const activeRules = useMemo<QualityRule[]>(() => {
    if (importedRules && importedRules.length > 0) return importedRules;
    if (!numColName) return [];
    const minVal = minDraft.trim() === "" ? null : parseStrictNumericCell(minDraft);
    const maxVal = maxDraft.trim() === "" ? null : parseStrictNumericCell(maxDraft);
    return [
      { id: "r-req", version: 1, name: t("Değer"), enabled: true, severity: "block", field: numColName, kind: "required" },
      { id: "r-rng", version: 1, name: t("Aralık"), enabled: true, severity: "warn", field: numColName, kind: "range", min: minVal, max: maxVal },
    ];
  }, [importedRules, maxDraft, minDraft, numColName]);

  const rulesEval = useMemo(() => {
    if (activeRules.length === 0) return null;
    const rows = sampleRows.map(r => {
      const data: Record<string, unknown> = {};
      table.columns.forEach((col, i) => { data[col] = r.values[i]; });
      return { row: r.row, data };
    });
    return evaluateQualityRules(rows, activeRules);
  }, [activeRules, sampleRows, table.columns]);

  const handleAddReading = () => {
    const res = readingListRef.current.add({ findingId: `${table.sourceId}:${lensRowDraft}`, section: tab });
    if (res.added) {
      setReadingCount(readingListRef.current.list().length);
      setCanUndoClear(false);
    }
  };

  const handleClearReading = () => {
    readingListRef.current.clear();
    setReadingCount(0);
    setCanUndoClear(true);
  };

  const handleUndoClear = () => {
    if (readingListRef.current.undoClear()) {
      setReadingCount(readingListRef.current.list().length);
      setCanUndoClear(false);
    }
  };

  const handleDownloadRules = () => {
    const json = exportRulesBundle(activeRules, 1);
    downloadBlob(new Blob([json], { type: "application/json" }), "rules-v1.json");
    setBundleStatus(`v1 (${activeRules.length})`);
  };

  const handleImportFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const res = importRulesBundle(text, activeRules, 1);
    if (!res.ok) {
      setBundleStatus(res.reason ?? "err");
      return;
    }
    setImportedRules([...res.rules]);
    setBundleStatus(`v1 (${res.rules.length})`);
  };

  const handleCancelImport = () => {
    setImportedRules(null);
    setBundleStatus("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const colOptions = (
    <>
      <option value={-1}>{t("Yok")}</option>
      {table.columns.map((c, idx) => (
        <option key={`${c}-${idx}`} value={idx}>{c}</option>
      ))}
    </>
  );

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span>{t("Ek araçlar")}</span>
          <select
            aria-label={t("Ek araçlar")}
            data-testid="panel-tab"
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={tab}
            onChange={e => setTab(e.target.value as PanelTab)}
          >
            <option value="chain">{t("Belge")}</option>
            <option value="finance">{t("Değer")}</option>
            <option value="report">{t("Satır")}</option>
            <option value="rules">{t("Aralık")}</option>
          </select>
        </label>
        <span>{t("Önizleme")}: {sampleRows.length}/{table.rows}</span>
      </div>

      {tab === "chain" && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1">
              <span>{t("Belge")}</span>
              <select aria-label={`${t("Belge")} ${t("Kaynak")}`} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={docCol} onChange={e => setDocCol(Number(e.target.value))}>
                {colOptions}
              </select>
            </label>
            <select aria-label={t("Grup")} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={expectedDocType} onChange={e => setExpectedDocType(e.target.value as ExpectedDocType)}>
              <option value="order">order</option>
              <option value="invoice">invoice</option>
              <option value="shipment">shipment</option>
              <option value="quote">quote</option>
              <option value="return">return</option>
              <option value="unknown">unknown</option>
            </select>
            <span data-testid="intake-accepted">{t("Geçerli")}: {intakeSummary.acceptedCount}</span>
            <span data-testid="intake-missing">{t("Boş")}: {intakeSummary.missingDocNumberCount}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label={t("Birim")} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={basisMethod} onChange={e => setBasisMethod(e.target.value as AllocMethod)}>
              <option value="weight">weight</option>
              <option value="volume">volume</option>
              <option value="value">value</option>
            </select>
            <select aria-label={t("Değer")} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={basisCol} onChange={e => setBasisCol(Number(e.target.value))}>
              {colOptions}
            </select>
            <input
              type="number"
              aria-label={`${t("Değer")} (${t("Birim")})`}
              className="w-16 rounded border border-border bg-background px-1 py-0.5 text-foreground"
              value={allocCents}
              onChange={e => setAllocCents(e.target.value)}
            />
            {!landedSplit.ready ? (
              <span data-testid="split-status">{t("Gerekli sütunlar bulunamadı")} ({landedSplit.reason})</span>
            ) : (
              <span data-testid="split-summary">
                {landedSplit.allocations.slice(0, 3).map(a => `${a.id}=${a.cents}`).join(", ")}
              </span>
            )}
          </div>
          {landedSplit.ready && landedSplit.allocations.length > 3 && (
            <details>
              <summary className="cursor-pointer text-foreground">{t("Önizleme")} ({landedSplit.allocations.length})</summary>
              <ul className="mt-1 space-y-0.5 pl-3">
                {landedSplit.allocations.map((a, idx) => (
                  <li key={`${a.id}-${idx}`}>{a.id}: {a.cents}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {tab === "finance" && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1">
              <span>{t("Bölge")}</span>
              <select aria-label={t("Bölge")} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={customerCol} onChange={e => setCustomerCol(Number(e.target.value))}>
                {colOptions}
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>{t("Tarih")}</span>
              <select aria-label={t("Tarih")} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={dateCol} onChange={e => setDateCol(Number(e.target.value))}>
                {colOptions}
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>{t("Değer")}</span>
              <select aria-label={`${t("Değer")} ${t("Kaynak")}`} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={amountCol} onChange={e => setAmountCol(Number(e.target.value))}>
                {colOptions}
              </select>
            </label>
            <label className="inline-flex items-center gap-1">
              <span>{t("Dönem")}</span>
              <select aria-label={t("Dönem")} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={periodCol} onChange={e => setPeriodCol(Number(e.target.value))}>
                {colOptions}
              </select>
            </label>
          </div>
          {!financeReady ? (
            <div data-testid="finance-missing">{t("Gerekli sütunlar bulunamadı")}</div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {availableCustomers.length > 0 && (
                <select aria-label={t("Kaynak")} className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={resolvedCustomer} onChange={e => setActiveCustomer(e.target.value)}>
                  {availableCustomers.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              )}
              <input
                type="number"
                aria-label={t("Fark")}
                placeholder="0"
                className="w-20 rounded border border-border bg-background px-1 py-0.5 text-foreground"
                value={paymentDraft}
                onChange={e => setPaymentDraft(e.target.value)}
              />
              {receiptAlloc && (
                <span data-testid="receipt-credit">{t("Fark")}: {receiptAlloc.unappliedCredit}</span>
              )}
            </div>
          )}
          {bridgeSummary && (
            <div data-testid="bridge-summary">
              {bridgeSummary.pStart} → {bridgeSummary.pEnd}: {bridgeSummary.opening} → {bridgeSummary.closing} ({bridgeSummary.reconciles ? "OK" : bridgeSummary.unexplained})
            </div>
          )}
        </div>
      )}

      {tab === "report" && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            aria-label={t("Satır")}
            className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground"
            value={lensRowDraft}
            onChange={e => setLensRowDraft(e.target.value)}
          />
          <input
            type="number"
            aria-label={t("Aralık")}
            className="w-12 rounded border border-border bg-background px-1 py-0.5 text-foreground"
            value={lensRadius}
            onChange={e => setLensRadius(e.target.value)}
          />
          {lensResult?.found && (
            <span data-testid="lens-rows">{t("Satır")}: {lensResult.rows.map(r => r.row).join(",")}</span>
          )}
          <select aria-label="A4 / Letter" className="rounded border border-border bg-background px-1 py-0.5 text-foreground" value={printSize} onChange={e => setPrintSize(e.target.value as "A4" | "Letter")}>
            <option value="A4">A4</option>
            <option value="Letter">Letter</option>
          </select>
          <span>{t("Grup")}: {printChunks.groups.length}</span>
          <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleAddReading}>
            + ({readingCount})
          </button>
          <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleClearReading} disabled={readingCount === 0}>
            {t("Temizle")}
          </button>
          <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleUndoClear} disabled={!canUndoClear}>
            {t("Geri al")}
          </button>
        </div>
      )}

      {tab === "rules" && (
        !rulesEval ? (
          <span>{t("Gerekli sütunlar bulunamadı")}</span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              aria-label="Min"
              placeholder="Min"
              className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground"
              value={minDraft}
              onChange={e => setMinDraft(e.target.value)}
            />
            <input
              type="number"
              aria-label="Max"
              placeholder="Max"
              className="w-14 rounded border border-border bg-background px-1 py-0.5 text-foreground"
              value={maxDraft}
              onChange={e => setMaxDraft(e.target.value)}
            />
            <span data-testid="rules-violations">{t("Geçerli")}: {Math.max(0, sampleRows.length - rulesEval.uniqueRowsWithViolations)}/{sampleRows.length} · ! {rulesEval.violations.length}</span>
            <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleDownloadRules}>
              {t("İndir")}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              aria-label={`${t("Kaynak")} .json`}
              className="max-w-[140px] text-[10px]"
              onChange={e => { void handleImportFile(e.target.files?.[0] ?? null); }}
            />
            {importedRules && (
              <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleCancelImport}>
                {t("Geri al")}
              </button>
            )}
            {bundleStatus && <span>{bundleStatus}</span>}
          </div>
        )
      )}
    </div>
  );
}
