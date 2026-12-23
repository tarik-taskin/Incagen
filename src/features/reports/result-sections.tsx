import { reportColors } from "./report-colors";
import { useTheme } from "../../hooks/use-theme";
import { t, useLocale, localeTag } from "../../i18n/runtime";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, ArrowUpRight, ChevronDown, Download, FileCheck2, ShieldCheck, Sparkles } from "lucide-react";
import type { AiResult } from "../../../functions/src/analysis/result-contract";
import { ReportReveal } from "./report-primitives";
import { ReportChart } from "./report-chart";
import { reportNumber } from "./report-format";
import { downloadBlob } from "./download-blob";
import { MetricsCsvDownload, type MetricsCsvAction } from "./metrics-csv-download";
import { computeSelectedReportScope } from "./report-markdown";
import { SourceDialog, type ReportSource, type SourceSelection } from "./source-dialog";

export const reportPanel = "surface min-w-0 rounded-3xl border border-border/75 bg-card shadow-[0_8px_30px_-22px_rgba(70,35,110,0.22)]";
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

// Ayrıntıları kaybetmeden bölümün amacını ön planda tutar; yerel details klavye ve erişilebilirlik davranışını sağlar.
export function ReportDetails({ id, title, description, children }: { id?: string; title: string; description: string; children: ReactNode }) {
  useLocale();
  return <details id={id} className={`${reportPanel} group mt-5 scroll-mt-32`}>
    <summary className={`flex cursor-pointer list-none items-center justify-between gap-5 rounded-3xl p-5 sm:p-6 [&::-webkit-details-marker]:hidden ${focus}`}><span><span className="block text-base font-semibold tracking-tight">{t(title)}</span><span className="mt-1 block text-xs leading-6 text-muted-foreground">{t(description)}</span></span><ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-primary transition-transform group-open:rotate-180 dark:text-secondary" /></summary>
    <div className="border-t border-border/60 p-4 sm:p-6">{children}</div>
  </details>;
}

