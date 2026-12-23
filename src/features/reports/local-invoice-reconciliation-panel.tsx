import { useEffect, useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { Download, Scale, TriangleAlert } from "lucide-react";
import type { Analysis } from "../../../functions/src/contracts";
import type { LocalComparisonTable, LocalSummaryArtifact } from "../../../functions/src/analysis/local-summary";
import { Button } from "../../components/ui/button";
import { t } from "../../i18n/runtime";
import { getServices } from "../../lib/firebase";
import { downloadBlob } from "./download-blob";
import type { ComparisonNumberFormat } from "./local-period-comparison";
import {
  buildClaimFromSummarySentence,
  reconcileInvoiceWithTable,
  sumComparisonTableColumn,
} from "./local-invoice-reconciliation";

// 0040/181-190: Yalnız yerel emülatörde gerçek özet kanıtını ve gerçek tablo satırlarını kuruş düzeyinde mutabakata sokar; elle tutar veya güven almaz.
export function LocalInvoiceReconciliationPanel({ analysis }: { analysis: Analysis }) {
  const sources = useMemo(() => analysis.report?.sources ?? [], [analysis.report?.sources]);
  const hasDoc = sources.some(s => /\.(pdf|png|jpg|jpeg|txt)$/i.test(s.name));
  const hasTable = sources.some(s => /\.(csv|xlsx)$/i.test(s.name));
  const reqKey = `${analysis.id}:${analysis.artifactAttempt ?? ""}`;

  const [summaryArtifact, setSummaryArtifact] = useState<LocalSummaryArtifact | null>(null);
  const [tables, setTables] = useState<LocalComparisonTable[]>([]);
  const [loadedKey, setLoadedKey] = useState("");
  const [loadError, setLoadError] = useState("");
  const [selectedClaimIndex, setSelectedClaimIndex] = useState(0);
  const [tableIndex, setTableIndex] = useState(0);
  const [valueColumn, setValueColumn] = useState(0);
  const [tableUnit, setTableUnit] = useState("");
  const [documentPeriod, setDocumentPeriod] = useState("");
  const [tablePeriod, setTablePeriod] = useState("");
  const [numberFormat, setNumberFormat] = useState<ComparisonNumberFormat>("tr");
  const loading = hasDoc && hasTable && loadedKey !== reqKey;

  useEffect(() => {
    if (!hasDoc || !hasTable) return;
    let active = true;
    const fns = getServices().functions;
    Promise.all([
      httpsCallable<{ id: string }, { artifact?: LocalSummaryArtifact | null }>(fns, "getLocalGroundedSummary")({ id: analysis.id }),
      httpsCallable<{ id: string }, { tables?: LocalComparisonTable[] }>(fns, "getLocalComparisonTables")({ id: analysis.id }),
    ])
      .then(([summaryRes, tablesRes]) => {
        if (!active) return;
        setSummaryArtifact(summaryRes.data?.artifact ?? null);
        setTables(tablesRes.data?.tables ?? []);
        setLoadError("");
        setSelectedClaimIndex(0);
        setTableIndex(0);
        setValueColumn(0);
        setLoadedKey(reqKey);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(t("Yerel özet veya tablo kanıtları yüklenemedi."));
        setLoadedKey(reqKey);
      });
    return () => { active = false; };
  }, [analysis.id, reqKey, hasDoc, hasTable]);

  const claims = summaryArtifact?.summary ?? [];
  const activeClaim = claims[selectedClaimIndex] ?? null;
  const activeTable = tables[tableIndex] ?? null;

  const activeRegionConfidence = useMemo(() => {
    if (!activeClaim || !summaryArtifact) return null;
    const chunk = summaryArtifact.extractedTexts.find(
      item => item.sourceId === activeClaim.sourceId && item.chunkId === activeClaim.chunkId,
    );
    const regions = chunk?.regions ?? [];
    if (!regions.length) return null;
    if (activeClaim.bbox) {
      const exact = regions.find(r =>
        Math.abs(r.bbox.x - activeClaim.bbox!.x) < 1e-4
        && Math.abs(r.bbox.y - activeClaim.bbox!.y) < 1e-4);
      if (exact) return exact.confidence;
    }
    return Math.min(...regions.map(r => r.confidence));
  }, [activeClaim, summaryArtifact]);

  const result = useMemo(() => {
    if (!activeClaim || !activeTable) return null;
    const docClaim = buildClaimFromSummarySentence(activeClaim, {
      preparationAttempt: summaryArtifact?.preparationAttempt,
      numberFormat,
      regionConfidence: activeRegionConfidence,
      period: documentPeriod.trim() || null,
    });
    const tableSum = sumComparisonTableColumn(activeTable, valueColumn, numberFormat);
    const sourceShaMap = new Map(sources.map(s => [s.id, s.sha256]));
    return reconcileInvoiceWithTable(
      docClaim,
      tableSum.physicalRows.length > 0
        ? {
            sourceId: activeTable.sourceId,
            fileName: activeTable.fileName,
            sha256: activeTable.sha256,
            preparationAttempt: analysis.artifactAttempt,
            totalScaled: tableSum.totalScaled,
            unit: tableUnit.trim().toUpperCase() || null,
            period: tablePeriod.trim() || null,
            physicalRows: tableSum.physicalRows,
          }
        : null,
      analysis.artifactAttempt,
      sourceShaMap,
    );
  }, [activeClaim, activeRegionConfidence, activeTable, analysis.artifactAttempt, documentPeriod, numberFormat, sources, summaryArtifact?.preparationAttempt, tablePeriod, tableUnit, valueColumn]);

  if (!hasDoc || !hasTable) return null;

  function downloadReport() {
    if (!result) return;
    const lines = [
      "# Yerel belge mutabakat tutanağı",
      `- Durum: ${result.status}`,
      `- Belge: ${result.documentCitation.fileName} (${result.documentCitation.sourceId} / ${result.documentCitation.chunkId})`,
      `- Kaynak kökeni: ${result.documentCitation.origin ?? "bilinmiyor"}`,
      `- Tablo satırları: ${result.tablePhysicalRows.join(", ") || "—"}`,
      `- Belge tutarı: ${result.documentAmount ?? "—"} ${result.unit ?? ""}`,
      `- Tablo toplamı: ${result.tableTotal ?? "—"} ${result.unit ?? ""}`,
      `- Fark: ${result.difference ?? "—"} ${result.unit ?? ""}`,
      `- Açıklama: ${result.note}`,
    ];
    downloadBlob(new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }), "local-reconciliation-report.md");
  }

  return (
    <section className="mt-6 rounded-2xl border border-dashed border-primary/30 bg-card p-5 text-xs" aria-label={t("Yerel belge mutabakatı")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Scale className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>{t("Yerel belge mutabakatı")}</span>
        </h3>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] text-muted-foreground">{t("Yalnız yerel emülatör")}</span>
      </div>
      {loading && <p className="mt-3 text-muted-foreground">{t("Kanıtlar yükleniyor…")}</p>}
      {loadError && <p role="alert" className="mt-3 text-destructive">{loadError}</p>}
      {!loading && !loadError && claims.length === 0 && (
        <p className="mt-3 text-muted-foreground">{t("Mutabakat için önce yerel kaynaklı özeti oluşturun.")}</p>
      )}
      {!loading && claims.length > 0 && tables.length > 0 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 sm:col-span-2 lg:col-span-3">
            <span className="text-muted-foreground">{t("Belge kanıtı")}</span>
            <select value={selectedClaimIndex} onChange={e => setSelectedClaimIndex(Number(e.target.value))} className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs">
              {claims.map((claim, idx) => (
                <option key={`${claim.chunkId}-${idx}`} value={idx}>
                  {claim.fileName} ({claim.origin ?? "text-layer"}): {claim.text.slice(0, 90)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">{t("Tablo")}</span>
            <select value={tableIndex} onChange={e => { setTableIndex(Number(e.target.value)); setValueColumn(0); }} className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs">
              {tables.map((tbl, idx) => (
                <option key={`${tbl.sourceId}-${tbl.sheet ?? "csv"}`} value={idx}>
                  {tbl.fileName}{tbl.sheet ? ` / ${tbl.sheet}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">{t("Ölçüm sütunu")}</span>
            <select value={valueColumn} onChange={e => setValueColumn(Number(e.target.value))} className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs">
              {(activeTable?.columns ?? []).map((col, idx) => (
                <option key={`${col}-${idx}`} value={idx}>{col}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">{t("Sayı biçimi")}</span>
            <select value={numberFormat} onChange={e => setNumberFormat(e.target.value as ComparisonNumberFormat)} className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs">
              <option value="tr">1.234,56</option>
              <option value="en">1,234.56</option>
              <option value="plain">1234.56</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">{t("Para birimi")}</span>
            <input value={tableUnit} onChange={e => setTableUnit(e.target.value)} placeholder="TRY" className="h-9 w-full rounded-xl border border-border bg-background px-2 text-xs" />
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">{t("Belge dönemi")}</span>
            <input value={documentPeriod} onChange={e => setDocumentPeriod(e.target.value)} placeholder="2026-10" className="h-9 w-full rounded-xl border border-border bg-background px-2 text-xs" />
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">{t("Tablo dönemi")}</span>
            <input value={tablePeriod} onChange={e => setTablePeriod(e.target.value)} placeholder="2026-11" className="h-9 w-full rounded-xl border border-border bg-background px-2 text-xs" />
          </label>
        </div>
      )}
      {result && (
        <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3">
          <div className="flex items-start gap-2">
            {result.status !== "exact-match" && <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />}
            <div>
              <p className="font-medium text-foreground">{result.note}</p>
              {result.difference !== null && (
                <p className="text-muted-foreground">{t("Fark")}: {result.difference} {result.unit ?? ""}</p>
              )}
              {result.tablePhysicalRows.length > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  {t("Kaynak satırlar")}: {result.tablePhysicalRows.slice(0, 8).join(", ")}
                </p>
              )}
            </div>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={downloadReport}>
            <Download className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t("Mutabakat tutanağını indir")}
          </Button>
        </div>
      )}
    </section>
  );
}
