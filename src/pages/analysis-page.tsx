import { hasSupportedExtension, LIMITS, type Analysis } from "../../functions/src/contracts";
import { computeFileSha256 } from "../features/files/file-hash";
import { formatFileSize } from "../features/files/file-rules";
import { ref as storageRef, uploadBytesResumable, type UploadTask } from "firebase/storage";
import { AnalysisDeleteDialog } from "../components/analysis-delete-dialog";
import { useWorkspaceDeletion, type DeleteItem } from "../lib/workspace-deletion-context";
import { OperationStatus } from "../components/operation-status";
import { analysisDisplayStatus } from "../features/reports/analysis-status";
import { getFailureGuidance } from "../features/reports/preparation-status";
import { hasActivePreparationLease, preparationLeaseDeadline } from "../../functions/src/preparation-lease";
import { PageLoading } from "../components/page-loading";
import { t, useLocale } from "../i18n/runtime";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, CopyPlus, FilePlus2, TriangleAlert } from "lucide-react";
import { useWorkspace } from "../lib/workspace-context";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { Button } from "../components/ui/button";
import { PreparedDocuments } from "../components/prepared-documents";
import { ResumeUploadSection } from "../components/upload/resume-upload-section";
import { buildHistoryReturnTarget, parseHistoryView } from "../features/history/history-view";
import { useAnalysis } from "../hooks/use-analyses";
import { useDeadlineReached } from "../hooks/use-deadline-reached";
import { getServices } from "../lib/firebase";
import { useAuth } from "../lib/auth-context";
import { userError } from "../lib/errors";
import { localOcrSummaryEnabled } from "../features/reports/local-summary-flag";
import { tr } from "../i18n/tr";

const TabularAnalysisPanel = lazy(() => import("../features/reports/tabular-analysis-panel").then(module => ({ default: module.TabularAnalysisPanel })));
const LocalGroundedSummaryPanel = localOcrSummaryEnabled
  ? lazy(() => import("../features/reports/local-summary-panel").then(module => ({ default: module.LocalGroundedSummaryPanel })))
  : null;
const LocalPeriodComparisonPanel = localOcrSummaryEnabled
  ? lazy(() => import("../features/reports/local-period-comparison-panel").then(module => ({ default: module.LocalPeriodComparisonPanel })))
  : null;
const LocalInvoiceReconciliationPanel = localOcrSummaryEnabled
  ? lazy(() => import("../features/reports/local-invoice-reconciliation-panel").then(module => ({ default: module.LocalInvoiceReconciliationPanel })))
  : null;

// Yerel işlem ve dialog durumunu hem oturum hem kayıt değişiminde yeni bir ekrana ayırır.
export function AnalysisPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  return <AnalysisScreen key={JSON.stringify([user?.uid, id])} id={id} />;
}

