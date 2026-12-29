import { getBytes, ref } from "firebase/storage";
import { ArrowUpRight, Check, Copy, Download, FileCheck2, Printer, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AiArtifact } from "../../../functions/src/analysis/tabular-storage";
import type { AiJob } from "../../../functions/src/analysis/tabular-contract";
import { resolveAnalysisSourcePath } from "../../../functions/src/contracts";
import type { ReportSource } from "./source-dialog";
import { getServices } from "../../lib/firebase";
import { useAuth } from "../../lib/auth-context";
import { t, useLocale, languages, localeTag } from "../../i18n/runtime";
import { Button } from "../../components/ui/button";
import { AdaptiveReport, ReportDetails } from "./result-sections";
import { reportDuration } from "./report-format";
import { downloadBlob } from "./download-blob";
import { DownloadError, verifySourceIntegrity } from "./source-integrity";
import { createReportMarkdown } from "./report-markdown";
import { compareReportGroups } from "./group-compare";
import { searchReportFindings, type ReportFindingKindFilter } from "./report-search";
import { buildReadableReportSummary } from "./task49-report-archive";

// Kaydedilmiş raporu aynı oturuma ve analiz adresine bağlı indirme ve pano kopyalama eylemleriyle sunar.
function ReportMarkdownActions({
  artifact,
  uid,
  preparationAttempt,
  aiAttemptId,
  expectedArtifactSha256,
  selectedFindingIds = [],
}: {
  artifact: AiArtifact;
  uid: string;
  preparationAttempt?: string;
  aiAttemptId?: string;
  expectedArtifactSha256?: string;
  selectedFindingIds?: string[];
}) {
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const hasIdentityMismatch = Boolean(
    (artifact.meta?.attemptId && aiAttemptId && artifact.meta.attemptId !== aiAttemptId)
    || (artifact.meta?.preparationAttempt && preparationAttempt && artifact.meta.preparationAttempt !== preparationAttempt)
    || (artifact.meta?.artifactSha256 && expectedArtifactSha256 && artifact.meta.artifactSha256 !== expectedArtifactSha256),
  );
  // 031-033: Eski v1 (meta yok ve SHA beklenmiyor) dışa aktarılabilir; güncel şemada eksik kimlik kilitlenir.
  const expectsCurrentMeta = Boolean(expectedArtifactSha256 || artifact.meta);
  const hasMissingCurrentIdentity = expectsCurrentMeta && Boolean(
    (aiAttemptId && !artifact.meta?.attemptId)
    || (preparationAttempt && !artifact.meta?.preparationAttempt)
    || (expectedArtifactSha256 && !artifact.meta?.artifactSha256),
  );
  const isStaleArtifact = hasIdentityMismatch || hasMissingCurrentIdentity;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  // Yalnız eldeki doğrulanmış ve güncel raporu kullanır. Storage veya model çağrısı açmaz.
  function downloadReport() {
    if (getServices().auth.currentUser?.uid !== uid) {
      setStatusMessage("");
      setError("Kullanıcı oturumu bulunamadı.");
      return;
    }
    if (isStaleArtifact) {
      setStatusMessage("");
      setError("Rapor verisi güncel denemeyle eşleşmediği için dışa aktarılamadı; raporu yeniden yükleyin.");
      return;
    }
    setError("");
    try {
      const markdown = createReportMarkdown(artifact, {
        preparationAttempt,
        aiAttemptId,
        ...(selectedFindingIds.length > 0 ? { findingIds: selectedFindingIds } : {}),
      });
      downloadBlob(
        new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
        selectedFindingIds.length > 0 ? "incagen-selected-findings.md" : "incagen-analysis-report.md",
      );
      setStatusMessage("Rapor dosyası indirildi.");
    } catch {
      setStatusMessage("");
      setError("Rapor dosyası hazırlanamadı.");
    }
  }

  // Doğrulanmış Markdown rapor özetini aktif oturum doğrulamasıyla panoya kopyalar.
  async function copyReport() {
    if (getServices().auth.currentUser?.uid !== uid) {
      setStatusMessage("");
      setCopied(false);
      setError("Kullanıcı oturumu bulunamadı.");
      return;
    }
    if (isStaleArtifact) {
      setStatusMessage("");
      setCopied(false);
      setError("Rapor verisi güncel denemeyle eşleşmediği için dışa aktarılamadı; raporu yeniden yükleyin.");
      return;
    }
    setError("");
    let markdown: string;
    try {
      markdown = createReportMarkdown(artifact, {
        preparationAttempt,
        aiAttemptId,
        ...(selectedFindingIds.length > 0 ? { findingIds: selectedFindingIds } : {}),
      });
    } catch {
      setStatusMessage("");
      setCopied(false);
      setError("Rapor dosyası hazırlanamadı.");
      return;
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard-unavailable");
      await navigator.clipboard.writeText(markdown);
      if (!mounted.current || getServices().auth.currentUser?.uid !== uid) return;
      setCopied(true);
      setStatusMessage("Doğrulanmış rapor özeti panoya kopyalandı.");
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => {
        if (mounted.current) setCopied(false);
      }, 2500);
    } catch {
      if (!mounted.current) return;
      setCopied(false);
      setStatusMessage("");
      setError("Rapor özeti panoya kopyalanamadı. Tarayıcı izinlerini kontrol edip yeniden deneyin.");
    }
  }

  // Doğrulanmış raporu tarayıcının yazdırma/PDF penceresine gönderir; ek sunucu veya model çağrısı yapmaz.
  function printReport() {
    if (getServices().auth.currentUser?.uid !== uid) {
      setStatusMessage("");
      setError("Kullanıcı oturumu bulunamadı.");
      return;
    }
    if (isStaleArtifact) {
      setStatusMessage("");
      setError("Rapor verisi güncel denemeyle eşleşmediği için dışa aktarılamadı; raporu yeniden yükleyin.");
      return;
    }
    setError("");
    window.print();
  }

  return <div className="print:hidden flex flex-wrap items-center gap-2">
    <Button type="button" variant="outline" className="min-h-11 gap-2 whitespace-normal text-start" onClick={downloadReport}>
      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
      {t("Raporu indir (.md)")}
    </Button>
    <Button type="button" variant="outline" className="min-h-11 gap-2 whitespace-normal text-start" onClick={() => { void copyReport(); }}>
      {copied ? <Check className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" /> : <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {copied ? t("Kopyalandı") : t("Özeti kopyala")}
    </Button>
    <Button type="button" variant="outline" className="min-h-11 gap-2 whitespace-normal text-start" onClick={printReport}>
      <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
      {t("Yazdır / PDF")}
    </Button>
    {statusMessage && !error && <span role="status" className="sr-only">{t(statusMessage)}</span>}
    {error && <p role="alert" className="basis-full text-xs text-red-700 dark:text-red-300">{t(error)}</p>}
  </div>;
}

