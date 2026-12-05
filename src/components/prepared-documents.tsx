import { useMemo, useState } from "react";
import { ChevronDown, FileCheck2, Files, HardDrive, Layers, Search, TriangleAlert, Type } from "lucide-react";
import type { DocumentCategory, Report } from "../../functions/src/contracts";
import { formatFileSize } from "../features/files/file-rules";
import { createSourceSearch } from "../features/reports/source-search";
import { localeTag, t, useLocale } from "../i18n/runtime";

interface PreparedDocumentsProps {
  report: Report;
}

// Hazırlanan belgelerin kapsamını ve uyarılarını gösterir, çoklu belgede kategori filtresi ve arama sunar.
export function PreparedDocuments({ report }: PreparedDocumentsProps) {
  useLocale();
  const locale = localeTag();
  const number = (value: number) => value.toLocaleString(locale);
  const [selectedCategory, setSelectedCategory] = useState<"all" | DocumentCategory>("all");
  const [query, setQuery] = useState("");
  const categories = useMemo(() => {
    const present = new Set<DocumentCategory>();
    for (const source of report.sources) present.add(source.category);
    return [...present];
  }, [report.sources]);

  const warningCount = useMemo(
    () => report.sources.reduce((sum, source) => sum + source.warnings.length, 0),
    [report.sources],
  );

  const search = createSourceSearch(query, locale);
  const visibleSources = report.sources.filter(source =>
    (selectedCategory === "all" || source.category === selectedCategory)
    && (search.includes(source.name) || search.includes(source.detectedMime)));

  return <section className="surface mt-6 overflow-hidden rounded-3xl border border-border bg-card" aria-labelledby="prepared-sources-title">
    <div className="p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/5 text-primary dark:bg-secondary/10 dark:text-secondary"><FileCheck2 className="h-5 w-5" aria-hidden="true" /></span>
        <div>
          <h2 id="prepared-sources-title" className="font-semibold tracking-tight">{t("Belgelerin içeriği ayrıştırıldı")}</h2>
          <p className="mt-1 text-xs leading-6 text-muted-foreground">{t("Belge kapsamını ve okuma notlarını inceleyin. Ayrıntılı dosya bilgileri aşağıda korunur.")}</p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border/60 pt-4 text-sm sm:grid-cols-4">
        <div><dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><Files className="h-3.5 w-3.5" aria-hidden="true" />{t("Hazırlanan belge")}</dt><dd className="mt-1.5 text-xl font-semibold tabular-nums">{number(report.fileCount)}</dd></div>
        <div><dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><HardDrive className="h-3.5 w-3.5" aria-hidden="true" />{t("Toplam kaynak boyutu")}</dt><dd className="mt-1.5 text-xl font-semibold tabular-nums">{formatFileSize(report.totalBytes)}</dd></div>
        <div><dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><Layers className="h-3.5 w-3.5" aria-hidden="true" />{t("İçerik parçası")}</dt><dd className="mt-1.5 text-xl font-semibold tabular-nums">{number(report.totalChunks)}</dd></div>
        <div><dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><Type className="h-3.5 w-3.5" aria-hidden="true" />{t("Ayrıştırılan karakter")}</dt><dd className="mt-1.5 text-xl font-semibold tabular-nums">{number(report.totalCharacters)}</dd></div>
      </dl>

      {warningCount > 0 && (
        <p className="mt-4 inline-flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t("{0} okuma notu incelenebilir", warningCount)}
        </p>
      )}

      {report.sources.length > 1 && (
        <div className="print:hidden mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("Belge türüne göre filtrele")}>
            <button type="button" aria-pressed={selectedCategory === "all"} onClick={() => setSelectedCategory("all")}
              className={`min-h-8 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selectedCategory === "all" ? "border-primary/40 bg-primary/10 text-primary dark:border-secondary/40 dark:bg-secondary/10 dark:text-secondary" : "border-border bg-background text-muted-foreground hover:text-foreground"}`}>
              {t("Tümü")} ({number(report.sources.length)})
            </button>
            {categories.map(category => (
              <button key={category} type="button" aria-pressed={selectedCategory === category} onClick={() => setSelectedCategory(category)}
                className={`min-h-8 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selectedCategory === category ? "border-primary/40 bg-primary/10 text-primary dark:border-secondary/40 dark:bg-secondary/10 dark:text-secondary" : "border-border bg-background text-muted-foreground hover:text-foreground"}`}>
                {t(category)}
              </button>
            ))}
          </div>
          <label className="relative min-w-[12rem] flex-1 sm:max-w-xs">
            <span className="sr-only">{t("Hazırlanan belgelerde ara")}</span>
            <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t("Belge adı ara")}
              className="min-h-9 w-full rounded-xl border border-border bg-background py-1.5 ps-8 pe-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:focus:border-secondary dark:focus:ring-secondary/20" />
          </label>
        </div>
      )}
    </div>

    <ul className="divide-y divide-border/60 border-t border-border/60" aria-label={t("Hazırlanan belgeler")}>
      {visibleSources.length > 0 ? visibleSources.map(source => <li key={source.id} className="px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-2"><p className="min-w-0 break-all text-sm font-medium"><bdi dir="auto">{source.name}</bdi></p><span className="text-xs text-muted-foreground">{t(source.category)} · {formatFileSize(source.size)}</span></div>
        {(source.metadata.pages || source.metadata.sheets || source.metadata.slides || source.metadata.width && source.metadata.height) ? <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {[
            source.metadata.pages ? t("{0} sayfa", source.metadata.pages) : "",
            source.metadata.sheets ? t("{0} çalışma sayfası", source.metadata.sheets) : "",
            source.metadata.slides ? t("{0} slayt", source.metadata.slides) : "",
            source.metadata.width && source.metadata.height ? t("{0}×{1}px", source.metadata.width, source.metadata.height) : "",
          ].filter(Boolean).join(" · ")}
        </p> : null}
        {source.warnings.length > 0 && <ul className="mt-2 list-disc space-y-1 ps-4 text-xs leading-6 text-amber-800 dark:text-amber-300" aria-label={t("Okuma notları")}>{source.warnings.map((warning, index) => <li key={index}>{t(warning)}</li>)}</ul>}
      </li>) : <li className="px-5 py-6 text-center text-xs text-muted-foreground sm:px-6">{t("Seçili filtreyle eşleşen belge yok.")}</li>}
    </ul>
    <details className="group border-t border-border/60">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-b-3xl px-5 py-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-6 [&::-webkit-details-marker]:hidden">{t("Teknik ayrıntılar")}<ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" /></summary>
      <div className="space-y-5 border-t border-border/60 p-5 sm:p-6">
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/50 p-4 text-xs"><div><dt className="text-muted-foreground">{t("İçerik parçası")}</dt><dd className="mt-1 font-semibold tabular-nums">{number(report.totalChunks)}</dd></div><div><dt className="text-muted-foreground">{t("Ayrıştırılan karakter")}</dt><dd className="mt-1 font-semibold tabular-nums">{number(report.totalCharacters)}</dd></div></dl>
        {report.sources.map(source => <div key={source.id} className="min-w-0"><p className="break-all text-xs font-semibold"><bdi dir="auto">{source.name}</bdi></p><dl className="mt-2 grid gap-x-5 gap-y-2 text-xs sm:grid-cols-4">
          <div className="min-w-0"><dt className="text-muted-foreground">{t("İçerik türü")}</dt><dd className="mt-1 break-all"><bdi dir="auto">{source.detectedMime}</bdi></dd></div>
          <div><dt className="text-muted-foreground">{t("İçerik parçası")}</dt><dd className="mt-1 tabular-nums">{number(source.chunkCount)}</dd></div>
          <div><dt className="text-muted-foreground">{t("Ayrıştırılan karakter")}</dt><dd className="mt-1 tabular-nums">{number(source.characterCount)}</dd></div>
          <div className="min-w-0"><dt className="text-muted-foreground">SHA-256</dt><dd className="mt-1 font-mono text-[11px] text-muted-foreground" title={source.sha256}>{source.sha256.slice(0, 12)}…</dd></div>
        </dl></div>)}
        <p className="text-xs leading-6 text-muted-foreground">{t("Dosya imzası, içerik türü ve güvenli ayrıştırma sınırları backend tarafından doğrulandı.")}</p>
      </div>
    </details>
  </section>;
}
