import { LoaderCircle, RotateCcw, X } from "lucide-react";
import { t, useLocale, localeTag } from "../i18n/runtime";
import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowUpRight, Building2, Check, Download, Gauge, Pencil, Sparkles, Target } from "lucide-react";
import { ANALYSIS_OBJECTIVE_MAX_LENGTH } from "../../functions/src/contracts";
import { FileDropzone } from "../components/upload/file-dropzone";
import { SelectedFileList } from "../components/upload/selected-file-list";
import { PreparationProgress } from "../components/upload/preparation-progress";
import { DraftReadiness, SelectionScopeNotice, SelectionSummary } from "../components/upload/preparation-summary";
import { getPreparationState, type DraftField } from "../features/files/preparation-state";
import { Button } from "../components/ui/button";
import { FREE_PLAN_FILE_LIMIT, formatFileSize, isTabularAnalysisCandidate } from "../features/files/file-rules";
import { computeGuidedSteps, summarizeIntakeCart } from "../features/files/task48-guided-flow";
import { groupUnreadableFiles } from "../features/files/task49-intake-prep";
import { suggestAnalysisTitle } from "../features/files/title-suggestion";
import salesCsvUrl from "../features/reports/originals/atlas-satis-2025.csv?url";
import { useDailyQuota } from "../hooks/use-daily-quota";
import { useWorkspace } from "../lib/workspace-context";
import { tr } from "../i18n/tr";