// İş durumunu ve doğrulanmış belge hazırlığını canlı izler; silme öncesi açık kullanıcı onayı ister.
function AnalysisScreen({ id }: { id: string }) {
  useLocale();
  const { user } = useAuth();
  const { analysis, loading, error } = useAnalysis(id);
  const workspace = useWorkspace();
  const context = useRef<typeof workspace | null>(workspace);
  const actionPending = useRef(false);
  useLayoutEffect(() => {
    context.current = workspace;
    return () => { context.current = null; };
  }, [workspace]);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [replacingSourceId, setReplacingSourceId] = useState<string | null>(null);
  const replaceTaskRef = useRef<UploadTask | null>(null);
  const replaceHashAbortRef = useRef<AbortController | null>(null);
  const replaceCancelledRef = useRef(false);

  useEffect(() => () => {
    replaceCancelledRef.current = true;
    replaceHashAbortRef.current?.abort();
    replaceTaskRef.current?.cancel();
  }, []);
  const { progress, pendingIds, accountPending } = useWorkspaceDeletion();
  const deleting = pendingIds.has(id);
  // Ortak lease sinyali snapshot/sekme dönüşünde günceller; saat kopyası veya polling tutmaz.
  useDeadlineReached(analysis?.ai?.status === "running" ? analysis.ai.leaseUntil : undefined);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const backToHistoryPath = buildHistoryReturnTarget(parseHistoryView(searchParams));
  const [deleteSnapshot, setDeleteSnapshot] = useState<{ items: DeleteItem[]; analysis: Analysis; opener: HTMLElement | null } | null>(null);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const reportTitleRef = useRef<HTMLHeadingElement>(null);
  const backToHistoryRef = useRef<HTMLAnchorElement>(null);
  const visibleAnalysis = analysis ?? deleteSnapshot?.analysis;
  const preparationExpired = useDeadlineReached(preparationLeaseDeadline(visibleAnalysis));
  const deleteTarget = deleteSnapshot?.items ?? null;

  useEffect(() => {
    const outcome = workspace.outcome;
    if (outcome && outcome.id === id && (outcome.kind === "ready" || outcome.kind === "review" || outcome.kind === "processing")) {
      workspace.dismissOutcome?.();
    }
  }, [workspace, id]);

  // Hazırlığı mevcut kayıt ve çalışma bağlamında yeniden çalıştırır.
  async function prepare(reviewToken?: string) {
    if (actionPending.current || deleting || (visibleAnalysis && hasActivePreparationLease(visibleAnalysis))) return;
    actionPending.current = true;
    setBusy(true);
    setActionError("");
    try {
      const response = await httpsCallable<unknown, { needsReview?: boolean; ready?: boolean }>(getServices().functions, "prepareAnalysis", { timeout: 310_000 })({ id, ...(reviewToken ? { reviewToken } : {}) });
      if (!context.current) return;
      if (response.data.ready === true) context.current.completeDraft(id);
    } catch (actionFailure) {
      if (!context.current) return;
      setActionError(userError(actionFailure));
    } finally {
      actionPending.current = false;
      if (context.current) setBusy(false);
    }
  }

  // İnceleme durumundaki tek bir hatalı belgeyi sağlam belgeleri yeniden yüklemeden geçici alana yükler ve hazırlığı günceller.
  async function replaceRejectedFile(sourceId: string, reviewToken: string, file: File) {
    if (actionPending.current || deleting || !visibleAnalysis || !user?.uid) return;
    if (!hasSupportedExtension(file.name)) {
      setActionError("Bu dosya türü desteklenmiyor.");
      return;
    }
    const manifest = visibleAnalysis.manifest ?? {};
    const projectedTotal = Object.entries(manifest).reduce(
      (sum, [key, entry]) => sum + (key === sourceId ? file.size : entry.size),
      0,
    );
    if (projectedTotal > LIMITS.totalBytes) {
      setActionError(t("Toplam dosya boyutu sınırı aşılıyor ({0} > {1}).", formatFileSize(projectedTotal), formatFileSize(LIMITS.totalBytes)));
      return;
    }
    actionPending.current = true;
    replaceCancelledRef.current = false;
    setReplacingSourceId(sourceId);
    setBusy(true);
    setActionError("");
    const expectedUid = user.uid;
    const isSameOwner = () => context.current !== null && getServices().auth.currentUser?.uid === expectedUid;
    try {
      replaceHashAbortRef.current?.abort();
      const hashController = new AbortController();
      replaceHashAbortRef.current = hashController;
      const sha256 = await computeFileSha256(file, { signal: hashController.signal });
      if (!isSameOwner() || replaceCancelledRef.current) return;
      const contentType = file.type || "application/octet-stream";
      const storagePath = `users/${expectedUid}/analyses/${id}/${sourceId}.replacement-${reviewToken}`;
      const services = getServices();
      await new Promise<void>((resolve, reject) => {
        const upload = uploadBytesResumable(storageRef(services.storage, storagePath), file, {
          contentType,
          customMetadata: { sha256 },
        });
        replaceTaskRef.current = upload;
        upload.on("state_changed", undefined, reject, () => {
          if (replaceCancelledRef.current || !isSameOwner()) {
            reject(Object.assign(new Error("Yükleme iptal edildi."), { code: "storage/canceled" }));
          } else {
            resolve();
          }
        });
      });
      replaceTaskRef.current = null;
      if (!isSameOwner() || replaceCancelledRef.current) return;
      const response = await httpsCallable<unknown, { needsReview?: boolean; ready?: boolean }>(
        services.functions,
        "prepareAnalysis",
        { timeout: 310_000 },
      )({
        id,
        reviewToken,
        replaceSource: { sourceId, name: file.name, size: file.size, contentType, sha256, storagePath },
      });
      if (!isSameOwner()) return;
      if (response.data.ready === true) context.current?.completeDraft(id);
    } catch (actionFailure) {
      if (!isSameOwner()) return;
      if (replaceCancelledRef.current) {
        setActionError("Değiştirme iptal edildi; mevcut inceleme korundu.");
      } else {
        setActionError(userError(actionFailure));
      }
    } finally {
      replaceTaskRef.current = null;
      actionPending.current = false;
      if (context.current) {
        setBusy(false);
        setReplacingSourceId(null);
      }
    }
  }

  // Silme penceresini sabit konumda tutar; dinleyici yükleme veya hata durumlarında yeniden bağlamaz.
  const deletionDialog = (
    <AnalysisDeleteDialog
      idPrefix="analysis-delete"
      items={deleteTarget}
      description={tr.analysis.confirm}
      disabled={busy}
      openerElement={deleteSnapshot?.opener ?? null}
      fallbackFocus={() => backToHistoryRef.current ?? reportTitleRef.current}
      onClose={() => setDeleteSnapshot(null)}
      onSuccess={() => {
        setDeleteSnapshot(null);
        if (context.current) navigate(backToHistoryPath, { replace: true });
      }}
    />
  );

  let body: ReactNode;
  if (loading && !deleteSnapshot) {
    body = <PageLoading label="Analiz hazırlanıyor…" />;
  } else if (!visibleAnalysis || (error && !deleteSnapshot)) {
    body = <div><p role="alert">{t(error || "Analiz bulunamadı veya silindi.")}</p><Link ref={backToHistoryRef} className="underline" to={backToHistoryPath}>{t("Geçmişe dön")}</Link></div>;
  } else {
    const report = visibleAnalysis.report;
    const tabularEnabled = import.meta.env.VITE_TABULAR_ANALYSIS_ENABLED === "true";
    const tabular = (tabularEnabled || Boolean(visibleAnalysis.ai))
      && report?.sources.some(source => /\.(csv|xlsx)$/i.test(source.name));
    const tabularClosed = !tabularEnabled && !visibleAnalysis.ai;
    const status = analysisDisplayStatus(visibleAnalysis).label;
    const preparing = visibleAnalysis.status === "processing" && !preparationExpired;
    const canRetry = visibleAnalysis.status === "failed" || (visibleAnalysis.status === "processing" && preparationExpired);
    const readyCount = visibleAnalysis.preparationReview?.ready.length ?? 0;
    const hasOwnedDraft = workspace.draftAnalysisId === id && (workspace.selection?.files.length ?? 0) > 0;
    const review = visibleAnalysis.status === "review" ? visibleAnalysis.preparationReview : null;
    const nameCounts = new Map<string, number>();
    if (review) {
      for (const name of [...review.ready.map(s => s.name), ...review.rejected.map(s => s.name)]) {
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      }
    }
    const hasTransientFailure = Boolean(review?.rejected.some(item => getFailureGuidance(item).code === "transient-error"));

    body = <section aria-labelledby="report-title">
      <Link to={backToHistoryPath} className="text-sm text-primary underline dark:text-secondary">{t("← Geçmiş analizler")}</Link>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm text-muted-foreground"><bdi dir="auto">{visibleAnalysis.business}</bdi></p><h1 ref={reportTitleRef} id="report-title" tabIndex={-1} className="mt-1 break-words text-3xl font-semibold focus:outline-none"><bdi dir="auto">{visibleAnalysis.title}</bdi></h1></div><span role="status" className="rounded-full border border-border bg-card px-4 py-2 text-sm">{t(status)}</span></div>
      {visibleAnalysis.objective && <section className="mt-5 rounded-2xl border border-border bg-card p-4 sm:p-5" aria-labelledby="saved-objective-title"><h2 id="saved-objective-title" className="text-xs font-semibold uppercase tracking-wider text-primary dark:text-secondary">{t("Analiz hedefi")}</h2><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6"><bdi dir="auto">{visibleAnalysis.objective}</bdi></p></section>}
      {visibleAnalysis.status === "completed" && report && !tabular && <p className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm dark:border-secondary/20">{t(tr.analysis.disclaimer)}</p>}
      {visibleAnalysis.status === "completed" && !report && <p className="mt-4 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{t("Bu kayıt için hazırlık özeti bulunmuyor.")}</p>}
      {(visibleAnalysis.error || actionError) && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{t(actionError || visibleAnalysis.error)}</p>}
      {visibleAnalysis.status === "draft" && <p className="mt-5 text-sm text-muted-foreground">{t("Hazırlık henüz başlatılmadı. Yeni analiz sayfasından belgelerinizi seçebilirsiniz.")}</p>}
      {visibleAnalysis.status === "uploading" && <>
        <p className="mt-5 text-sm">{t("Yükleme tamamlanmadıysa Yeni analiz sayfasından aynı belgelerle devam edin.")}</p>
        {visibleAnalysis.manifest
          && !(workspace.activeId === id && workspace.outcome?.kind !== "failed" && workspace.outcome?.kind !== "cancelled")
          && <ResumeUploadSection analysis={visibleAnalysis} />}
      </>}
      {(busy || preparing) && <div className="mt-5"><OperationStatus>{t("Belgelerin içeriği ayrıştırılıyor. İşlem sürerken sayfadan ayrılabilirsiniz.")}</OperationStatus></div>}
      {canRetry && visibleAnalysis.status === "processing" && !busy && <p className="mt-5 rounded-xl border border-border bg-card p-4 text-sm">{t("Belge hazırlığı zamanında tamamlanamadı. Bu kayıttan yeniden deneyebilirsiniz.")}</p>}
      {visibleAnalysis.status === "deleting" && !deleting && !deleteTarget && <div className="mt-5"><OperationStatus>{t("Analiz siliniyor…")}</OperationStatus></div>}
      {review && (
          <section className="surface mt-6 rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-7" aria-labelledby="preparation-review-title">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-700 dark:text-amber-300"><TriangleAlert className="h-5 w-5" aria-hidden="true" /></span>
            <h2 id="preparation-review-title" className="mt-4 text-xl font-semibold tracking-tight">{t("Belgeleri gözden geçirin")}</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{t("Bazı belgeler hazırlanamadı. Hazır belgelerle devam edebilir veya dosyalarınızı düzenleyebilirsiniz. Henüz analiz hakkınız kullanılmadı.")}</p>
            <ul className="mt-5 divide-y divide-border rounded-2xl border border-border" aria-label={t("Belge kontrolü")}>
              {review.ready.map(source => {
                const state = review.sourceStates?.[source.id];
                const duplicate = (nameCounts.get(source.name) ?? 0) > 1;
                const badgeLabel = state?.status === "partial" ? "Kısmi" : "Hazır";
                return (
                  <li key={source.id} className="flex min-w-0 flex-col gap-1.5 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Check className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                      <span className="min-w-0 break-all"><bdi dir="auto">{source.name}</bdi>{duplicate ? <span className="ms-1.5 font-mono text-[11px] text-muted-foreground">({source.id}{state?.sha256 ? ` · ${state.sha256.slice(0, 8)}` : ""})</span> : null}</span>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground sm:ms-auto">{t(badgeLabel)}</span>
                  </li>
                );
              })}
              {review.rejected.map(source => {
                const guidance = getFailureGuidance(source);
                const duplicate = (nameCounts.get(source.name) ?? 0) > 1;
                return (
                  <li key={source.id} className="flex min-w-0 flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-start sm:gap-3">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="break-all font-medium"><bdi dir="auto">{source.name}</bdi>{duplicate ? <span className="ms-1.5 font-mono text-[11px] text-muted-foreground">({source.id})</span> : null}</p>
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">{t(guidance.label)}</span>
                      </div>
                      <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">{t(source.reason)}</p>
                      <p className="mt-1 break-words text-xs leading-5 text-foreground/80">{t(guidance.actionHint)}</p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <label className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted ${busy || deleting ? "pointer-events-none opacity-60" : ""}`}>
                          <span>{replacingSourceId === source.id ? t("Dosya değiştiriliyor…") : t("Dosyayı değiştir")}</span>
                          <input
                            type="file"
                            disabled={busy || deleting}
                            className="sr-only"
                            aria-label={t("{0} dosyasını değiştir", source.name)}
                            onChange={event => {
                              const picked = event.target.files?.[0];
                              event.target.value = "";
                              if (picked) void replaceRejectedFile(source.id, review.token, picked);
                            }}
                          />
                        </label>
                        {replacingSourceId === source.id && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              replaceCancelledRef.current = true;
                              replaceHashAbortRef.current?.abort();
                              replaceTaskRef.current?.cancel();
                            }}
                          >
                            {t("Aktarımı durdur")}
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-5 flex flex-wrap gap-3">
              {readyCount > 0 && <Button disabled={busy || deleting} className="h-auto min-h-11 whitespace-normal text-start" onClick={() => prepare(review.token)}>{busy ? t("Belgeler hazırlanıyor…") : t("Yalnız {0} belgeyle devam et", readyCount)}</Button>}
              {hasTransientFailure && <Button variant="outline" disabled={busy || deleting} className="h-auto min-h-11 whitespace-normal text-start" onClick={() => prepare()}>{t("Yeniden hazırla")}</Button>}
              {hasOwnedDraft
                ? <Button asChild variant="outline"><Link to="/app/new-analysis">{t("Dosyaları düzenle")}</Link></Button>
                : <Button asChild variant={readyCount > 0 ? "outline" : "default"}><Link to="/app/new-analysis">{t("Belgeleri yeniden seç")}</Link></Button>}
            </div>
            {!hasOwnedDraft && <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("Özgün yerel dosyalar bu tarayıcı oturumunda artık bulunmuyor. Düzenlemek veya dosyaları değiştirmek için yeni seçim yapabilirsiniz.")}</p>}
            <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("Devam ettiğinizde hazırlanabilen belgeler kullanılır; dışarıda kalanlar sonuçta belirtilir.")}</p>
          </section>
      )}
      {visibleAnalysis.status === "failed" && !!visibleAnalysis.preparationFailures?.length && <ul className="mt-5 space-y-3 rounded-2xl border border-border bg-card p-5 text-sm" aria-label={t("Hazırlanamayan belgeler")}>{visibleAnalysis.preparationFailures.map(source => <li key={source.id}><p className="break-all font-medium">{source.name}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{t(source.reason)}</p></li>)}</ul>}
      {visibleAnalysis.status === "completed" && report && <>
        {tabular ? <><Suspense fallback={<PageLoading label="Analiz yükleniyor…" />}><TabularAnalysisPanel key={id} analysis={visibleAnalysis} /></Suspense>{LocalPeriodComparisonPanel && <Suspense fallback={<PageLoading label="Analiz yükleniyor…" />}><LocalPeriodComparisonPanel key={`${id}-cmp`} analysis={visibleAnalysis} /></Suspense>}<details className="mt-6 rounded-2xl border border-border bg-card p-5"><summary className="w-fit cursor-pointer rounded text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t("Hazırlanan belgeler")}</summary><PreparedDocuments key={id} report={report} /></details></> : <>
          {LocalGroundedSummaryPanel && <Suspense fallback={<PageLoading label="Analiz yükleniyor…" />}><LocalGroundedSummaryPanel key={id} analysis={visibleAnalysis} /></Suspense>}
          {LocalPeriodComparisonPanel && report.sources.some(source => /\.(csv|xlsx)$/i.test(source.name)) && (
            <Suspense fallback={<PageLoading label="Analiz yükleniyor…" />}>
              <LocalPeriodComparisonPanel key={id} analysis={visibleAnalysis} />
            </Suspense>
          )}
          {LocalInvoiceReconciliationPanel && report.sources.some(source => /\.(csv|xlsx)$/i.test(source.name)) && report.sources.some(source => /\.(pdf|png|jpg|jpeg|txt)$/i.test(source.name)) && (
            <Suspense fallback={<PageLoading label="Analiz yükleniyor…" />}>
              <LocalInvoiceReconciliationPanel key={`${id}-rec`} analysis={visibleAnalysis} />
            </Suspense>
          )}
          <PreparedDocuments key={id} report={report} tabularClosed={tabularClosed} />
        </>}
        {!!report.excludedSources?.length && <details className="mt-5 rounded-2xl border border-border bg-card p-5"><summary className="cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t("Kapsam dışında kalan {0} belge", report.excludedSources.length)}</summary><ul className="mt-4 space-y-3 text-xs leading-6 text-muted-foreground">{report.excludedSources.map(source => <li key={source.id}><span className="break-all font-medium text-foreground">{source.name}</span> — {t(source.reason)}</li>)}</ul></details>}
      </>}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild><Link className="gap-2" to="/app/new-analysis"><FilePlus2 className="h-4 w-4" aria-hidden="true" />  {t("Yeni analiz oluştur")}</Link></Button>
        {workspace.reuseSetup && (
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            disabled={workspace.busy || deleting || accountPending}
            onClick={() => {
              const sel = visibleAnalysis.ai?.selection;
              const scopeHint = sel ? {
                sheet: sel.sheet,
                measureName: null,
                groupName: null,
                aggregation: sel.aggregation,
                numberFormat: sel.numberFormat,
                unit: sel.unit,
              } : undefined;
              if (workspace.reuseSetup?.({ business: visibleAnalysis.business, objective: visibleAnalysis.objective ?? "", scopeHint })) {
                navigate("/app/new-analysis");
              }
            }}
          >
            <CopyPlus className="h-4 w-4" aria-hidden="true" />
            {t("Bu kapsamla yeni analiz")}
          </Button>
        )}
        {canRetry && <Button disabled={busy || deleting} onClick={() => prepare()}>{busy ? t("Belgeler hazırlanıyor…") : t(tr.analysis.retry)}</Button>}
        <Button ref={deleteButtonRef} variant="outline" disabled={busy || accountPending || progress !== null || deleteTarget !== null || visibleAnalysis.status === "deleting"} onClick={() => setDeleteSnapshot({ items: [{ id, title: visibleAnalysis.title }], analysis: visibleAnalysis, opener: deleteButtonRef.current })}>{deleting ? t("Analiz siliniyor…") : t(tr.analysis.delete)}</Button>
      </div>
    </section>;
  }

  return <>{body}{deletionDialog}</>;
}