// Analiz türünden bağımsız olarak bulguyu, yorum niteliğini ve eylemin dayanağını aynı sözleşmeden sunar.
export function ReportFindings({ result, onOpen, translateContent = true, verifiedBoundary = false, contentLocale, visibleFindings, selectedFindingIds, onToggleFinding, beforeFindings }: { result: AiResult; onOpen: (selection: SourceSelection) => void; translateContent?: boolean; verifiedBoundary?: boolean; contentLocale?: string; visibleFindings?: AiResult["findings"]; selectedFindingIds?: string[]; onToggleFinding?: (findingId: string) => void; beforeFindings?: ReactNode }) {
  useLocale();
  const content = (value: string) => translateContent ? t(value) : value;
  const contentLang = !translateContent ? contentLocale : undefined;
  const shownFindings = visibleFindings ?? result.findings;
  const shownIdSet = new Set(shownFindings.map(f => f.id));
  const hasSelection = Boolean(selectedFindingIds && selectedFindingIds.length > 0);
  const selectedScope = useMemo(
    () => (hasSelection ? computeSelectedReportScope(result, selectedFindingIds!) : null),
    [hasSelection, result, selectedFindingIds],
  );
  const visibleRecIds = useMemo(
    () => new Set(selectedScope ? selectedScope.visibleRecommendations.map(rec => rec.id) : result.recommendations.map(rec => rec.id)),
    [result.recommendations, selectedScope],
  );
  // 059: Tüm bulgular DOM'da tutulur; ekranda arama filtresi uygulanır, baskıda seçim yoksa tümü, seçim varsa yalnız seçililer çıkar.
  const renderList = result.findings;
  return <section id="bulgular" className="mt-10 scroll-mt-32" aria-labelledby="findings-title"><div className="mb-5"><div className="flex flex-wrap items-center gap-2"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary dark:text-secondary">{t("Öne çıkan bulgular")}</p>{verifiedBoundary && <span className="inline-flex items-center gap-1 rounded-full border border-primary/20 bg-primary/[0.06] px-2.5 py-0.5 text-[10px] font-medium text-primary dark:border-secondary/25 dark:bg-secondary/10 dark:text-secondary"><Sparkles className="h-3 w-3" aria-hidden="true" />{t("Model yorumu")}</span>}</div><h2 id="findings-title" tabIndex={-1} className="mt-2 text-2xl font-semibold tracking-tight focus:outline-none">{t("Bulgudan sonraki adıma.")}</h2></div>{beforeFindings}<div className={`grid gap-4 md:grid-cols-2 ${shownFindings.length === 2 || shownFindings.length === 4 ? "xl:grid-cols-2" : "xl:grid-cols-3"}`}>{renderList.map((finding, index) => { const isSelected = Boolean(selectedFindingIds?.includes(finding.id)); const isSearchVisible = shownIdSet.has(finding.id); const hiddenClasses = hasSelection ? `${!isSearchVisible ? "hidden" : ""} ${!isSelected ? "print:hidden" : "print:flex"}` : `${!isSearchVisible ? "hidden print:flex" : ""}`; return <ReportReveal key={finding.id} delay={index * 0.04}><article data-finding-id={finding.id} className={`${reportPanel} flex h-full flex-col p-6 ${hiddenClasses} ${isSelected ? "border-primary/45 ring-1 ring-primary/25 dark:border-secondary/45 dark:ring-secondary/25" : ""}`}><div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2">{onToggleFinding && <input type="checkbox" aria-label={t("{0} bulgusunu seç", content(finding.title))} checked={isSelected} onChange={() => onToggleFinding(finding.id)} className="print:hidden h-4 w-4 rounded border-border accent-primary" />}<span className="text-xs font-semibold text-primary dark:text-secondary">{String(index + 1).padStart(2, "0")}</span></div><span className="rounded-full bg-muted px-2.5 py-1 text-[10px] text-muted-foreground">{finding.kind === "observation" ? t("Gözlem") : t("Yorum")}</span></div><h3 lang={contentLang} dir="auto" className="mt-4 text-lg font-semibold leading-snug tracking-tight [overflow-wrap:anywhere]">{content(finding.title)}</h3>{finding.statements.map((statement, n) => <p key={n} lang={contentLang} dir="auto" className="mt-3 text-sm leading-7 text-muted-foreground [overflow-wrap:anywhere]">{content(statement.text)}</p>)}<button onClick={() => onOpen({ title: finding.title, evidence: finding.statements.flatMap(item => item.evidence) })} className={`mt-auto inline-flex w-fit items-center gap-2 rounded pt-5 text-xs font-semibold text-primary dark:text-secondary ${focus}`}>{t("Kaynakları incele")}<ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" /></button></article></ReportReveal>; })}</div>
    {result.recommendations.length > 0 && <ReportDetails title={t("Sonraki adımlar")} description="Bulgulara bağlı önerileri ve dayanaklarını inceleyin."><ol className="space-y-5">{result.recommendations.map(item => <li key={item.id} data-recommendation-id={item.id} className={`flex gap-3 ${hasSelection && !visibleRecIds.has(item.id) ? "print:hidden" : ""}`}><ArrowRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-primary dark:text-secondary rtl:-scale-x-100" /><div className="min-w-0"><p lang={contentLang} dir="auto" className="text-sm leading-7 [overflow-wrap:anywhere]">{content(item.action)}</p><div className="mt-2 flex flex-wrap gap-2">{item.basisFindingIds.map(id => { const finding = result.findings.find(value => value.id === id)!; return <button key={id} title={t("{0} kaynağını incele", content(finding.title))} onClick={() => onOpen({ title: finding.title, evidence: finding.statements.flatMap(statement => statement.evidence) })} className={`rounded-lg bg-muted px-2.5 py-1.5 text-start text-xs text-primary [overflow-wrap:anywhere] dark:text-secondary ${focus}`}>{content(finding.title)}</button>; })}</div></div></li>)}</ol></ReportDetails>}
  </section>;
}

// Uzun sayım birimlerini küçük tipografiyle ayırır; tam yerel ifade ekran okuyucuda ve Arapça ikil biçimde korunur.
function ReportMetricValue({ value, unit, compact = true }: { value: number | null; unit: string; compact?: boolean }) {
  const formatted = reportNumber(value, unit, compact);
  if (value === null || !["yorum", "sipariş", "count"].includes(unit)) return <>{formatted}</>;
  const label = t(unit === "count" ? "kayıt" : unit, value);
  if (formatted === label) return <>{formatted}</>;
  return <><span className="sr-only">{formatted}</span><span aria-hidden="true" className="flex flex-wrap items-baseline gap-x-2 gap-y-1"><span className="min-w-0 [overflow-wrap:anywhere]">{reportNumber(value, "", compact)}</span><span className="min-w-0 max-w-full text-sm font-medium tracking-normal text-muted-foreground [overflow-wrap:anywhere]">{label}</span></span></>;
}

// Yapılandırılmış metrik ve grafiklerden görünüm üretir; eksik değeri sıfıra dönüştürmez, metin raporuna grafik dayatmaz.
type AdaptiveReportProps = {
  result: AiResult;
  sources: ReportSource[];
  featuredMetricIds?: string[];
  headerActions?: ReactNode;
  metricsCsv?: MetricsCsvAction;
  children?: ReactNode;
  renderDetails?: (openSource: (selection: SourceSelection) => void) => ReactNode;
  translateContent?: boolean;
  compactMetrics?: boolean;
  verifiedBoundary?: boolean;
  contentLocale?: string;
  onDownloadSource?: (source: ReportSource, signal?: AbortSignal) => Promise<void>;
  visibleFindings?: AiResult["findings"];
  selectedFindingIds?: string[];
  onToggleFinding?: (findingId: string) => void;
  beforeFindings?: ReactNode;
  afterMetrics?: (openSource: (selection: SourceSelection) => void) => ReactNode;
};

// Başka bir rapora geçildiğinde açık dayanak ve yerel inceleme durumu taşınmaz.
export function AdaptiveReport(props: AdaptiveReportProps) {
  return <ReportSession key={props.result.analysisId} {...props} />;
}

// Grafik veri tablosunu konu veya ham sayısal değere göre sıralar; eksik değerleri her zaman sonda korur.
function SortableChartTable({
  dataset,
  content,
  onOpenMetric,
}: {
  dataset: AiResult["datasets"][number];
  content: (value: string) => string;
  onOpenMetric: (metricId: string) => void;
}) {
  useLocale();
  const locale = localeTag();
  const [sort, setSort] = useState<{ key: "label" | "value"; direction: "ascending" | "descending" } | null>(null);

  const toggle = (key: "label" | "value") => {
    setSort(current => (current?.key !== key ? { key, direction: "ascending" } : current.direction === "ascending" ? { key, direction: "descending" } : null));
  };

  const rows = useMemo(() => {
    if (!sort) return dataset.points;
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    const factor = sort.direction === "ascending" ? 1 : -1;
    return [...dataset.points].sort((a, b) => {
      if (sort.key === "value") {
        if (a.value === null && b.value === null) return 0;
        if (a.value === null) return 1;
        if (b.value === null) return -1;
        return (a.value - b.value) * factor;
      }
      return collator.compare(content(a.label), content(b.label)) * factor;
    });
  }, [dataset.points, sort, locale, content]);

  const sortIcon = (key: "label" | "value") => {
    if (sort?.key !== key) return <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />;
    return sort.direction === "ascending" ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />;
  };

  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-start">
        <caption className="sr-only">{content(dataset.label)}</caption>
        <thead>
          <tr>
            <th scope="col" aria-sort={sort?.key === "label" ? sort.direction : "none"} className="py-3 pe-3 font-medium">
              <button type="button" onClick={() => toggle("label")} className={`inline-flex items-center gap-1.5 rounded py-1 font-medium hover:text-primary dark:hover:text-secondary ${focus}`}>
                <span>{t("Konu")}</span>
                {sortIcon("label")}
              </button>
            </th>
            <th scope="col" aria-sort={sort?.key === "value" ? sort.direction : "none"} className="px-3 py-3 text-end font-medium">
              <button type="button" onClick={() => toggle("value")} className={`ms-auto inline-flex items-center gap-1.5 rounded py-1 font-medium hover:text-primary dark:hover:text-secondary ${focus}`}>
                <span>{t("Değer")}</span>
                {sortIcon("value")}
              </button>
            </th>
            <th scope="col" className="py-3 ps-3 text-end font-medium">{t("Kaynak")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(point => (
            <tr key={point.metricId} className="border-t border-border">
              <th scope="row" dir="auto" className="py-3 pe-3 font-normal [overflow-wrap:anywhere]"><bdi dir="auto">{content(point.label)}</bdi></th>
              <td className="whitespace-nowrap px-3 py-3 text-end tabular-nums">{reportNumber(point.value, dataset.unit)}</td>
              <td className="py-3 ps-3 text-end"><button onClick={() => onOpenMetric(point.metricId)} aria-label={t("{0} kaynağı", point.label)} className={`rounded p-2 text-primary dark:text-secondary ${focus}`}><ArrowUpRight className="h-4 w-4" aria-hidden="true" /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Grafik kartını canlı SVG dışa aktarma, erişilebilir veri tablosu ve kaynak bağlantılarıyla sunar.
function ChartCard({
  chart,
  dataset,
  colors,
  verifiedBoundary,
  translateContent,
  contentLang,
  content,
  onOpenMetric,
}: {
  chart: AiResult["charts"][number];
  dataset: AiResult["datasets"][number];
  colors: readonly string[];
  verifiedBoundary: boolean;
  translateContent: boolean;
  contentLang?: string;
  content: (value: string) => string;
  onOpenMetric: (metricId: string) => void;
}) {
  const exporterRef = useRef<(() => string | null) | null>(null);
  const [exportStatus, setExportStatus] = useState("");
  const [exportError, setExportError] = useState("");
  const handleExportReady = useCallback((exporter: (() => string | null) | null) => {
    exporterRef.current = exporter;
  }, []);

  function downloadSvg() {
    setExportError("");
    const svg = exporterRef.current?.();
    if (!svg) {
      setExportStatus("");
      setExportError("Grafik dosyası hazırlanamadı.");
      return;
    }
    const safeId = chart.id.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "chart";
    downloadBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), `incagen-chart-${safeId}.svg`);
    setExportStatus("Grafik SVG olarak indirildi.");
  }

  return (
    <section className={`${reportPanel} p-5 sm:p-6 ${verifiedBoundary ? "border-emerald-500/20" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 lang={contentLang} dir="auto" className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">{content(chart.title)}</h2>
        <div className="flex items-center gap-2">
          <span className="shrink-0 rounded-lg bg-muted px-2 py-1 text-[10px] text-muted-foreground">{t(dataset.unit)}</span>
          <button type="button" onClick={downloadSvg} className={`print:hidden inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-background/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground ${focus}`} aria-label={t("{0} grafiğini SVG olarak indir", content(chart.title))}>
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t("SVG indir")}</span>
          </button>
        </div>
      </div>
      {exportStatus && !exportError && <span role="status" className="sr-only">{t(exportStatus)}</span>}
      {exportError && <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{t(exportError)}</p>}
      <ReportChart dataset={dataset} type={chart.type} translateContent={translateContent} onPoint={onOpenMetric} onExportReady={handleExportReady} testId={`chart-${chart.id}`} />
      {chart.type === "donut" && (
        <>
          <ul aria-label={content(dataset.label)} className="mb-4 mt-1 space-y-1">
            {dataset.points.map((point, n) => (
              <li key={point.metricId}>
                <button onClick={() => onOpenMetric(point.metricId)} className={`flex min-h-10 w-full items-center gap-2 rounded-xl px-2 py-2 text-xs transition-colors hover:bg-muted ${focus}`}>
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colors[n % colors.length] }} />
                  <span dir="auto">{content(point.label)}</span>
                  <span className="ms-auto font-semibold tabular-nums">{reportNumber(point.value, "")}</span>
                  <ArrowUpRight aria-hidden="true" className="ms-1 h-3.5 w-3.5 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
          <p className="mb-4 text-[11px] leading-5 text-muted-foreground">{t("Örnek yorumlar için elle belirlenmiş duygu etiketleri.")}</p>
        </>
      )}
      <details className="border-t border-border pt-3 text-xs">
        <summary className={`w-fit cursor-pointer rounded py-2 font-medium ${focus}`}>{t("Veri tablosu")}</summary>
        <SortableChartTable dataset={dataset} content={content} onOpenMetric={onOpenMetric} />
      </details>
    </section>
  );
}

// Aynı rapordaki metrik, grafik ve bulgular tek bir kaynak seçimini paylaşır.
function ReportSession({ result, sources, featuredMetricIds, headerActions, metricsCsv, children, renderDetails, translateContent = true, compactMetrics = true, verifiedBoundary = false, contentLocale, onDownloadSource, visibleFindings, selectedFindingIds, onToggleFinding, beforeFindings, afterMetrics }: AdaptiveReportProps) {
  useLocale();
  const { theme } = useTheme();
  const colors = reportColors(theme);
  const content = useCallback((value: string) => translateContent ? t(value) : value, [translateContent]);
  const contentLang = !translateContent ? contentLocale : undefined;
  const [selection, setSelection] = useState<SourceSelection | null>(null);
  const featured = featuredMetricIds ? featuredMetricIds.map(id => result.metrics.find(item => item.id === id)).filter(item => item !== undefined) : result.metrics.slice(0, 4);
  const openMetric = (id: string) => { const metric = result.metrics.find(item => item.id === id); if (metric) setSelection({ title: metric.label, evidence: metric.evidence, method: metric.method }); };
  const hasSelection = Boolean(selectedFindingIds && selectedFindingIds.length > 0);
  const selectedScope = useMemo(
    () => (hasSelection ? computeSelectedReportScope(result, selectedFindingIds!) : null),
    [hasSelection, result, selectedFindingIds],
  );
  const allowedCsvMetrics = selectedScope ? selectedScope.visibleMetrics : result.metrics;
  const visibleSummarySet = useMemo(
    () => new Set(selectedScope ? selectedScope.visibleSummary : result.summary),
    [result.summary, selectedScope],
  );
  return <>
    {headerActions ? (
      <div className="print:hidden mb-5 flex flex-wrap items-center justify-between gap-3">
        {headerActions}
        {metricsCsv && <MetricsCsvDownload {...metricsCsv} metrics={allowedCsvMetrics} sources={sources} inline />}
      </div>
    ) : metricsCsv ? <div className="print:hidden"><MetricsCsvDownload {...metricsCsv} metrics={allowedCsvMetrics} sources={sources} /></div> : null}
    {verifiedBoundary && (
      <nav aria-label={t("Rapor bölümleri")} className="print:hidden mb-5 flex flex-wrap items-center gap-2 text-xs">
        {featured.length > 0 && <a href="#metrikler" className={`rounded-full border border-border bg-card px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground ${focus}`}>{t("Metrikler")}</a>}
        <a href="#result-summary-panel" className={`rounded-full border border-border bg-card px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground ${focus}`}>{t("Özet")}</a>
        {result.charts.length > 0 && <a href="#grafikler" className={`rounded-full border border-border bg-card px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground ${focus}`}>{t("Grafikler")}</a>}
        <a href="#bulgular" className={`rounded-full border border-border bg-card px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground ${focus}`}>{t("Bulgular")}</a>
        <a href="#kapsam-yontem" className={`rounded-full border border-border bg-card px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground ${focus}`}>{t("Kapsam")}</a>
      </nav>
    )}
    {featured.length > 0 && <section id="metrikler" className="scroll-mt-32" aria-label={t("Öne çıkan metrikler")}>
      {verifiedBoundary && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300"><ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />{t("Doğrulanmış hesaplar")}</span>
        <span className="text-[11px] text-muted-foreground">{t("Kaynak satırlarından deterministik olarak hesaplanır; model metrik üretmez.")}</span>
      </div>}
      <div className={`grid gap-3 ${compactMetrics ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"} ${featured.length > 2 ? "lg:grid-cols-4" : ""}`}>{featured.map(metric => <ReportReveal key={metric.id}><button data-metric-id={metric.id} onClick={() => openMetric(metric.id)} className={`${reportPanel} h-full w-full p-5 text-start transition-colors hover:border-primary/30 sm:p-6 ${verifiedBoundary ? "border-emerald-500/20" : ""} ${selectedScope && !selectedScope.allowedMetricIds.has(metric.id) ? "print:hidden" : ""} ${focus}`}><span lang={contentLang} dir="auto" className="text-xs text-muted-foreground">{content(metric.label)}</span><span className="mt-3 block text-3xl font-semibold tabular-nums tracking-tight [overflow-wrap:anywhere]"><ReportMetricValue value={metric.value} unit={metric.unit} compact={compactMetrics} /></span><span className="mt-3 block text-[11px] leading-5 text-muted-foreground">{metric.status === "unavailable" ? t(metric.reason) : t("Dayanağını incele")}</span></button></ReportReveal>)}</div>
    </section>}
    {afterMetrics?.(setSelection)}
    <section id="result-summary-panel" className={`${reportPanel} my-5 scroll-mt-32 p-6 sm:p-8 ${verifiedBoundary ? "border-primary/20 bg-primary/[0.02] dark:border-secondary/25 dark:bg-secondary/[0.025]" : ""}`} aria-labelledby="result-summary"><div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-primary dark:text-secondary"><span className="inline-flex items-center gap-2">{verifiedBoundary ? <Sparkles className="h-4 w-4" aria-hidden="true" /> : <FileCheck2 className="h-4 w-4" aria-hidden="true" />}{verifiedBoundary ? t("Model yorumu · Kaynaklı özet") : t("Kaynaklı özet")}</span>{verifiedBoundary && <span className="rounded-full border border-primary/20 bg-card px-2.5 py-0.5 text-[10px] font-normal text-muted-foreground dark:border-secondary/25">{t("Doğrulanmış hesaplara dayalı yapay zekâ özeti")}</span>}</div><h2 id="result-summary" className="sr-only">{t("Yönetici özeti")}</h2>{result.summary.map((statement, index) => <p key={index} lang={contentLang} dir="auto" className={`max-w-4xl text-base leading-8 [overflow-wrap:anywhere] ${selectedScope && !visibleSummarySet.has(statement) ? "print:hidden" : ""}`}>{content(statement.text)}</p>)}</section>
    {result.charts.length > 0 && <div id="grafikler" className={`scroll-mt-32 grid gap-5 ${result.charts.length === 1 ? "" : result.charts.length === 3 ? "xl:grid-cols-3" : "lg:grid-cols-2"}`}>{result.charts.map((chart, index) => { const dataset = result.datasets.find(item => item.id === chart.datasetId)!; const chartExcluded = Boolean(selectedScope && !dataset.points.every(pt => selectedScope.allowedMetricIds.has(pt.metricId))); return <div key={chart.id} data-chart-id={chart.id} className={chartExcluded ? "print:hidden" : ""}><ReportReveal delay={index * 0.04}><ChartCard chart={chart} dataset={dataset} colors={colors} verifiedBoundary={verifiedBoundary} translateContent={translateContent} contentLang={contentLang} content={content} onOpenMetric={openMetric} /></ReportReveal></div>; })}</div>}
    <ReportFindings result={result} onOpen={setSelection} translateContent={translateContent} verifiedBoundary={verifiedBoundary} contentLocale={contentLocale} visibleFindings={visibleFindings} selectedFindingIds={selectedFindingIds} onToggleFinding={onToggleFinding} beforeFindings={beforeFindings} />
    {renderDetails ? renderDetails(setSelection) : children}
    <ReportDetails id="kapsam-yontem" title={t("Kapsam ve hesap yöntemleri")} description="Analiz hedefi, kaynak kapsamı ve değerlendirme sınırları."><p lang={contentLang} dir="auto" className="text-sm leading-7">{content(result.objective)}</p><ul className="mt-4 space-y-3 text-xs leading-6 text-muted-foreground">{result.limitations.map(item => <li key={item} lang={contentLang} dir="auto">{content(item)}</li>)}</ul></ReportDetails>
    <AnimatePresence>{selection && <SourceDialog selection={selection} sources={sources} translateContent={translateContent} onDownloadSource={onDownloadSource} onClose={() => setSelection(null)} />}</AnimatePresence>
  </>;
}