// Farklı iş belgesi türlerini analiz hazırlığı ve güvenli yerel yükleme akışında birleştirir.
export function NewAnalysisPage() {
  useLocale();
  const { selection, draft, setDraft, canUndoObjectiveExample, applyObjectiveExample, undoObjectiveExample, reusedNotice, dismissReusedNotice, busy, phase, error, activeId, start, completeDraft, dismissOutcome, cancel } = useWorkspace();
  const quota = useDailyQuota();
  const { files, rejections, lastAccepted, canUndoRemoval, lastBatchSummary, duplicateWarnings, addFiles, removeFile, undoRemove, reorderFile, clearFiles, dismissRejections, dismissBatchSummary } = selection;
  const navigate = useNavigate();
  const location = useLocation();
  const [editingBusiness, setEditingBusiness] = useState(() => !draft.business);
  const [attempted, setAttempted] = useState(false);
  const screenMounted = useRef(true);
  const currentPath = useRef(location.pathname);
  const submitting = useRef(false);
  useLayoutEffect(() => {
    currentPath.current = location.pathname;
  }, [location.pathname]);
  useLayoutEffect(() => {
    screenMounted.current = true;
    return () => { screenMounted.current = false; };
  }, []);
  const preparation = getPreparationState(files, draft);
  const unavailable = busy
    ? { title: t("Belge hazırlığı sürüyor"), detail: t("Hazırlık sırasında dosya seçimi duraklatılır.") }
    : preparation.capacityMessage ? {
      title: t(preparation.capacityMessage),
      detail: t("Yeni belge eklemek için seçili dosyalardan birini kaldırın."),
    } : undefined;
  const localError = attempted ? preparation.firstInvalidField?.message : undefined;
  const intakeCart = summarizeIntakeCart([
    ...files.map(item => ({
      id: item.id,
      fileName: item.file.name,
      sizeBytes: item.file.size,
      accepted: true,
      tabularCandidate: isTabularAnalysisCandidate(item.file),
    })),
    ...rejections.map(rej => ({
      id: rej.id,
      fileName: rej.fileName,
      sizeBytes: 0,
      accepted: false,
      tabularCandidate: false,
      rejectionReason: rej.reason,
    })),
  ]);
  const rejectionGroups = groupUnreadableFiles([
    ...files.map(item => ({
      id: item.id,
      fileName: item.file.name,
      sizeBytes: item.file.size,
      ext: item.file.name.split(".").pop() ?? "",
      category: item.category,
      accepted: true,
      tabularCandidate: isTabularAnalysisCandidate(item.file),
    })),
    ...rejections.map(rej => ({
      id: rej.id,
      fileName: rej.fileName,
      sizeBytes: 0,
      ext: rej.fileName.split(".").pop() ?? "",
      category: "Belge" as const,
      accepted: false,
      tabularCandidate: false,
      rejectionReason: rej.reason,
    })),
  ]);
  const acceptedBytes = intakeCart.acceptedBytes;
  const tabularCandidateCount = intakeCart.tabularCount;
  const docOnlyCount = intakeCart.documentOnlyCount;
  const allFieldsValid = preparation.fields.every(field => field.valid);
  const guided = computeGuidedSteps({
    acceptedCount: intakeCart.accepted.length,
    fieldsValid: allFieldsValid,
    busy,
    hasScope: intakeCart.accepted.length > 0 && allFieldsValid && !busy,
    hasReport: false,
  });
  const suggestedTitle = files.length > 0 ? suggestAnalysisTitle(files[0].file.name) : "";
  const showSuggestion = Boolean(suggestedTitle && draft.title.trim() !== suggestedTitle && !busy);
  // Kapalı çalışma alanı özetini gerektiğinde açar ve ilk eksik alana odağı taşır.
  function focusField(field: DraftField) {
    if (field === "business") setEditingBusiness(true);
    requestAnimationFrame(() => document.getElementById({ business: "business-name", title: "analysis-title", objective: "analysis-objective" }[field])?.focus());
  }
  // Yalnız isteğin başladığı ekranda kalındıysa sonuç ekranına geçer; başka ekrandan dönüldüyse zorla yönlendirmez.
  async function submit() {
    if (submitting.current || busy) return;
    setAttempted(true);
    if (preparation.firstInvalidField) { focusField(preparation.firstInvalidField.field); return; }
    const startedPath = currentPath.current;
    const startedWindowPath = window.location.pathname;
    submitting.current = true;
    try {
      const result = await start();
      if (!result || !screenMounted.current || currentPath.current !== startedPath || window.location.pathname !== startedWindowPath) return;
      if (result.ready) completeDraft(result.id);
      dismissOutcome();
      setAttempted(false);
      navigate("/app/analyses/" + result.id);
    } finally {
      submitting.current = false;
    }
  }
  return <section aria-labelledby="new-analysis-title">
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm font-semibold text-primary dark:text-secondary">{t("Yeni analiz · Free")}</p>
      {quota.ready && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground" role="status">
          <Gauge className="h-3.5 w-3.5 text-primary dark:text-secondary" aria-hidden="true" />
          {t("Bugün {0}/{1} kullanıldı", quota.used.toLocaleString(localeTag()), quota.limit.toLocaleString(localeTag()))}
        </span>
      )}
    </div>
    <h1 id="new-analysis-title" className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{t(tr.analysis.title)}</h1>
    <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{t("Belgelerinizi, tablolarınızı, sunumlarınızı, veri dosyalarınızı ve görsellerinizi tek analiz alanında bir araya getirin.")}</p>
    <ol className="mt-5 flex flex-wrap items-center gap-2 text-xs" aria-label={t("Kapsam özeti")} data-testid="new-analysis-steps">
      {[
        { num: 1, label: t("Seçilen dosyalar"), done: guided.steps[0].done },
        { num: 2, label: t("Çalışma ayrıntıları"), done: guided.steps[1].done },
        { num: 3, label: t("Analize başla"), done: guided.steps[2].done },
      ].map(step => (
        <li key={step.num} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium ${step.done ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" : "border-border bg-card text-muted-foreground"}`}>
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-background/80 text-[10px] font-bold tabular-nums">{step.done ? <Check className="h-3 w-3" aria-hidden="true" /> : step.num}</span>
          <span>{step.label}</span>
        </li>
      ))}
    </ol>
    {reusedNotice && (
      <div role="status" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/[0.05] px-4 py-3 text-sm dark:border-secondary/25 dark:bg-secondary/[0.06]">
        <p className="text-foreground">{t("Önceki çalışmanın işletme ve hedef bilgisi aktarıldı. Yeni belgelerinizi seçebilirsiniz.")}</p>
        <button type="button" onClick={() => dismissReusedNotice?.()} aria-label={t("Bildirimi kapat")} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    )}
    <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-6">
        <SelectionSummary count={files.length} state={preparation} />
        <FileDropzone unavailable={unavailable} lastAccepted={lastAccepted} onFilesSelected={addFiles} />
        {files.length === 0 && !busy && (
          <div className="surface flex flex-col gap-3 rounded-2xl border border-border/80 bg-card/80 p-4 text-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold text-foreground">{t("İlk kez mi deniyorsunuz?")}</p>
              <p className="mt-1 leading-5 text-muted-foreground">{t("Kendi CSV/XLSX tablonuzu veya belgelerinizi sürükleyebilir ya da örnek satış CSV’sini indirip hemen ilk analizinizi başlatabilirsiniz.")}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <a href={salesCsvUrl} download="atlas-satis-2025.csv" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/[0.04] px-3 py-1.5 font-semibold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-secondary/25 dark:bg-secondary/[0.06] dark:text-secondary">
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {t("Örnek CSV indir")}
              </a>
              <Link to="/ornek-rapor" className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-border bg-background px-3 py-1.5 font-medium text-foreground transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                {t("Örnek raporu incele")}
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
        <SelectionScopeNotice files={files} />
        {lastBatchSummary && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-xs text-foreground">
            <span>{t("Kısmi seçim: {0} dosya eklendi, {1} dosya reddedildi.", lastBatchSummary.accepted, lastBatchSummary.rejected)}</span>
            <Button variant="ghost" size="sm" onClick={dismissBatchSummary}>{t("Bildirimi kapat")}</Button>
          </div>
        )}
        {rejections.length > 0 && <div role="alert" className="rounded-2xl border border-red-500/30 bg-red-500/5 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{t("Bazı dosyalar eklenemedi")}</h2>
            {rejectionGroups.groupedReasons.length > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {rejectionGroups.excludedIds.length} · {rejectionGroups.canContinueWithValid ? t("Hazır: {0}", rejectionGroups.validIds.length) : t("Dikkat istiyor")}
              </span>
            )}
          </div>
          <ul className="mt-2 space-y-1">{rejections.map(r => (
            <li key={r.id} className="break-words">
              <bdi>{r.fileName}</bdi>: {t(r.reason)}
              {r.formatHint && (
                <span className="ms-1 text-xs text-muted-foreground">
                  {t("İçerik {0} biçimine benziyor; yüklemek için dosya adını .{1} uzantısıyla güncelleyin.", r.formatHint.toUpperCase(), r.formatHint)}
                </span>
              )}
              {r.mismatchHint && (
                <span className="ms-1 text-xs text-muted-foreground">{r.mismatchHint}</span>
              )}
            </li>
          ))}</ul>
          <Button variant="ghost" onClick={dismissRejections}>{t("Bildirimi kapat")}</Button>
        </div>}
        <fieldset disabled={busy} className="min-w-0">
          <SelectedFileList
            files={files}
            limit={FREE_PLAN_FILE_LIMIT}
            canUndoRemoval={canUndoRemoval}
            onUndoRemoval={() => { if (!busy) undoRemove?.(); }}
            onReorder={(fromIndex, direction) => { if (!busy) reorderFile?.(fromIndex, direction); }}
            duplicateWarnings={duplicateWarnings}
            onClear={() => { if (!busy) clearFiles(); }}
            onRemove={id => { if (!busy) removeFile(id); }}
          />
        </fieldset>
      </div>
      <aside className="surface rounded-3xl border border-border bg-card p-5 shadow-sm xl:sticky xl:top-24" aria-label={t("Analiz ayarları")}>
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("Çalışma ayrıntıları")}</h2>
          {!busy && (files.length > 0 || draft.title.trim() !== "" || draft.objective.trim() !== "") && (
            <button
              type="button"
              onClick={() => {
                clearFiles();
                setDraft(current => ({ ...current, title: "", objective: "" }));
                dismissReusedNotice?.();
                setAttempted(false);
              }}
              className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {t("Taslağı temizle")}
            </button>
          )}
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("Kaynaklarınızı doğru çalışma alanında, konuya özel bir başlıkla düzenleyin.")}</p>
        <div className="mt-5 rounded-2xl border border-border bg-muted/35 p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"><Building2 className="h-4 w-4" aria-hidden="true" />  {t("Çalışma alanı")}</div>
          {editingBusiness ? (
            <div className="mt-3">
              <label htmlFor="business-name" className="block text-sm font-medium">{t(tr.analysis.business)}</label>
              <input id="business-name" className="form-control mt-1.5" maxLength={100} value={draft.business} disabled={busy} aria-invalid={attempted && !preparation.fields[0].valid} aria-describedby={attempted && preparation.firstInvalidField?.field === "business" ? "preparation-error" : undefined} placeholder={t("Örn. İşletmenizin adı")} onChange={e => setDraft(d => ({ ...d, business: e.target.value }))} />
              <p className="mt-2 text-xs leading-5 text-muted-foreground">{t("Bir kez belirtin; sonraki çalışmalarınızda burada hazır kalsın.")}</p>
              {draft.business.trim() && <button type="button" disabled={busy} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-secondary" onClick={() => setEditingBusiness(false)}><Check className="h-3.5 w-3.5" aria-hidden="true" />  {t("Bu adı kullan")}</button>}
            </div>
          ) : (
            <div className="mt-3 flex min-w-0 items-center justify-between gap-2">
              <p dir="auto" className="min-w-0 truncate text-sm font-semibold" title={draft.business}>{draft.business}</p>
              <button type="button" disabled={busy} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-secondary" onClick={() => setEditingBusiness(true)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" />  {t("Değiştir")}</button>
            </div>
          )}
        </div>
        <fieldset disabled={busy} className="mt-5">
          <label className="block text-sm font-medium">{t(tr.analysis.titleLabel)}<input id="analysis-title" className="form-control mt-1.5" maxLength={100} value={draft.title} aria-invalid={attempted && !preparation.fields[1].valid} aria-describedby={attempted && preparation.firstInvalidField?.field === "title" ? "preparation-error" : showSuggestion ? "title-suggestion-hint" : undefined} placeholder={t("Örn. Müşteri geri bildirimleri")} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} /></label>
          {showSuggestion && (
            <div id="title-suggestion-hint" className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="shrink-0">{t("Öneri:")}</span>
              <button
                type="button"
                className="inline-flex min-h-7 max-w-full items-center rounded-md border border-primary/20 bg-primary/[0.04] px-2 py-0.5 font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-secondary/25 dark:bg-secondary/[0.06] dark:text-secondary dark:hover:bg-secondary/15"
                onClick={() => setDraft(d => ({ ...d, title: suggestedTitle }))}
                title={t("Önerilen başlığı kullan")}
              >
                <Sparkles className="me-1 h-3 w-3 shrink-0" aria-hidden="true" />
                <span dir="auto" className="max-w-[200px] truncate sm:max-w-[240px]">{suggestedTitle}</span>
              </button>
            </div>
          )}
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{t("Konuyu anlatan kısa bir başlık seçin; çalışmanızı geçmişte bu adla bulacaksınız.")}</p>
          <div className="mt-5 border-t border-border pt-5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="analysis-objective" className="flex items-center gap-2 text-sm font-medium"><Target className="h-4 w-4 text-primary dark:text-secondary" aria-hidden="true" />  {t("Analiz hedefi")}</label>
            </div>
            <textarea id="analysis-objective" className="form-control mt-2 min-h-28 resize-y text-sm leading-6" rows={3} required maxLength={ANALYSIS_OBJECTIVE_MAX_LENGTH} value={draft.objective} aria-invalid={attempted && !preparation.fields[2].valid} placeholder={t("Bu belgelerden ne öğrenmek istiyorsunuz?")} aria-describedby={`objective-help objective-count${attempted && preparation.firstInvalidField?.field === "objective" ? " preparation-error" : ""}`} onChange={e => setDraft(d => ({ ...d, objective: e.target.value }))} />
            <div className="mt-2 flex items-start justify-between gap-3 text-xs text-muted-foreground">
              <p id="objective-help" className="leading-5">{t("Yanıt aradığınız soruyu yazın. Hedefiniz bu çalışmayla birlikte saklanır.")}</p>
              <span id="objective-count" aria-label={t("{0} / {1} karakter", draft.objective.length, ANALYSIS_OBJECTIVE_MAX_LENGTH)} className="shrink-0 tabular-nums">{draft.objective.length}/{ANALYSIS_OBJECTIVE_MAX_LENGTH}</span>
            </div>
            <p className="mt-3 text-xs font-medium text-muted-foreground">{t("Başlangıç için bir örnek")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {[
                { label: "Satış değişimi", value: "Satışların dönemler arasında nasıl değiştiğini ve hangi kategorilerin öne çıktığını görmek istiyorum." },
                { label: "Müşteri geri bildirimleri", value: "Müşteri yorumlarındaki tekrar eden sorunları ve iyileştirme önceliklerini anlamak istiyorum." },
                { label: "Maliyet ve kârlılık", value: "Gider kalemlerinin toplam maliyet içindeki payını ve kârlılığı en çok etkileyen alanları incelemek istiyorum." },
                { label: "Operasyon performansı", value: "Süreç darboğazlarını, teslimat sürelerindeki sapmaları ve öncelikli iyileştirme noktalarını belirlemek istiyorum." },
              ].map(example => <button key={example.label} type="button" className="min-h-9 rounded-full border border-border bg-muted/40 px-3 py-1.5 text-xs font-medium transition-colors hover:border-primary/30 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 dark:focus-visible:ring-secondary" onClick={() => applyObjectiveExample(t(example.value))}>{t(example.label)}</button>)}
            </div>
            {canUndoObjectiveExample && <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-primary/[0.04] ps-3 pe-1 text-xs dark:bg-secondary/[0.05]"><span className="py-2 leading-5 text-muted-foreground">{t("Örnek hedef eklendi.")}</span><button type="button" onClick={() => { undoObjectiveExample(); focusField("objective"); }} className="min-h-10 rounded-lg px-2 font-semibold text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-secondary">{t("Geri al")}</button></div>}
          </div>
        </fieldset>
        <p className="mt-5 rounded-xl border border-primary/10 bg-primary/[0.04] px-3.5 py-3 text-xs leading-5 text-muted-foreground dark:border-secondary/15 dark:bg-secondary/[0.05]"><span className="font-semibold text-foreground">{t("Bir konuya odaklanın.")}</span>  {t("Müşteri geri bildirimleri ya da finans verileri gibi birbiriyle ilişkili belgeleri aynı analizde toplayın.")}</p>
        {files.length > 0 && (
          <div className="mt-4 rounded-xl border border-border/70 bg-muted/35 px-3.5 py-2.5 text-xs text-muted-foreground" data-testid="prestart-summary">
            <p className="flex flex-wrap items-center justify-between gap-2 font-medium text-foreground">
              <span>{t("Kapsam özeti")} · {files.length}/{FREE_PLAN_FILE_LIMIT}</span>
              <span className="tabular-nums">{formatFileSize(acceptedBytes)}</span>
            </p>
            <p className="mt-1 text-[11px]">
              {t("Tablo analizi adayı")}: {tabularCandidateCount}
              {docOnlyCount > 0 ? ` · ${t("Yalnız belge hazırlığı")}: ${docOnlyCount}` : ""}
              {rejections.length > 0 ? ` · ${t("Dikkat istiyor")}: ${rejections.length}` : ""}
            </p>
          </div>
        )}
        <DraftReadiness state={preparation} busy={busy} onFocusField={focusField} />
        <PreparationProgress />
        {(localError || error) && <p id="preparation-error" role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{localError || error}</p>}
        <Button className="mt-5 w-full gap-2" aria-busy={busy} aria-describedby="preparation-help" disabled={busy || files.length === 0} onClick={submit}>
          {busy && <LoaderCircle className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />}
          {t(!busy ? tr.analysis.start : phase === "preparing" ? "Belgeler hazırlanıyor…" : phase === "uploading" ? "Dosyalar yükleniyor" : "Çalışma oluşturuluyor")}
        </Button>
        {busy && phase !== "preparing" && <Button variant="ghost" className="mt-2 w-full" onClick={cancel}>{t(tr.analysis.cancel)}</Button>}
        {activeId && <Link className="mt-4 block text-sm underline" to={"/app/analyses/" + activeId}>{t("Son işlemi aç")}</Link>}
        <p id="preparation-help" className="mt-3 text-xs leading-5 text-muted-foreground">{t("Hazırlama başladığında dosyaların gerçek içerik türü doğrulanır; okunabilir bölümler kaynakları korunarak düzenlenir. Yorum ve öneriler bu aşamada üretilmez.")}</p>
      </aside>
    </div>
  </section>;
}
