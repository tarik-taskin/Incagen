import { useEffect, useMemo, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { Download, FileSearch, RotateCcw, Sparkles, TriangleAlert, X } from "lucide-react";
import type { Analysis, SourceLocator } from "../../../functions/src/contracts";
import type { LocalSummaryArtifact, LocalSummaryCitation, LocalOcrRegion } from "../../../functions/src/analysis/local-summary";
import { Button } from "../../components/ui/button";
import { OperationStatus } from "../../components/operation-status";
import { getServices } from "../../lib/firebase";
import { userError } from "../../lib/errors";
import { t } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { createLocalSummaryMarkdown } from "./local-summary-markdown";

interface SourcePreviewData {
  sourceId: string;
  fileName: string;
  sha256: string;
  detectedMime: string;
  chunkId: string;
  locator: SourceLocator;
  text: string;
  regions: LocalOcrRegion[];
  imageDataUrl: string | null;
}

// Konum bilgisini seçili arayüz dilinde kısa ve anlaşılır metne çevirir.
function formatLocator(locator: SourceLocator): string {
  const parts: string[] = [];
  if (locator.sheet) parts.push(locator.sheet);
  if (typeof locator.page === "number") parts.push(t("Sayfa {0}", locator.page));
  if (typeof locator.slide === "number") parts.push(t("Slayt {0}", locator.slide));
  if (typeof locator.rowStart === "number" && typeof locator.rowEnd === "number") {
    const range = locator.rowStart === locator.rowEnd ? String(locator.rowStart) : `${locator.rowStart}–${locator.rowEnd}`;
    parts.push(`${t("Dosya satırı")} ${range}`);
  }
  if (locator.section === "tam-görsel") parts.push(t("Tam görsel"));
  else if (locator.section && parts.length === 0) parts.push(locator.section);
  return parts.length > 0 ? parts.join(" · ") : t("Belge bölümü");
}

// Yalnız yerel emülatör geliştirme modunda görsel ve karma belgelerden kaynaklı yerel özet sunar; üretim paketinde yer almaz.
export function LocalGroundedSummaryPanel({ analysis }: { analysis: Analysis }) {
  const [rawArtifact, setArtifact] = useState<LocalSummaryArtifact | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selectedClaimKey, setSelectedClaimKey] = useState<string | null>(null);
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<string>("all");
  const [rawPreview, setPreview] = useState<{ citation: LocalSummaryCitation; data: SourcePreviewData } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const meta = analysis.localSummary;
  const preparationAttempt = analysis.artifactAttempt ?? "";
  const isStaleAttempt = Boolean(meta?.preparationAttempt && preparationAttempt && meta.preparationAttempt !== preparationAttempt);
  const hasFreshLocalArtifact = Boolean(rawArtifact && (!preparationAttempt || !rawArtifact.preparationAttempt || rawArtifact.preparationAttempt === preparationAttempt));
  const staleCleared = isStaleAttempt && !hasFreshLocalArtifact;
  const artifact = staleCleared || (!hasFreshLocalArtifact && isStaleAttempt) ? null : rawArtifact;
  const preview = staleCleared ? null : rawPreview;
  const hasSavedArtifact = Boolean(meta?.artifactPath && meta.status !== "running" && meta.status !== "failed" && !isStaleAttempt);
  const loadingSaved = hasSavedArtifact && !artifact && !error;

  // Daha önce kaydedilmiş özet varsa yeniden OCR çalıştırmadan okur.
  useEffect(() => {
    let active = true;
    if (!hasSavedArtifact) return;
    httpsCallable<{ id: string }, { id: string; artifact: LocalSummaryArtifact }>(
      getServices().functions,
      "getLocalGroundedSummary",
    )({ id: analysis.id })
      .then(res => {
        if (!active) return;
        setArtifact(res.data.artifact);
        setError("");
      })
      .catch(err => {
        if (!active) return;
        setArtifact(null);
        setError(userError(err));
      });
    return () => { active = false; };
  }, [analysis.id, hasSavedArtifact, meta?.artifactSha256, preparationAttempt]);

  // Kaynak önizleme diyaloğunda odak yönetimi ve Escape ile kapatma.
  useEffect(() => {
    if (!preview) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPreview(null);
        openerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [preview]);

  async function runSummary(retry = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await httpsCallable<{ id: string; retry?: boolean }, { id: string; reused?: boolean; running?: boolean; artifact?: LocalSummaryArtifact }>(
        getServices().functions,
        "runLocalGroundedSummary",
        { timeout: 190_000 },
      )({ id: analysis.id, ...(retry ? { retry: true } : {}) });
      if (res.data.artifact) {
        setArtifact(res.data.artifact);
        setSelectedClaimKey(null);
        setSelectedSourceFilter("all");
      }
    } catch (err) {
      setError(userError(err));
    } finally {
      setBusy(false);
    }
  }

  async function openCitation(citation: LocalSummaryCitation, button: HTMLButtonElement, claimKey?: string) {
    openerRef.current = button;
    if (claimKey) setSelectedClaimKey(claimKey);
    setPreviewLoading(true);
    setPreviewError("");
    try {
      const res = await httpsCallable<
        { id: string; sourceId: string; expectedSha256: string; chunkId: string },
        SourcePreviewData
      >(getServices().functions, "getLocalSummarySource")({
        id: analysis.id,
        sourceId: citation.sourceId,
        expectedSha256: citation.sha256,
        chunkId: citation.chunkId,
      });
      setPreview({ citation, data: res.data });
    } catch (err) {
      setPreviewError(userError(err));
    } finally {
      setPreviewLoading(false);
    }
  }

  function closePreview() {
    setPreview(null);
    openerRef.current?.focus();
  }

  function exportMarkdown() {
    if (!artifact) return;
    const md = createLocalSummaryMarkdown(artifact);
    downloadBlob(new Blob([md], { type: "text/markdown;charset=utf-8" }), "incagen-local-summary.md");
  }

  const uniqueSources = useMemo(() => {
    if (!artifact) return [];
    const byId = new Map<string, { sourceId: string; fileName: string; sha256: string; items: LocalSummaryArtifact["extractedTexts"] }>();
    for (const item of artifact.extractedTexts) {
      const group = byId.get(item.sourceId) ?? { sourceId: item.sourceId, fileName: item.fileName, sha256: item.sha256, items: [] };
      group.items.push(item);
      byId.set(item.sourceId, group);
    }
    return [...byId.values()];
  }, [artifact]);

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const src of uniqueSources) counts.set(src.fileName, (counts.get(src.fileName) ?? 0) + 1);
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([name]) => name));
  }, [uniqueSources]);

  const filteredSourceGroups = useMemo(
    () => (selectedSourceFilter === "all" ? uniqueSources : uniqueSources.filter(group => group.sourceId === selectedSourceFilter)),
    [uniqueSources, selectedSourceFilter],
  );

  const running = busy || loadingSaved || meta?.status === "running";
  const statusKey = running
    ? "Özet hazırlanıyor"
    : artifact?.status === "ready"
      ? "Yerel özet hazır"
      : artifact?.status === "partial"
        ? "Kısmi yerel özet"
        : artifact?.status === "empty"
          ? "Metin okunamadı"
          : meta?.status === "failed" || error
            ? "Özet başarısız"
            : "Yerel özet bekliyor";

  return (
    <section
      className="mt-6 rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6"
      aria-labelledby="local-summary-title"
      data-testid="local-grounded-summary"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary dark:text-secondary">
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("Yerel OCR özet denemesi")}</span>
          </div>
          <h2 id="local-summary-title" className="mt-1 text-xl font-semibold tracking-tight">
            {t("Kaynaklı belge özeti")}
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {t("Yüklenen görsel ve metin belgelerini yalnızca yerel emülatörde okuyup kaynak konumlarıyla özetler; ücretli model veya tablo kotası kullanmaz.")}
          </p>
        </div>
        <span role="status" aria-live="polite" data-testid="local-summary-status" className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium">
          {t(statusKey)}
        </span>
      </div>

      {!artifact && !running && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {staleCleared && (
            <p className="w-full text-xs text-amber-700 dark:text-amber-300">
              {t("Hazırlık sürümü güncellendiği için önceki özet kaldırıldı; güncel kaynaklardan yeniden özet üretebilirsiniz.")}
            </p>
          )}
          <Button type="button" onClick={() => runSummary(meta?.status === "failed" || staleCleared)} disabled={running}>
            {meta?.status === "failed" || staleCleared ? (
              <><RotateCcw className="me-2 h-4 w-4" aria-hidden="true" />{t("Yeniden dene")}</>
            ) : (
              t("Yerel özet denemesini çalıştır")
            )}
          </Button>
        </div>
      )}

      {running && (
        <div className="mt-4">
          <OperationStatus>{t("Görsel ve belgeler yerelde okunuyor…")}</OperationStatus>
        </div>
      )}

      {(error || meta?.error) && (
        <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300">
          {t(error || meta?.error || "")}
        </p>
      )}

      {previewError && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {previewError}
        </p>
      )}

      {artifact && !running && (
        <div className="mt-5 space-y-5">
          {artifact.summary.length > 0 ? (
            <ul className="space-y-3" aria-label={t("Özet cümleleri")}>
              {artifact.summary.map((item, idx) => {
                const claimKey = `${item.sourceId}-${item.chunkId}-${idx}`;
                const isSelectedClaim = selectedClaimKey === claimKey;
                const citations = item.sources.length ? item.sources : [item];
                return (
                  <li
                    key={claimKey}
                    data-claim-selected={isSelectedClaim ? "true" : "false"}
                    className={`rounded-2xl border p-4 transition-colors ${isSelectedClaim ? "border-primary bg-primary/[0.04] dark:border-secondary dark:bg-secondary/[0.04]" : "border-border bg-background/60"}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-sm leading-6 text-foreground">
                        <bdi dir="auto">{item.text}</bdi>
                      </p>
                      {citations.length > 1 && (
                        <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {t("{0} kaynak", citations.length)}
                        </span>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {citations.map((src, sIdx) => {
                        const isDup = duplicateNames.has(src.fileName);
                        const originLabel = src.origin === "ocr" ? "OCR" : t("Metin katmanı");
                        const activeBtn = isSelectedClaim && preview?.citation.sourceId === src.sourceId && preview?.citation.chunkId === src.chunkId;
                        return (
                          <Button
                            key={`${src.sourceId}-${src.chunkId}-${sIdx}`}
                            type="button"
                            variant={activeBtn ? "default" : "outline"}
                            size="sm"
                            aria-pressed={activeBtn}
                            className="h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-start text-xs"
                            disabled={previewLoading}
                            onClick={event => openCitation(src, event.currentTarget, claimKey)}
                          >
                            <FileSearch className="me-1.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="break-all">
                              <bdi dir="auto">{src.fileName}</bdi>
                              {isDup ? ` (${src.sourceId} · ${src.sha256.slice(0, 8)})` : ""} · {formatLocator(src.locator)} · {originLabel}
                            </span>
                          </Button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-2xl border border-border bg-background/60 p-4 text-sm text-muted-foreground">
              {t("Yüklenen belgelerden doğrulanabilir metin çıkarılamadı.")}
            </p>
          )}

          {uniqueSources.length > 0 && (
            <section className="rounded-2xl border border-border bg-background/40 p-4" aria-labelledby="local-evidence-inspector-title">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="local-evidence-inspector-title" className="text-sm font-semibold">
                  {t("Kanıt inceleyici")}
                </h3>
                {uniqueSources.length > 1 && (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Dosyaya göre filtrele")}>
                    <Button
                      type="button"
                      size="sm"
                      variant={selectedSourceFilter === "all" ? "default" : "outline"}
                      aria-pressed={selectedSourceFilter === "all"}
                      onClick={() => setSelectedSourceFilter("all")}
                    >
                      {t("Tümü")} ({uniqueSources.length})
                    </Button>
                    {uniqueSources.map(group => {
                      const isDup = duplicateNames.has(group.fileName);
                      const label = isDup ? `${group.fileName} (${group.sourceId} · ${group.sha256.slice(0, 8)})` : group.fileName;
                      return (
                        <Button
                          key={group.sourceId}
                          type="button"
                          size="sm"
                          variant={selectedSourceFilter === group.sourceId ? "default" : "outline"}
                          aria-pressed={selectedSourceFilter === group.sourceId}
                          className="max-w-full whitespace-normal text-start"
                          onClick={() => setSelectedSourceFilter(group.sourceId)}
                        >
                          <bdi dir="auto">{label}</bdi>
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>
              <ul className="mt-3 space-y-2.5" aria-label={t("Dosyaya göre kanıt konumları")}>
                {filteredSourceGroups.map(group => (
                  <li key={group.sourceId} className="rounded-xl border border-border/70 bg-card p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-foreground break-all">
                        <bdi dir="auto">{group.fileName}</bdi>
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {group.sourceId} · {group.sha256.slice(0, 8)}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {group.items.map(slice => (
                        <Button
                          key={slice.chunkId}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-auto min-h-8 whitespace-normal py-1 text-start text-xs"
                          disabled={previewLoading}
                          onClick={event => openCitation(
                            {
                              sourceId: slice.sourceId,
                              fileName: slice.fileName,
                              sha256: slice.sha256,
                              chunkId: slice.chunkId,
                              locator: slice.locator,
                              origin: slice.origin,
                            },
                            event.currentTarget,
                          )}
                        >
                          {formatLocator(slice.locator)} · {slice.origin === "ocr" ? "OCR" : t("Metin katmanı")}
                        </Button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {artifact.conflicts.length > 0 && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4" aria-labelledby="local-summary-conflicts-title">
              <h3 id="local-summary-conflicts-title" className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-200">
                <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t("Kaynaklar arası çelişkiler")}
              </h3>
              <ul className="mt-3 space-y-3 text-xs leading-5">
                {artifact.conflicts.map(conflict => {
                  const entries = conflict.entries?.length
                    ? conflict.entries
                    : conflict.sources.map((source, idx) => ({ value: conflict.values[idx] ?? "", source }));
                  return (
                    <li key={conflict.kind} className="space-y-2">
                      <p className="font-medium text-foreground">
                        {conflict.kind === "currency-mismatch" ? t("Farklı para birimleri") : t("Farklı dönem veya tarihler")}:{" "}
                        <bdi dir="auto">{conflict.values.join(" · ")}</bdi>
                      </p>
                      <p className="text-muted-foreground">{t(conflict.note)}</p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {entries.map((entry, sIdx) => {
                          const src = entry.source;
                          const isDup = duplicateNames.has(src.fileName);
                          return (
                            <div key={`${conflict.kind}-${src.sourceId}-${sIdx}`} className="flex flex-col justify-between gap-2 rounded-xl border border-border/70 bg-background/80 p-3">
                              <div>
                                {entry.value && <p className="font-semibold text-foreground"><bdi dir="auto">{entry.value}</bdi></p>}
                                <p className="mt-0.5 text-[11px] text-muted-foreground break-all">
                                  <bdi dir="auto">{src.fileName}</bdi>{isDup ? ` (${src.sourceId} · ${src.sha256.slice(0, 8)})` : ""} · {formatLocator(src.locator)}
                                </p>
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-auto min-h-8 w-fit max-w-full whitespace-normal py-1 text-start text-xs"
                                disabled={previewLoading}
                                onClick={event => openCitation(src, event.currentTarget)}
                              >
                                <FileSearch className="me-1.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                {t("Kaynağı incele")}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {artifact.omittedSources.length > 0 && (
            <div className="rounded-2xl border border-border bg-background/40 p-4" aria-labelledby="local-summary-omitted-title">
              <h3 id="local-summary-omitted-title" className="text-sm font-semibold">
                {t("Okunamayan veya kapsam dışı kaynaklar")}
              </h3>
              <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                {artifact.omittedSources.map(item => (
                  <li key={item.sourceId}>
                    <span className="font-medium text-foreground"><bdi dir="auto">{item.fileName}</bdi></span> ({item.sourceId}) — {t(item.reason)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{t("Motor: {0}", artifact.engine)}</span>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={exportMarkdown}>
                <Download className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                {t("Yerel özeti indir (.md)")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => runSummary(true)} disabled={running}>
                <RotateCcw className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                {t("Özeti yenile")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="local-source-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-border bg-card p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 id="local-source-dialog-title" className="break-all text-lg font-semibold">
                  <bdi dir="auto">{preview.data.fileName}</bdi> — {formatLocator(preview.data.locator)}
                </h3>
                <p className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">
                  {preview.data.sourceId} · SHA-256: {preview.data.sha256.slice(0, 16)}…
                </p>
              </div>
              <Button ref={closeButtonRef} type="button" variant="outline" size="sm" onClick={closePreview} aria-label={t("Kapat")}>
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            {preview.data.imageDataUrl && (
              <div className="relative mt-4 overflow-hidden rounded-2xl border border-border bg-background">
                <img src={preview.data.imageDataUrl} alt={preview.data.fileName} className="block h-auto w-full" />
                {preview.citation.bbox && (
                  <div
                    data-testid="local-ocr-bbox-highlight"
                    aria-hidden="true"
                    className="pointer-events-none absolute rounded border-2 border-primary bg-primary/15"
                    style={{
                      left: `${preview.citation.bbox.x * 100}%`,
                      top: `${preview.citation.bbox.y * 100}%`,
                      width: `${preview.citation.bbox.width * 100}%`,
                      height: `${preview.citation.bbox.height * 100}%`,
                    }}
                  />
                )}
              </div>
            )}

            <div className="mt-4 rounded-2xl border border-border bg-background/70 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("Okunan kaynak metni")}
              </p>
              <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-sm leading-6 text-foreground">
                <bdi dir="auto">
                  {(() => {
                    const range = preview.citation.textRange;
                    const text = preview.data.text;
                    if (!range || !Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 0 || range.end <= range.start || range.end > text.length) {
                      return text;
                    }
                    return (
                      <>
                        {text.slice(0, range.start)}
                        <mark data-testid="local-text-range-highlight" className="rounded bg-amber-300/60 px-0.5 text-foreground dark:bg-amber-400/35">
                          {text.slice(range.start, range.end)}
                        </mark>
                        {text.slice(range.end)}
                      </>
                    );
                  })()}
                </bdi>
              </pre>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
