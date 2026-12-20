import { useState } from "react";
import { Download, Scale, TriangleAlert } from "lucide-react";
import type { Analysis } from "../../../functions/src/contracts";
import { Button } from "../../components/ui/button";
import { t } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { parseScaledDecimal, type ComparisonNumberFormat } from "./local-period-comparison";
import { reconcileInvoiceWithTable } from "./local-invoice-reconciliation";

// 151-160: Yalnız yerel emülatörde belge tutarı ile tablo toplamını kuruş düzeyinde karşılaştırır; üretim paketine girmez.
export function LocalInvoiceReconciliationPanel({ analysis }: { analysis: Analysis }) {
  const sources = analysis.report?.sources ?? [];
  const docSources = sources.filter(s => /\.(pdf|png|jpg|jpeg|txt)$/i.test(s.name));
  const tableSources = sources.filter(s => /\.(csv|xlsx)$/i.test(s.name));

  const [docSourceId, setDocSourceId] = useState(docSources[0]?.id ?? "");
  const [tableSourceId, setTableSourceId] = useState(tableSources[0]?.id ?? "");
  const [rawAmount, setRawAmount] = useState("");
  const [rawTableTotal, setRawTableTotal] = useState("");
  const [unit, setUnit] = useState("");
  const [period, setPeriod] = useState("");
  const [numberFormat, setNumberFormat] = useState<ComparisonNumberFormat>("tr");
  const [confidence, setConfidence] = useState("1");

  const docSource = docSources.find(s => s.id === docSourceId) ?? null;
  const tableSource = tableSources.find(s => s.id === tableSourceId) ?? null;

  const result = (() => {
    if (!docSource || !tableSource || !rawAmount.trim() || !rawTableTotal.trim()) return null;
    const totalScaled = parseScaledDecimal(rawTableTotal, numberFormat);
    if (totalScaled === null) return null;
    const sourceShaMap = new Map(sources.map(s => [s.id, s.sha256]));
    return reconcileInvoiceWithTable(
      {
        sourceId: docSource.id,
        fileName: docSource.name,
        sha256: docSource.sha256,
        preparationAttempt: analysis.artifactAttempt,
        rawAmount,
        numberFormat,
        unit: unit.trim() || null,
        period: period.trim() || null,
        confidence: Number(confidence),
        citation: {
          sourceId: docSource.id,
          fileName: docSource.name,
          sha256: docSource.sha256,
          chunkId: `${docSource.id}:manual`,
          locator: { section: "body" },
          origin: /\.(png|jpg|jpeg)$/i.test(docSource.name) ? "ocr" : "text-layer",
        },
      },
      {
        sourceId: tableSource.id,
        fileName: tableSource.name,
        sha256: tableSource.sha256,
        preparationAttempt: analysis.artifactAttempt,
        totalScaled,
        unit: unit.trim() || null,
        period: period.trim() || null,
        physicalRows: [2],
      },
      analysis.artifactAttempt,
      sourceShaMap,
    );
  })();

  if (docSources.length === 0 || tableSources.length === 0) return null;

  function downloadReport() {
    if (!result) return;
    const lines = [
      "# Yerel belge mutabakat tutanağı",
      `- Durum: ${result.status}`,
      `- Belge: ${result.documentCitation.fileName} (${result.documentCitation.sourceId})`,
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
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1">
          <span className="text-muted-foreground">{t("Belge")}</span>
          <select value={docSourceId} onChange={e => setDocSourceId(e.target.value)} className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs">
            {docSources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">{t("Tablo")}</span>
          <select value={tableSourceId} onChange={e => setTableSourceId(e.target.value)} className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs">
            {tableSources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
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
          <span className="text-muted-foreground">{t("Belge tutarı")}</span>
          <input value={rawAmount} onChange={e => setRawAmount(e.target.value)} placeholder="1.250,00" className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs" />
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">{t("Tablo toplamı")}</span>
          <input value={rawTableTotal} onChange={e => setRawTableTotal(e.target.value)} placeholder="1.249,99" className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs" />
        </label>
        <label className="space-y-1">
          <span className="text-muted-foreground">{t("Para birimi")} / {t("Dönem")}</span>
          <div className="flex gap-1.5">
            <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="TRY" className="h-9 w-1/2 rounded-xl border border-border bg-background px-2 text-xs" />
            <input value={period} onChange={e => setPeriod(e.target.value)} placeholder="2026-10" className="h-9 w-1/2 rounded-xl border border-border bg-background px-2 text-xs" />
          </div>
        </label>
      </div>
      <label className="mt-2 inline-flex items-center gap-2 text-[11px] text-muted-foreground">
        <span>{t("OCR güveni")}:</span>
        <input type="number" min="0" max="1" step="0.05" value={confidence} onChange={e => setConfidence(e.target.value)} className="h-7 w-20 rounded border border-border bg-background px-2 text-xs" />
      </label>
      {result && (
        <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3">
          <div className="flex items-start gap-2">
            {result.status !== "exact-match" && <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />}
            <div>
              <p className="font-medium text-foreground">{result.note}</p>
              {result.difference !== null && (
                <p className="text-muted-foreground">{t("Fark")}: {result.difference} {result.unit ?? ""}</p>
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