// Gerçek raporun hesap kapsamını kısa tutar; yöntem ve performans ayrıntıları açılır bölümde kalır.
export default function LiveAnalysisReport({
  artifact,
  job,
  analysisId,
  preparationAttempt,
  snapshotPending = false,
  sourceStoragePath,
}: {
  artifact: AiArtifact;
  job: AiJob;
  analysisId: string;
  preparationAttempt?: string;
  snapshotPending?: boolean;
  sourceStoragePath?: string;
}) {
  useLocale();
  const { user } = useAuth();
  const scope = artifact.scope;
  const language = languages.find(item => item.code === artifact.locale)?.name;
  // 111-119, 181-200: Bulgu seçimi, grup kıyası ve rapor içi arama oturum/sürüm değişince sıfırlanır; URL/tanıya yazılmaz.
  const [selectedFindingIds, setSelectedFindingIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<ReportFindingKindFilter>("all");
  const [compareA, setCompareA] = useState("");
  const [compareB, setCompareB] = useState("");

  const groupMetrics = useMemo(
    () => artifact.result.metrics
      .filter(m => m.id.startsWith("group-") && m.status === "available" && typeof m.value === "number")
      .map(m => ({ id: m.id, label: m.label, value: m.value as number, unit: m.unit, method: m.method, evidence: m.evidence })),
    [artifact.result.metrics],
  );
  const groupCompareResult = useMemo(() => {
    const a = groupMetrics.find(m => m.id === compareA) ?? null;
    const b = groupMetrics.find(m => m.id === compareB) ?? null;
    return compareA && compareB ? compareReportGroups(a, b) : null;
  }, [groupMetrics, compareA, compareB]);

  const visibleFindings = useMemo(
    () => searchReportFindings(artifact.result, artifact.sources, { query: searchQuery, kind: kindFilter }),
    [artifact.result, artifact.sources, searchQuery, kindFilter],
  );
  const toggleFinding = (id: string) => {
    setSelectedFindingIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };

  // Kaynak özgün baytları oturumlu Storage SDK ile indirilir; Web Crypto ile SHA-256 bütünlüğü doğrulanır.
  // Gerçek güncel oturum (auth.currentUser) ve AbortSignal asenkron sınırlar boyunca kontrol edilir.
  async function downloadSource(source: ReportSource, signal?: AbortSignal) {
    const services = getServices();
    const currentUid = user?.uid;

    if (!currentUid || currentUid !== services.auth.currentUser?.uid) {
      throw new DownloadError("invalid_session", "Kullanıcı oturumu bulunamadı.");
    }
    const original = artifact.sources.find(item => item.sourceId === job.sourceId);
    if (artifact.result.analysisId !== analysisId || !original || source.sourceId !== original.sourceId || source.sha256 !== original.sha256) {
      throw new DownloadError("invalid_source", "Seçilen kaynak bu analize ait değil.");
    }
    if (signal?.aborted) {
      throw new DownloadError("cancelled", "İndirme işlemi iptal edildi.");
    }

    let bytes: ArrayBuffer;
    try {
      const storagePath = resolveAnalysisSourcePath(
        currentUid,
        analysisId,
        original.sourceId,
        sourceStoragePath ? { [original.sourceId]: { storagePath: sourceStoragePath } } : undefined,
      );
      bytes = await getBytes(ref(services.storage, storagePath), 25 * 1024 * 1024);
    } catch {
      if (signal?.aborted) {
        throw new DownloadError("cancelled", "İndirme işlemi iptal edildi.");
      }
      throw new DownloadError("network_error", "Depolama alanından dosya indirilemedi.");
    }

    // Storage isteği beklerken çıkış, hesap değişimi veya panel kapanması kontrolü
    const postFetchUid = services.auth.currentUser?.uid;
    if (!postFetchUid || postFetchUid !== currentUid || signal?.aborted) {
      throw new DownloadError("cancelled", "Oturum veya kaynak değiştiği için indirme durduruldu.");
    }

    // İndirilen dosyanın SHA-256 özetini kaynak sözleşmesiyle doğrula
    const isIntegrityValid = await verifySourceIntegrity(bytes, original.sha256);

    // Hash işlemi beklerken hesap veya kaynak değişimi ya da iptal kontrolü
    const postVerifyUid = services.auth.currentUser?.uid;
    if (!postVerifyUid || postVerifyUid !== currentUid || signal?.aborted) {
      throw new DownloadError("cancelled", "Oturum veya kaynak değiştiği için indirme durduruldu.");
    }

    if (!isIntegrityValid) {
      throw new DownloadError("integrity_failed", "İndirilen dosya bütünlük kontrolünü geçemedi.");
    }

    downloadBlob(new Blob([bytes]), original.fileName);
  }

  const numberFormatter = new Intl.NumberFormat(localeTag());
  const sourceLabel = `${artifact.sources[0].fileName}${scope.sheet ? ` · ${scope.sheet}` : ""}`;
  const measureLabel = scope.selection.aggregation === "count"
    ? t("Dolu satırlar")
    : (scope.measure ?? t("Belirtilmedi"));
  const unitLabel = scope.selection.unit === "count"
    ? t("kayıt", 2)
    : scope.selection.unit === "number"
      ? t("Sayı")
      : scope.selection.unit === "percent"
        ? "%"
        : scope.selection.unit;
  const groupLabel = scope.group
    ? t("{0} ({1} grup)", scope.group, numberFormatter.format(scope.groups))
    : t("Gruplama yok");
  const emptyRowsLabel = scope.emptyRows > 0
    ? t("{0} boş satır hesaplama dışında bırakıldı", numberFormatter.format(scope.emptyRows))
    : t("0 boş satır; tüm satırlar kapsama dahil edildi");
  const auditMetric = artifact.result.metrics.find(metric => metric.id === "aggregate") ?? artifact.result.metrics[0];
  const readableSummary = useMemo(() => buildReadableReportSummary({
    title: sourceLabel,
    metrics: artifact.result.metrics.map(m => ({
      id: m.id,
      label: m.label,
      value: typeof m.value === "number" ? m.value : null,
      unit: m.unit,
      sourceId: m.evidence[0]?.sourceId ?? "",
    })),
    findingCount: artifact.result.findings.length,
    sourceCount: artifact.sources.length,
  }), [artifact.result.findings.length, artifact.result.metrics, artifact.sources.length, sourceLabel]);

  return <section aria-label={t("Analiz raporu")}><div className="mb-5 flex flex-wrap items-center justify-between gap-3 text-xs"><div className="flex flex-wrap items-center gap-2"><p className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-emerald-800 dark:text-emerald-300"><Check className="h-3.5 w-3.5" aria-hidden="true" />{t("Hesaplar ve kaynak bağlantıları doğrulandı")}</p><p className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-3 py-2 tabular-nums text-muted-foreground" data-testid="report-opening-counts">{t("Kaynak")}: {readableSummary.sourceCount} · {t("Ölçüm")}: {artifact.result.metrics.length} · {t("Bulgu")}: {readableSummary.findingCount}</p></div><span className="text-muted-foreground">{t("Rapor dili: {0}", t(language))}</span></div>
    <p className="mb-5 flex items-start gap-2 text-xs leading-6 text-muted-foreground"><FileCheck2 className="mt-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span><bdi dir="auto">{sourceLabel}</bdi><span className="mx-2" aria-hidden="true">·</span>{t("{0} kayıt", scope.rows)}{scope.measure ? <> · <bdi dir="auto">{scope.measure}</bdi></> : ""}{scope.group ? <> · <bdi dir="auto">{scope.group}</bdi></> : ""}</span></p>
    <AdaptiveReport
      result={artifact.result}
      sources={artifact.sources}
      featuredMetricIds={["aggregate", "rows"]}
      headerActions={user && artifact.result.analysisId === analysisId
        ? <ReportMarkdownActions
            key={JSON.stringify([user.uid, analysisId, job.attemptId, preparationAttempt])}
            artifact={artifact}
            uid={user.uid}
            preparationAttempt={preparationAttempt ?? artifact.meta?.preparationAttempt}
            aiAttemptId={job.attemptId}
            expectedArtifactSha256={job.artifactSha256}
            selectedFindingIds={selectedFindingIds}
          />
        : undefined}
      visibleFindings={visibleFindings}
      selectedFindingIds={selectedFindingIds}
      onToggleFinding={toggleFinding}
      afterMetrics={openSource => groupMetrics.length >= 2 ? (
        <section className="print:hidden mt-5 rounded-2xl border border-border bg-card p-4 text-xs" aria-label={t("Grupları karşılaştır")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-foreground">{t("Grupları karşılaştır")}</h3>
              <p className="text-[11px] text-muted-foreground">{t("Yerel hesaplama; kayıtlı raporu ve yapay zekâ özetini değiştirmez.")}</p>
            </div>
            {(compareA || compareB) && (
              <Button type="button" variant="ghost" size="sm" onClick={() => { setCompareA(""); setCompareB(""); }}>
                {t("Kıyası temizle")}
              </Button>
            )}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <select aria-label={t("Birinci grup")} value={compareA} onChange={e => setCompareA(e.target.value)} className="h-10 rounded-xl border border-border bg-background px-3 text-xs">
              <option value="">{t("Grup seçin")}</option>
              {groupMetrics.map(m => <option key={m.id} value={m.id} disabled={m.id === compareB}>{m.label}</option>)}
            </select>
            <select aria-label={t("İkinci grup")} value={compareB} onChange={e => setCompareB(e.target.value)} className="h-10 rounded-xl border border-border bg-background px-3 text-xs">
              <option value="">{t("Grup seçin")}</option>
              {groupMetrics.map(m => <option key={m.id} value={m.id} disabled={m.id === compareA}>{m.label}</option>)}
            </select>
          </div>
          {groupCompareResult && (
            <div role="status" data-testid="group-compare-result" className="mt-3 rounded-xl border border-border/70 bg-muted/35 p-3">
              {groupCompareResult.status === "equal" ? (
                <p className="font-medium text-foreground">
                  {t("İki grup eşit değerdedir:")} {groupCompareResult.higher!.label} = {groupCompareResult.lower!.label} ({numberFormatter.format(groupCompareResult.higher!.value)} {groupCompareResult.unit})
                </p>
              ) : groupCompareResult.status === "comparable" || groupCompareResult.status === "zero-base" || groupCompareResult.status === "negative-base" ? (
                <div className="space-y-1.5">
                  <p className="font-medium text-foreground">
                    {groupCompareResult.higher!.label} ({numberFormatter.format(groupCompareResult.higher!.value)}) − {groupCompareResult.lower!.label} ({numberFormatter.format(groupCompareResult.lower!.value)}) = <strong>{numberFormatter.format(groupCompareResult.delta!)} {groupCompareResult.unit}</strong>
                    {groupCompareResult.percentDiff !== null ? ` (${numberFormatter.format(groupCompareResult.percentDiff)}%)` : ""}
                  </p>
                  {groupCompareResult.status === "zero-base" && (
                    <p className="text-muted-foreground">{t("Alt değer sıfır olduğu için yüzde oranı gösterilmez.")}</p>
                  )}
                  {groupCompareResult.status === "negative-base" && (
                    <p className="text-muted-foreground">{t("Alt değer negatif olduğu için yüzde oranı gösterilmez.")}</p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {[groupCompareResult.higher!, groupCompareResult.lower!].map(item => (
                      <button key={item.id} type="button" className="underline hover:text-primary" onClick={() => openSource({ title: item.label, evidence: item.evidence, method: item.method })}>
                        {t("{0} kaynağını incele", item.label)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-amber-800 dark:text-amber-200">{t("Bu iki grup aynı birimde olmadığı için karşılaştırılamaz.")}</p>
              )}
            </div>
          )}
        </section>
      ) : null}
      beforeFindings={artifact.result.findings.length > 0 ? (
        <div className="print:hidden mb-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                aria-label={t("Bulgular ve kaynaklarda ara")}
                placeholder={t("Başlık, bulgu, metrik veya kaynak ara…")}
                className="h-9 w-full rounded-xl border border-border bg-background ps-9 pe-8 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              {searchQuery && (
                <button type="button" aria-label={t("Aramayı temizle")} onClick={() => setSearchQuery("")} className="absolute end-2 top-2 rounded p-0.5 hover:bg-muted">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <select
              aria-label={t("Bulgu türü filtresi")}
              value={kindFilter}
              onChange={e => setKindFilter(e.target.value as ReportFindingKindFilter)}
              className="h-9 rounded-xl border border-border bg-background px-2.5 text-xs"
            >
              <option value="all">{t("Tümü")}</option>
              <option value="observation">{t("Gözlem")}</option>
              <option value="interpretation">{t("Yorum")}</option>
            </select>
            {selectedFindingIds.length > 0 && (
              <div className="flex items-center gap-2 rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-xs">
                <span>{t("{0} bulgu seçili", selectedFindingIds.length)}</span>
                <button type="button" className="underline hover:text-primary" onClick={() => setSelectedFindingIds([])}>{t("Temizle")}</button>
              </div>
            )}
          </div>
          {artifact.result.findings.length > 0 && visibleFindings.length === 0 && (
            <div role="status" className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              <p>{t("Aramanızla eşleşen bulgu bulunamadı.")}</p>
              <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => { setSearchQuery(""); setKindFilter("all"); }}>
                {t("Filtreleri sıfırla")}
              </Button>
            </div>
          )}
        </div>
      ) : null}
      metricsCsv={user && artifact.result.analysisId === analysisId ? {
        fileName: "incagen-analysis-metrics.csv",
        canDownload: () => getServices().auth.currentUser?.uid === user.uid,
      } : undefined}
      translateContent={false}
      compactMetrics={false}
      verifiedBoundary
      contentLocale={artifact.locale ?? undefined}
      onDownloadSource={downloadSource}
      renderDetails={openSource => (
        <ReportDetails title="İşlem ayrıntıları" description="Seçilen kapsamı ve gerçek işlem ölçümlerini inceleyin.">
          <dl className="grid gap-5 text-xs sm:grid-cols-2 lg:grid-cols-3">{[
            [t("Kaynak"), sourceLabel],
            [t("Hesaplama"), t(scope.selection.aggregation === "sum" ? "Toplam" : scope.selection.aggregation === "mean" ? "Ortalama" : "Kayıt sayısı")],
            [t("Ölçüm alanı"), measureLabel],
            [t("Birim"), unitLabel],
            [t("Gruplama"), groupLabel],
            ...(scope.selection.aggregation !== "count" ? [[t("Sayı biçimi"), scope.selection.numberFormat === "tr" ? "1.234,56" : scope.selection.numberFormat === "en" ? "1,234.56" : "1234.56"]] : []),
            [t("Boş satır etkisi"), emptyRowsLabel],
            ...(language ? [[t("Kayıtlı rapor dili"), t(language)]] : []),
            ...(!snapshotPending || job.durationMs !== undefined ? [[t("İşlem süresi"), reportDuration(job.durationMs)]] : []),
            ...(job.pythonMs !== undefined ? [[t("Hesaplama süresi"), reportDuration(job.pythonMs)]] : []),
            ...(job.modelMs !== undefined ? [[t("Özet süresi"), reportDuration(job.modelMs)]] : []),
            ...(job.usage ? [[t("Model kullanımı"), t("{0} token", job.usage.totalTokens)]] : []),
          ].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd dir="auto" className="mt-2 break-words font-medium">{value}</dd></div>)}</dl>
          {auditMetric && auditMetric.evidence.length > 0 && <div className="mt-5 border-t border-border pt-4">
            <Button type="button" variant="outline" size="sm" className="min-h-10 gap-2 text-xs" onClick={() => openSource({ title: auditMetric.label, evidence: auditMetric.evidence, method: auditMetric.method })}>
              {t("Kapsam kaynağını incele")}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>}
          <p className="mt-5 border-t border-border pt-4 text-xs leading-6 text-muted-foreground">{t("Hesaplar kaynak veriden üretilir. Yapay zekâ yorumları ve önerileri karar desteğidir; değerlendirme sorumluluğu sizdedir.")}</p>
        </ReportDetails>
      )}
    />
  </section>;
}
