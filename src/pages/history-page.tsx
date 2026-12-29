import { analysisDisplayStatus } from "../features/reports/analysis-status";
import { preparationLeaseDeadline } from "../../functions/src/preparation-lease";
import { AnalysisDeleteDialog } from "../components/analysis-delete-dialog";
import { PageLoading } from "../components/page-loading";
import { t, useLocale, localeTag } from "../i18n/runtime";
import { useContext, useEffect, useRef, useState } from "react";
import { Archive, ArrowRight, ArrowUpRight, CheckCheck, CircleCheckBig, CopyPlus, Download, FileClock, FilePlus2, FolderOpen, Layers3, LoaderCircle, MoreHorizontal, RotateCcw, Search, SlidersHorizontal, Sparkles, Trash2, TriangleAlert, X } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { Analysis } from "../../functions/src/contracts";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { buildAnalysisDetailPath, buildHistoryView, DEFAULT_HISTORY_VIEW, parseHistoryView, resolveBetaExpiryMs, serializeHistoryView, summarizeHistory, type HistoryPeriodFilter, type HistorySort, type HistoryStatusFilter, type HistoryViewOptions } from "../features/history/history-view";
import { buildHistoryCsv } from "../features/history/history-csv";
import { summarizeHistoryQuickFilters } from "../features/reports/task48-history-access";
import { summarizeArchiveCollectionsAndRetention } from "../features/reports/task49-report-archive";
import { classifyRetentionSchedule, decodeArchiveRoundTrip, encodeArchiveRoundTrip } from "../features/reports/task50-archive-resilience";
import { downloadBlob } from "../features/reports/download-blob";
import { useAnalyses } from "../hooks/use-analyses";
import { tr } from "../i18n/tr";
import { authOnlyPreview } from "../lib/deployment-mode";
import { WorkspaceContext } from "../lib/workspace-context";
import { useWorkspaceDeletion, type DeleteItem, type DeletionResult } from "../lib/workspace-deletion-context";

// Durumu listedeki kısa, renk destekli etikete dönüştürür; anlamı metin de taşır.
function statusTone(status: Analysis["status"]) {
  if (status === "completed") return "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  if (status === "failed") return "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300";
  if (["processing", "deleting", "review"].includes(status)) return "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300";
  return "border-border bg-muted text-muted-foreground";
}

// Tekli silmeyi ve yeni analizde kapsam tekrarını bağlamsal menüye yerleştirir; mobilde menüyü sabit alt navigasyonun üstüne açar.
function HistoryActions({ analysis, openHref, disabled, reuseDisabled, onReuse, onDelete }: { analysis: Analysis; openHref: string; disabled: boolean; reuseDisabled?: boolean; onReuse?: () => void; onDelete: (opener: HTMLElement | null) => void }) {
  useLocale();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstActionRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!open) return;
    firstActionRef.current?.focus();
    function handlePointer(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return <div ref={rootRef} className="relative shrink-0">
    <button ref={triggerRef} type="button" disabled={disabled}
      aria-label={t("{0} için diğer işlemler", analysis.title)} aria-expanded={open}
      aria-controls={"history-actions-" + analysis.id}
      className="flex h-10 w-10 items-center justify-center rounded-xl border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
      onClick={() => setOpen(value => !value)}>
      <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
    </button>
    {open && <div id={"history-actions-" + analysis.id} className="absolute bottom-full end-0 z-40 mb-1.5 w-52 rounded-2xl border border-border bg-card p-1.5 shadow-xl lg:bottom-auto lg:top-full lg:mb-0 lg:mt-1.5" aria-label={t("{0} işlemleri", analysis.title)}>
      <Link ref={firstActionRef} to={openHref}
        className="flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        onClick={() => setOpen(false)}>{t("Analizi aç")} <ArrowUpRight className="h-4 w-4" aria-hidden="true" /></Link>
      {onReuse && (
        <button type="button" disabled={reuseDisabled} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-start text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          onClick={() => { setOpen(false); onReuse(); }}><CopyPlus className="h-4 w-4 shrink-0" aria-hidden="true" />  {t("Yeni analizde kullan")}</button>
      )}
      <div className="my-1 border-t border-border" />
      <button type="button" className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-start text-sm text-red-700 transition-colors hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-red-300"
        onClick={() => { setOpen(false); onDelete(triggerRef.current); }}><Trash2 className="h-4 w-4" aria-hidden="true" />  {t("Analizi sil")}</button>
    </div>}
  </div>;
}

// Kullanıcıya özel geçmişi gösterir; seçim ve onay sonrasında mevcut güvenli silme endpoint'ini sırayla çağırır.
export function HistoryPage() {
  useLocale();
  const { rows, loading, error } = useAnalyses();
  const workspace = useContext(WorkspaceContext);
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState<{ items: DeleteItem[]; bulk: boolean; opener: HTMLElement | null } | null>(null);
  const [exportStatus, setExportStatus] = useState<"downloaded" | "failed" | null>(null);
  const { progress, pendingIds, accountPending } = useWorkspaceDeletion();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = parseHistoryView(searchParams);
  const { query, status: statusFilter, period: periodFilter, sort } = view;
  const selectionRevision = useRef(0);
  const historyTitleRef = useRef<HTMLHeadingElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const selectionToggleRef = useRef<HTMLButtonElement>(null);
  const bulkDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const emptyActionRef = useRef<HTMLAnchorElement>(null);
  const clearFiltersButtonRef = useRef<HTMLButtonElement>(null);
  const rowLinkRefs = useRef<Map<string, HTMLAnchorElement>>(new Map());
  const LAST_OPENED_KEY = "incagen:history-last-opened";

  // 0201-0300: Rapordan geçmişe dönüldüğünde son açılan analiz satırına odağı güvenli biçimde geri verir.
  useEffect(() => {
    if (loading || rows.length === 0) return;
    let lastId: string | null = null;
    try {
      const decoded = decodeArchiveRoundTrip(sessionStorage.getItem(LAST_OPENED_KEY));
      if (decoded) {
        lastId = decoded.lastOpenedId;
        sessionStorage.removeItem(LAST_OPENED_KEY);
      }
    } catch {
      return;
    }
    if (!lastId) return;
    const link = rowLinkRefs.current.get(lastId);
    if (link && link.isConnected) {
      link.focus();
    }
  }, [loading, rows.length]);

  // Lease ve seçili tarih aralığının bir sonraki sınırını tek hedefli zamanlayıcıyla yeniler.
  useEffect(() => {
    const deadlines = rows
      .filter(r => r.status === "completed" && r.ai?.status === "running" && r.ai.leaseUntil > now)
      .map(r => r.ai!.leaseUntil);
    for (const row of rows) {
      const deadline = preparationLeaseDeadline(row);
      if (deadline !== undefined && deadline > now) deadlines.push(deadline);
    }

    if (periodFilter !== "all") {
      const windowMs = Number.parseInt(periodFilter, 10) * 86_400_000;
      for (const row of rows) {
        const expiry = row.createdAt + windowMs;
        if (expiry >= now) deadlines.push(expiry);
      }
    }
    if (deadlines.length === 0) return;

    const earliestExpiry = Math.min(...deadlines);
    let timer: ReturnType<typeof setTimeout>;
    const schedule = setTimeout(() => {
      const delay = Math.min(2_147_483_647, Math.max(0, earliestExpiry - Date.now() + 1));
      timer = setTimeout(() => setNow(Date.now()), delay);
    }, 0);
    return () => { clearTimeout(schedule); clearTimeout(timer); };
  }, [rows, now, periodFilter]);

  // Arka plan sekmesinden geri dönüldüğünde geciken zamanlayıcıları telafi etmek için saati tazele
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === "visible") {
        setNow(Date.now());
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  // "/" kısayoluyla herhangi bir girdi odakta değilken arşiv aramasına hızlı odaklanır.
  useEffect(() => {
    if (loading || error || rows.length === 0 || deleteTarget) return;
    function handleSearchShortcut(event: KeyboardEvent) {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      event.preventDefault();
      searchInputRef.current?.focus();
    }
    document.addEventListener("keydown", handleSearchShortcut);
    return () => document.removeEventListener("keydown", handleSearchShortcut);
  }, [loading, error, rows.length, deleteTarget]);

  const visibleRows = buildHistoryView(rows, { query, status: statusFilter, period: periodFilter, sort }, now, localeTag());
  const selectedRows = visibleRows.filter(row => selectedIds.has(row.id));
  const allSelected = visibleRows.length > 0 && selectedRows.length === visibleRows.length;
  const summary = summarizeHistory(rows, now);
  const retentionSummary = summarizeArchiveCollectionsAndRetention(
    rows.map(r => ({
      id: r.id,
      ownerUid: "",
      collection: "default",
      createdAt: r.createdAt,
      betaExpiresAt: resolveBetaExpiryMs(r),
      sourceSha256: "",
    })),
    "",
    now,
  );
  const quickFilters = summarizeHistoryQuickFilters(
    rows.map(r => {
      const state = analysisDisplayStatus(r, now).state;
      const mapped = state === "completed" ? "completed" : state === "failed" ? "failed" : state === "uploading" ? "uploading" : "active";
      return { id: r.id, ownerUid: "", title: r.title, status: mapped, createdAt: r.createdAt };
    }),
    { query, status: statusFilter, period: periodFilter, sort },
  );
  const hasFilters = quickFilters.activeFilterCount > 0;
  const advancedCount = Number(statusFilter !== "all") + Number(periodFilter !== "all") + Number(sort !== "newest");
  const [filtersOpen, setFiltersOpen] = useState(advancedCount > 0);
  const interactionLocked = accountPending || progress !== null || deleteTarget !== null;

  // Seçim modunu kapatırken önceki işten kalan seçimleri temizler.
  function toggleSelectionMode() {
    if (interactionLocked) return;
    selectionRevision.current++;
    setSelectionMode(value => !value);
    setSelectedIds(new Set());
  }

  // Kart seçimini kimlik üzerinden günceller; canlı liste sırası değişse de seçim kararlı kalır.
  function toggleSelected(id: string) {
    if (interactionLocked) return;
    selectionRevision.current++;
    setSelectedIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function updateView(update: Partial<HistoryViewOptions>) {
    selectionRevision.current++;
    setSearchParams(serializeHistoryView({ ...view, ...update }), { replace: true });
    setSelectedIds(new Set());
  }

  function clearFilters() { updateView(DEFAULT_HISTORY_VIEW); }

  // Tam başarıda diyalogu ve toplu seçimi kapatır.
  function handleDeleteSuccess() {
    const wasBulk = deleteTarget?.bulk ?? false;
    setDeleteTarget(null);
    if (wasBulk) {
      selectionRevision.current++;
      setSelectedIds(new Set());
      setSelectionMode(false);
    }
  }

  // Kısmi veya tam hatada diyalog kapanırsa yalnız başarısız kayıtları seçili bırakır.
  function handleDeleteFailure(result: DeletionResult) {
    if (deleteTarget?.bulk) {
      selectionRevision.current++;
      setSelectedIds(new Set(result.failed.map(item => item.id)));
      setSelectionMode(true);
    }
  }

  // Görünür arşiv kayıtlarının meta verilerini yerel UTF-8 CSV dosyası olarak indirir.
  function exportVisibleHistory() {
    if (visibleRows.length === 0) return;
    try {
      const csv = buildHistoryCsv(visibleRows, now, localeTag());
      downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "incagen-analysis-history.csv");
      setExportStatus("downloaded");
    } catch {
      setExportStatus("failed");
    }
  }

  return <section aria-labelledby="history-title" className="max-w-6xl">
    <div className="surface relative overflow-hidden rounded-[1.75rem] border border-primary/10 bg-gradient-to-br from-card via-card to-primary/[0.07] p-6 text-foreground shadow-[0_20px_65px_-48px_rgba(70,35,110,0.4)] dark:border-secondary/15 dark:to-secondary/[0.07] sm:p-8 lg:p-10">
      <div className="pointer-events-none absolute -end-14 -top-28 h-80 w-80 rounded-full border border-primary/10 bg-primary/[0.04] dark:border-secondary/10 dark:bg-secondary/[0.04]" aria-hidden="true" />
      <div className="pointer-events-none absolute -bottom-24 end-16 h-64 w-64 rounded-full bg-primary/[0.05] blur-3xl dark:bg-secondary/[0.05]" aria-hidden="true" />
      <div className="relative flex flex-wrap items-start justify-between gap-7">
        <div className="max-w-2xl">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/15 bg-primary/[0.07] text-primary dark:border-secondary/20 dark:text-secondary"><FileClock className="h-5 w-5" aria-hidden="true" /></span>
          <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.22em] text-primary dark:text-secondary">{t("Çalışma alanı / Arşiv")}</p>
          <h1 ref={historyTitleRef} id="history-title" tabIndex={-1} className="mt-2 text-3xl font-semibold tracking-[-0.045em] focus:outline-none sm:text-4xl">{t(tr.analysis.history)}</h1>
          <p className="mt-3 max-w-xl text-sm leading-7 text-muted-foreground">{t("Çalışmalarınızın düzenli adresi. Hazırladığınız analizleri yeniden açın, bulun ve ihtiyaç duymadıklarınızı yönetin.")}</p>
        </div>
        {!loading && !error && rows.length > 0 && <div className="flex flex-wrap items-center gap-2">
          {visibleRows.length > 0 && (
            <Button type="button" variant="outline" className="gap-2 rounded-xl bg-card" onClick={exportVisibleHistory}>
              <Download className="h-4 w-4" aria-hidden="true" />
              {t("Listeyi indir (.csv)")}
            </Button>
          )}
          <Button ref={selectionToggleRef} variant="outline" disabled={interactionLocked} className="gap-2 rounded-xl bg-card" onClick={toggleSelectionMode}>
            {selectionMode ? <X className="h-4 w-4" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
            {selectionMode ? t("Seçimi bitir") : t("Seç ve sil")}
          </Button>
          {exportStatus === "downloaded" && <span role="status" className="sr-only">{t("Arşiv listesi CSV olarak indirildi.")}</span>}
          {exportStatus === "failed" && <p role="alert" className="w-full text-sm text-red-700 dark:text-red-300">{t("Arşiv listesi indirilemedi. Yeniden deneyin.")}</p>}
        </div>}
      </div>
      {!loading && !error && rows.length > 0 && <div className="relative mt-8 flex flex-wrap items-center gap-3 border-t border-border/70 pt-5 text-xs text-muted-foreground"><span className="inline-flex items-center gap-2"><Layers3 className="h-4 w-4" aria-hidden="true" /> {summary.total.toLocaleString(localeTag())}  {t("kayıt")}</span>{retentionSummary.expiringWithin7Days > 0 && <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">{t("Yakında silinecek")}: {retentionSummary.expiringWithin7Days.toLocaleString(localeTag())}</span>}<span className="hidden h-1 w-1 rounded-full bg-primary/30 sm:block" aria-hidden="true" /><span>{t("Arama, filtreleme ve toplu yönetim bir arada")}</span></div>}
    </div>

    {!loading && !error && rows.length > 0 && <section className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={t("Arşiv özeti")}>
      {[
        { filter: "all" as const, label: "Toplam analiz", description: "Arşivinizde bulunan tüm analiz kayıtları.", value: summary.total, icon: Archive, tone: "border-primary/15 bg-primary/[0.05] text-primary dark:border-secondary/20 dark:bg-secondary/[0.06] dark:text-secondary" },
        { filter: "completed" as const, label: "Analize hazır", description: "Belgeleri başarıyla ayrıştırılan ve açılmaya hazır analizler.", value: summary.completed, icon: CircleCheckBig, tone: "border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-700 dark:text-emerald-300" },
        { filter: "active" as const, label: "Devam ediyor", description: "Taslak, yükleme, ayrıştırma veya silme işlemi süren analizler.", value: summary.active, icon: LoaderCircle, tone: "border-amber-500/20 bg-amber-500/[0.06] text-amber-700 dark:text-amber-300" },
        { filter: "failed" as const, label: "Dikkat istiyor", description: "Hazırlama sırasında hata alan ve yeniden denenebilecek analizler.", value: summary.failed, icon: TriangleAlert, tone: "border-red-500/20 bg-red-500/[0.05] text-red-700 dark:text-red-300" },
      ].map((item, index) => {
        const activeFilter = statusFilter === item.filter;
        const nextStatus: HistoryStatusFilter = item.filter === "all" ? "all" : activeFilter ? "all" : item.filter;
        return <button key={item.label} type="button" aria-pressed={activeFilter} aria-describedby={`history-summary-help-${index}`} onClick={() => updateView({ status: nextStatus })}
          className={`group relative w-full rounded-2xl border bg-card p-4 text-start shadow-sm outline-none transition-colors hover:border-primary/25 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 dark:hover:border-secondary/25 dark:focus-visible:border-secondary dark:focus-visible:ring-secondary/25 sm:p-5 ${activeFilter && item.filter !== "all" ? "border-primary/45 ring-1 ring-primary/20 dark:border-secondary/45 dark:ring-secondary/20" : "border-border/80"}`}>
          <div className="flex items-center justify-between gap-3">
            <div><p className="text-xs font-medium text-muted-foreground">{t(item.label)}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{item.value.toLocaleString(localeTag())}</p></div>
            <span className={"flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border " + item.tone}><item.icon className="h-4.5 w-4.5" aria-hidden="true" /></span>
          </div>
          <div id={`history-summary-help-${index}`} role="tooltip" className="pointer-events-none invisible absolute bottom-[calc(100%+0.65rem)] left-1/2 z-30 w-64 max-w-[calc(100vw-3rem)] -translate-x-1/2 translate-y-1 rounded-xl border border-primary/15 bg-card px-3.5 py-2.5 text-center text-xs font-medium leading-5 text-foreground opacity-0 shadow-xl shadow-primary/10 transition duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 dark:border-secondary/20 dark:shadow-secondary/10">
            {t(item.description)}<span className="absolute left-1/2 top-full h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border-b border-e border-primary/15 bg-card dark:border-secondary/20" aria-hidden="true" />
          </div>
        </button>;
      })}
    </section>}

    {!loading && !error && rows.length > 0 && <section className="mt-6 rounded-2xl border border-border/80 bg-card p-4 shadow-sm sm:p-5" aria-labelledby="history-filter-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-primary dark:text-secondary" aria-hidden="true" /><h2 id="history-filter-title" className="text-sm font-semibold">{t("Arşivde bul")}</h2></div>
        <p className="text-xs text-muted-foreground" aria-live="polite">{visibleRows.length.toLocaleString(localeTag())} / {rows.length.toLocaleString(localeTag())}  {t("analiz gösteriliyor")}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t("Duruma göre filtrele")} data-testid="history-quick-filters">
        {([
          { id: "all", label: "Tüm durumlar", count: summary.total },
          { id: "completed", label: "Analize hazır", count: summary.completed },
          { id: "active", label: "Devam ediyor", count: summary.active },
          { id: "failed", label: "Dikkat istiyor", count: summary.failed },
        ] as const).map(chip => {
          const active = statusFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              aria-pressed={active}
              onClick={() => updateView({ status: chip.id })}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${active ? "border-primary/40 bg-primary/10 text-primary dark:border-secondary/40 dark:bg-secondary/15 dark:text-secondary" : "border-border bg-muted/35 text-muted-foreground hover:bg-muted hover:text-foreground"}`}
            >
              <span>{t(chip.label)}</span>
              <span className="tabular-nums opacity-80">{chip.count.toLocaleString(localeTag())}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3">
        <label className="relative block">
          <span className="sr-only">{t("Arşivde ara")}</span>
          <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input ref={searchInputRef} id="history-search" type="search" value={query} onChange={event => updateView({ query: event.target.value })} placeholder={t("Başlık, hedef veya belge ara")}
            className="min-h-11 w-full rounded-xl border border-border bg-background py-2 ps-10 pe-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 dark:focus:border-secondary dark:focus:ring-secondary/20" />
        </label>
        <details open={filtersOpen} onToggle={event => setFiltersOpen(event.currentTarget.open)} className="mt-3">
          <summary className="flex min-h-10 w-fit cursor-pointer list-none items-center gap-2 rounded-lg px-2 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-secondary [&::-webkit-details-marker]:hidden"><SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />{t("Filtreler")}{advancedCount > 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 tabular-nums dark:bg-secondary/10">{advancedCount.toLocaleString(localeTag())}</span>}</summary>
          <div className="mt-3 grid min-w-0 gap-3 border-t border-border/60 pt-4 sm:grid-cols-3">
        <Select value={statusFilter} onValueChange={value => updateView({ status: value as HistoryStatusFilter })}>
          <SelectTrigger aria-label={t("Duruma göre filtrele")} className="min-h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tüm durumlar")}</SelectItem><SelectItem value="completed">{t("Analize hazır")}</SelectItem><SelectItem value="active">{t("Devam ediyor")}</SelectItem><SelectItem value="uploading">{t("Yarım yükleme")}</SelectItem><SelectItem value="expiring">{t("Yakında silinecek")}</SelectItem><SelectItem value="failed">{t("Dikkat istiyor")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={periodFilter} onValueChange={value => updateView({ period: value as HistoryPeriodFilter })}>
          <SelectTrigger aria-label={t("Tarihe göre filtrele")} className="min-h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tüm tarihler")}</SelectItem><SelectItem value="7d">{t("Son 7 gün")}</SelectItem><SelectItem value="30d">{t("Son 30 gün")}</SelectItem><SelectItem value="90d">{t("Son 90 gün")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={value => updateView({ sort: value as HistorySort })}>
          <SelectTrigger aria-label={t("Analizleri sırala")} className="min-h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="newest">{t("En yeni")}</SelectItem><SelectItem value="oldest">{t("En eski")}</SelectItem><SelectItem value="title">{t("Başlığa göre")}</SelectItem>
          </SelectContent>
        </Select>
          </div>
        </details>
      </div>
      {hasFilters && <button type="button" className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-primary/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-secondary dark:hover:bg-secondary/[0.08]" onClick={clearFilters}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />  {t("Filtreleri temizle")}</button>}
    </section>}

    {selectionMode && visibleRows.length > 0 && <div className="mt-7 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/20 bg-primary/[0.04] p-4 dark:border-secondary/20 dark:bg-secondary/[0.04] sm:p-5" aria-label={t("Toplu silme işlemleri")}>
      <div><p className="font-semibold">{t("{0} analiz seçildi", selectedRows.length)}</p><p className="mt-1 text-xs text-muted-foreground">{t("Seçtiklerinizi silmeden önce onay isteyeceğiz.")}</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" disabled={interactionLocked} className="gap-2 rounded-xl" onClick={() => {
          selectionRevision.current++;
          setSelectedIds(allSelected ? new Set() : new Set(visibleRows.map(row => row.id)));
        }}>
          <CheckCheck className="h-4 w-4" aria-hidden="true" />{allSelected ? t("Seçimi temizle") : t("Görünenleri seç")}
        </Button>
        <Button ref={bulkDeleteButtonRef} variant="outline" className="gap-2 rounded-xl border-red-500/30 text-red-700 hover:bg-red-500/10 dark:text-red-300" disabled={selectedRows.length === 0 || interactionLocked}
          onClick={() => setDeleteTarget({ items: selectedRows.map(row => ({ id: row.id, title: row.title })), bulk: true, opener: bulkDeleteButtonRef.current })}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />  {t("Seçilenleri sil")} </Button>
      </div>
    </div>}

    {loading ? <div className="mt-8"><PageLoading kind="history" label="Geçmiş yükleniyor…" /></div> : error ? authOnlyPreview ? <div className="surface mt-6 grid overflow-hidden rounded-[1.75rem] border border-border/80 bg-card shadow-sm lg:grid-cols-[minmax(0,1fr)_minmax(15rem,0.75fr)]" role="status">
      <div className="p-7 sm:p-9"><span className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/[0.06] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-primary dark:border-secondary/20 dark:bg-secondary/[0.08] dark:text-secondary"><FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />  {t("İlk çalışmanız")}</span><h2 className="mt-5 max-w-lg text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">{t("Henüz analiz yok.")}</h2><p className="mt-3 max-w-xl text-sm leading-7 text-muted-foreground">{t("İlk adımı bir konu seçerek atın. İlgili belgeleri aynı çalışma alanında bir araya getirin; hazırladığınız analizleri ve kaynaklarını bu arşivden takip edin.")}</p><Link ref={emptyActionRef} to="/app/new-analysis" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/15 transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:bg-secondary dark:text-secondary-foreground dark:hover:bg-secondary/90">{t("Analize başla")} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /></Link></div>
      <div className="relative flex min-h-56 items-center justify-center overflow-hidden border-t border-border/70 bg-gradient-to-br from-primary/[0.06] via-background to-primary/[0.12] p-8 dark:from-secondary/[0.06] dark:to-secondary/[0.12] lg:border-s lg:border-t-0" aria-hidden="true"><div className="absolute h-52 w-52 rounded-full border border-primary/10 dark:border-secondary/15" /><div className="absolute h-36 w-36 rounded-full border border-primary/10 dark:border-secondary/15" /><div className="surface relative flex h-24 w-24 items-center justify-center rounded-[1.75rem] border border-primary/15 bg-card shadow-xl shadow-primary/10 dark:border-secondary/20"><FolderOpen className="h-11 w-11 text-primary dark:text-secondary" /></div><span className="absolute bottom-5 end-5 rounded-full border border-border bg-card px-3 py-1.5 text-[11px] font-semibold text-muted-foreground shadow-sm">{t("İlk çalışmanız burada")}</span></div>
    </div> : <div role="alert" className="mt-6 rounded-2xl border border-red-500/20 bg-red-500/[0.05] p-6 text-sm text-red-700 dark:text-red-300"><TriangleAlert className="mb-3 h-5 w-5" aria-hidden="true" />{t(error)}</div> : rows.length && visibleRows.length ? <ul className="mt-6 space-y-3" aria-label={t("Analiz geçmişi")}>{visibleRows.map(analysis => <li key={analysis.id} className="surface relative overflow-visible rounded-[1.35rem] border border-border/80 bg-card shadow-[0_12px_35px_-32px_rgba(55,20,95,0.7)] transition-[transform,box-shadow,border-color] duration-200 animate-in fade-in-0 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_18px_40px_-27px_rgba(55,20,95,0.35)] dark:hover:border-secondary/30">
      {selectionMode ? <label className="flex min-h-24 cursor-pointer flex-wrap items-center gap-4 rounded-2xl p-4 transition-colors hover:bg-muted/40 sm:p-5">
        <Checkbox disabled={interactionLocked || pendingIds.has(analysis.id)} checked={selectedIds.has(analysis.id)} onCheckedChange={() => toggleSelected(analysis.id)} aria-label={t("{0} seç", analysis.title)} />
        <span className="min-w-0 flex-1"><span className="block break-words font-semibold"><bdi dir="auto">{analysis.title}</bdi></span><span className="mt-1 block text-xs text-muted-foreground"><bdi dir="auto">{analysis.business}</bdi> · {new Date(analysis.createdAt).toLocaleString(localeTag())}</span></span>
        <span className={"rounded-full border px-3 py-1 text-xs font-medium " + statusTone(analysisDisplayStatus(analysis, now).state)}>{t(pendingIds.has(analysis.id) ? "Analiz siliniyor…" : analysisDisplayStatus(analysis, now).label)}</span>
      </label> : <div className="flex min-h-28 items-center gap-2 p-2 sm:gap-3">
        <Link
          ref={el => {
            if (el) rowLinkRefs.current.set(analysis.id, el);
            else rowLinkRefs.current.delete(analysis.id);
          }}
          onClick={() => {
            try {
              sessionStorage.setItem(LAST_OPENED_KEY, encodeArchiveRoundTrip({
                lastOpenedId: analysis.id,
                query,
                status: statusFilter,
                scrollY: window.scrollY,
              }));
            } catch { /* depolama kapalı */ }
          }}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-3 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-5 sm:px-4"
          to={buildAnalysisDetailPath(analysis.id, view)}
        >
          <span className="hidden h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-primary/[0.07] text-primary dark:bg-secondary/[0.08] dark:text-secondary sm:flex"><span className="text-lg font-bold leading-none">{new Date(analysis.createdAt).toLocaleDateString(localeTag(), { day: "2-digit" })}</span><span className="mt-1 text-[10px] font-semibold uppercase">{new Date(analysis.createdAt).toLocaleDateString(localeTag(), { month: "short" })}</span></span>
          <span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold tracking-tight sm:text-base"><bdi dir="auto">{analysis.title}</bdi></span><span className="mt-1.5 block break-words text-xs text-muted-foreground"><bdi dir="auto">{analysis.business}</bdi> <span aria-hidden="true">·</span> {new Date(analysis.createdAt).toLocaleString(localeTag())}{(() => { const exp = resolveBetaExpiryMs(analysis); const sched = classifyRetentionSchedule(exp, now); return exp !== null && sched.bucket !== "standard" ? <span className="block text-[11px] text-amber-700 dark:text-amber-300">{t("Planlanan silinme: {0}", new Date(exp).toLocaleDateString(localeTag()))}</span> : null; })()}</span><span className={"mt-2 inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium sm:hidden " + statusTone(analysisDisplayStatus(analysis, now).state)}>{t(pendingIds.has(analysis.id) ? "Analiz siliniyor…" : analysisDisplayStatus(analysis, now).label)}</span></span>
          <ArrowUpRight className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
        </Link>
        <div className="flex shrink-0 items-center gap-1 pe-1 sm:gap-2 sm:pe-2">
          <span className={"hidden rounded-full border px-3 py-1 text-xs font-medium sm:inline-flex " + statusTone(analysisDisplayStatus(analysis, now).state)}>{t(pendingIds.has(analysis.id) ? "Analiz siliniyor…" : analysisDisplayStatus(analysis, now).label)}</span>
          <HistoryActions
            analysis={analysis}
            openHref={buildAnalysisDetailPath(analysis.id, view)}
            disabled={interactionLocked}
            reuseDisabled={workspace?.busy}
            onReuse={workspace?.reuseSetup ? () => {
              const sel = analysis.ai?.selection;
              const scopeHint = sel ? {
                sheet: sel.sheet,
                measureName: null,
                groupName: null,
                aggregation: sel.aggregation,
                numberFormat: sel.numberFormat,
                unit: sel.unit,
              } : undefined;
              if (workspace.reuseSetup?.({ business: analysis.business, objective: analysis.objective ?? "", scopeHint })) {
                navigate("/app/new-analysis");
              }
            } : undefined}
            onDelete={opener => setDeleteTarget({ items: [{ id: analysis.id, title: analysis.title }], bulk: false, opener })}
          />
        </div>
      </div>}
    </li>)}</ul> : rows.length ? <div className="mt-6 rounded-[1.75rem] border border-dashed border-border bg-card/70 px-6 py-16 text-center shadow-sm">
      <Search className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" /><h2 className="mt-4 text-xl font-semibold">{t("Bu ölçütlerle eşleşen analiz yok")}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{t("Arama ifadenizi veya seçtiğiniz durum ve tarih aralığını değiştirerek tekrar deneyin.")}</p><Button ref={clearFiltersButtonRef} variant="outline" className="mt-5 gap-2 rounded-xl" onClick={clearFilters}><RotateCcw className="h-4 w-4" aria-hidden="true" />  {t("Filtreleri temizle")}</Button>
    </div> : <div className="surface relative mt-6 overflow-hidden rounded-[1.75rem] border border-border/80 bg-card shadow-sm">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.8fr)]">
        <div className="p-7 sm:p-10"><span className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/[0.06] px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.15em] text-primary dark:border-secondary/20 dark:bg-secondary/10 dark:text-secondary"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />  {t("Yeni bir başlangıç")}</span><h2 className="mt-5 max-w-lg text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">{t("İlk çalışmanız burada yerini alsın.")}</h2><p className="mt-3 max-w-lg text-sm leading-7 text-muted-foreground">{t("{0} Belgelerinizi hazırladığınızda her çalışmaya, kaynaklarına ve durumuna bu arşivden ulaşabilirsiniz.", t(tr.analysis.noHistory))}</p><Link ref={emptyActionRef} to="/app/new-analysis" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:bg-secondary dark:text-secondary-foreground dark:hover:bg-secondary/90">{t("İlk analizini hazırla")} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /></Link></div>
        <div className="relative flex min-h-60 items-center justify-center overflow-hidden border-t border-border/70 bg-gradient-to-br from-primary/[0.04] via-background to-primary/[0.12] p-8 dark:from-secondary/[0.04] dark:to-secondary/[0.12] lg:border-s lg:border-t-0" aria-hidden="true"><div className="absolute h-56 w-56 rounded-full border border-primary/10 dark:border-secondary/15" /><div className="absolute h-40 w-40 rounded-full border border-primary/10 dark:border-secondary/15" /><div className="absolute start-1/2 top-1/2 flex h-28 w-28 -translate-x-[65%] -translate-y-[58%] rotate-[-10deg] items-center justify-center rounded-2xl border border-primary/15 bg-card shadow-sm dark:border-secondary/20"><FilePlus2 className="h-8 w-8 text-primary/35 dark:text-secondary/35" /></div><div className="relative flex h-32 w-32 rotate-[7deg] flex-col items-center justify-center rounded-2xl border border-primary/20 bg-card shadow-xl shadow-primary/10 dark:border-secondary/20"><FolderOpen className="h-10 w-10 text-primary dark:text-secondary" /><span className="mt-3 h-1.5 w-16 rounded-full bg-primary/15 dark:bg-secondary/20" /><span className="mt-1.5 h-1.5 w-10 rounded-full bg-primary/10 dark:bg-secondary/15" /></div></div>
      </div>
    </div>}

    <AnalysisDeleteDialog
      idPrefix="history-delete"
      items={deleteTarget?.items ?? null}
      description="Bu işlem geri alınamaz. Seçilen analizler, yüklenen kaynak belgeler ve hazırlanmış içerikler birlikte silinir."
      disabled={accountPending}
      openerElement={deleteTarget?.opener ?? null}
      fallbackFocus={() => emptyActionRef.current ?? clearFiltersButtonRef.current ?? selectionToggleRef.current ?? historyTitleRef.current}
      onClose={() => setDeleteTarget(null)}
      onSuccess={handleDeleteSuccess}
      onFailure={handleDeleteFailure}
    />
  </section>;
}
