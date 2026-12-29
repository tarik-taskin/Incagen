import { useState } from "react";
import { localeTag, t, useLocale } from "../../i18n/runtime";
import { ArrowDown, ArrowUp, File, FileSpreadsheet, FileText, Image, Presentation, RotateCcw, Trash2, X } from "lucide-react";
import { LIMITS } from "../../../functions/src/contracts";
import { Button } from "../ui/button";
import { formatFileSize, getFileExtension, isTabularAnalysisCandidate, type FileCategory, type PreparedFile } from "../../features/files/file-rules";
import { buildLocalIntakePreview, type LocalIntakePreview } from "../../features/files/local-intake-preview";
import type { DelimiterCandidate } from "../../features/files/delimiter-inspector";
import type { SupportedEncoding } from "../../features/files/encoding-preview";
import { computeFileSizeShares, type CartMoveDirection } from "../../features/files/upload-cart";
import { groupImportItems } from "../../features/files/import-semantics";
import { summarizeIntakeCart } from "../../features/files/task48-guided-flow";
import type { DuplicateContentWarning } from "../../hooks/use-file-selection";

interface SelectedFileListProps {
  files: PreparedFile[];
  limit: number;
  onClear: () => void;
  onRemove: (id: string) => void;
  canUndoRemoval?: boolean;
  onUndoRemoval?: () => void;
  onReorder?: (fromIndex: number, direction: CartMoveDirection) => void;
  duplicateWarnings?: readonly DuplicateContentWarning[];
}

const categoryIconMap = {
  Tablo: FileSpreadsheet,
  Belge: FileText,
  Sunum: Presentation,
  Veri: File,
  Görsel: Image,
} satisfies Record<FileCategory, typeof File>;

// Seçili CSV/TSV dosyası için yükleme öncesi yerel kodlama, ayraç ve blok önizlemesini açılır alanda sunar.
function LocalDelimitedPreview({ file }: { file: File }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<LocalIntakePreview | null>(null);
  const [encoding, setEncoding] = useState<SupportedEncoding | undefined>(undefined);
  const [delimiter, setDelimiter] = useState<DelimiterCandidate | undefined>(undefined);
  const [error, setError] = useState(false);

  // Önizlemeyi yalnız kullanıcı açtığında veya ayar değiştirdiğinde yerel ilk 32 KiB üzerinde üretir.
  async function load(nextEncoding?: SupportedEncoding, nextDelimiter?: DelimiterCandidate) {
    setError(false);
    try {
      const result = await buildLocalIntakePreview(file, { encoding: nextEncoding, delimiter: nextDelimiter });
      setPreview(result);
    } catch {
      setError(true);
    }
  }

  return (
    <details
      className="mt-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground"
      onToggle={event => {
        const isOpen = event.currentTarget.open;
        setOpen(isOpen);
        if (isOpen && !preview && !error) {
          void load(encoding, delimiter);
        }
      }}
    >
      <summary className="cursor-pointer font-medium text-foreground">{t("Yerel okuma önizlemesi")}</summary>
      {open && (
        <div className="mt-2 space-y-2 pb-1">
          {error && <p role="alert" className="text-destructive">{t("Yerel önizleme okunamadı.")}</p>}
          {preview && (
            <>
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <label className="inline-flex items-center gap-1.5">
                  <span>{t("Kodlama")}</span>
                  <select
                    aria-label={t("{0} kodlama", file.name)}
                    className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
                    value={encoding ?? preview.encodingUsed}
                    onChange={e => {
                      const next = e.target.value as SupportedEncoding;
                      setEncoding(next);
                      void load(next, delimiter);
                    }}
                  >
                    <option value="utf-8">UTF-8</option>
                    <option value="windows-1254">Windows-1254</option>
                    <option value="latin-1">Latin-1</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span>{t("Ayraç")}</span>
                  <select
                    aria-label={t("{0} ayraç", file.name)}
                    className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
                    value={delimiter ?? preview.selectedDelimiter}
                    onChange={e => {
                      const next = e.target.value as DelimiterCandidate;
                      setDelimiter(next);
                      void load(encoding, next);
                    }}
                  >
                    <option value=",">{t("Virgül (,)")}</option>
                    <option value=";">{t("Noktalı virgül (;)")}</option>
                    <option value={"\t"}>{t("Sekme")}</option>
                    <option value="|">{t("Dikey çizgi (|)")}</option>
                  </select>
                </label>
                <span>{t("Satır")}: {preview.rowCount}</span>
                <span>{t("Sütun")}: {preview.columnCount}</span>
                <span>{t("Blok")}: {preview.blockCount}</span>
                {!preview.validUtf8 && <span className="font-medium text-amber-800 dark:text-amber-200">{t("UTF-8 dışı bayt")}</span>}
                {preview.requiresManualDelimiter && <span className="font-medium text-amber-800 dark:text-amber-200">{t("Ayraç belirsiz")}</span>}
                {preview.unclosedQuote && <span className="font-medium text-amber-800 dark:text-amber-200">{t("Kapanmamış tırnak")}</span>}
                {preview.lineEndings.mixed && <span>{t("Karışık satır sonu")}</span>}
              </div>
              {preview.sampleRows.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border/50 bg-background">
                  <table className="min-w-full border-collapse text-[11px]">
                    <tbody>
                      {preview.sampleRows.map((row, rowIdx) => (
                        <tr key={rowIdx} className="border-b border-border/40 last:border-b-0">
                          {row.map((cell, colIdx) => (
                            <td key={colIdx} className="max-w-[140px] truncate px-2 py-1 text-foreground">
                              <bdi dir="auto">{cell}</bdi>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </details>
  );
}

// Seçilen dosyaları kategori, boyut payı, sıralama, geri alma ve kaldırma kontrolleriyle kullanıcıya özetler.
export function SelectedFileList({
  files,
  limit,
  onClear,
  onRemove,
  canUndoRemoval = false,
  onUndoRemoval,
  onReorder,
  duplicateWarnings = [],
}: SelectedFileListProps) {
  useLocale();
  const [filterMode, setFilterMode] = useState<"all" | "tabular">("all");
  const [nameFilter, setNameFilter] = useState("");
  const [sortAsc, setSortAsc] = useState(false);
  if (files.length === 0 && !canUndoRemoval) return null;
  const cartSummary = summarizeIntakeCart(
    files.map(({ id, file }) => ({
      id,
      fileName: file.name,
      sizeBytes: file.size,
      accepted: true,
      tabularCandidate: isTabularAnalysisCandidate(file),
    })),
  );
  const sizeShares = computeFileSizeShares(
    files.map(({ id, file }) => ({ id, name: file.name, size: file.size, sha256: "", ext: "" })),
    LIMITS.totalBytes,
  );
  const shareById = new Map(sizeShares.map(item => [item.id, item.shareOfLimit]));
  const totalBytes = cartSummary.acceptedBytes;
  const tabularCount = cartSummary.tabularCount;
  const docOnlyCount = cartSummary.documentOnlyCount;
  // E1: Tablo/belge ikiliği kalmadığında etkin filtre kendiliğinden "all" kapsamına döner; gizli dosya kalmaz.
  const activeFilterMode: "all" | "tabular" = filterMode === "tabular" && tabularCount > 0 && docOnlyCount > 0 ? "tabular" : "all";
  const query = nameFilter.trim().toLocaleLowerCase("tr");
  const baseShownFiles = activeFilterMode === "tabular" ? files.filter(item => isTabularAnalysisCandidate(item.file)) : files;
  const filteredByName = query ? baseShownFiles.filter(item => item.file.name.toLocaleLowerCase("tr").includes(query)) : baseShownFiles;
  const shownFiles = sortAsc
    ? [...filteredByName].sort((a, b) => a.file.name.localeCompare(b.file.name, "tr") || files.indexOf(a) - files.indexOf(b))
    : filteredByName;
  const hiddenCount = Math.max(0, files.length - shownFiles.length);
  const shownBytes = shownFiles.reduce((sum, item) => sum + item.file.size, 0);
  const pct = new Intl.NumberFormat(localeTag(), { style: "percent", maximumFractionDigits: 0 });
  const duplicateIds = new Set(duplicateWarnings.flatMap(item => item.ids));
  const importBuckets = groupImportItems(
    files.map(({ id, file }) => ({ id, name: file.name, requiresDecision: duplicateIds.has(id) })),
  );

  return (
    <section className="rounded-3xl border border-border/70 bg-card/75 shadow-sm" aria-labelledby="selected-files-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-4 sm:px-6">
        <div>
          <h2 id="selected-files-title" className="font-semibold">{t("Seçilen dosyalar")}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span>{t("{0}/{1} dosya seçildi", files.length, limit)}</span>
            {files.length > 0 && <span className="tabular-nums">· {formatFileSize(totalBytes)}</span>}
            {hiddenCount > 0 && (
              <button
                type="button"
                data-testid="file-filter-hidden-reset"
                onClick={() => { setFilterMode("all"); setNameFilter(""); }}
                className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 underline-offset-2 hover:underline dark:text-amber-100"
              >
                {t("Filtreler")}: {shownFiles.length}/{files.length} ({formatFileSize(shownBytes)})
              </button>
            )}
          </p>
          {files.length > 0 && (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {t("Hazır: {0}", importBuckets.ready.length)} · {t("Müdahale: {0}", importBuckets.interventionCount)}
              {docOnlyCount > 0 && ` · ${t("Tablo analizi adayı")}: ${tabularCount} · ${t("Yalnız belge hazırlığı")}: ${docOnlyCount}`}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tabularCount > 0 && docOnlyCount > 0 && (
            <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-[11px]" role="group" aria-label={t("Filtreler")}>
              <button
                type="button"
                aria-pressed={activeFilterMode === "all"}
                data-testid="file-filter-all"
                onClick={() => setFilterMode("all")}
                className={`rounded-md px-2 py-1 font-medium transition-colors ${activeFilterMode === "all" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {t("Tüm durumlar")} ({files.length})
              </button>
              <button
                type="button"
                aria-pressed={activeFilterMode === "tabular"}
                data-testid="file-filter-tabular"
                onClick={() => setFilterMode("tabular")}
                className={`rounded-md px-2 py-1 font-medium transition-colors ${activeFilterMode === "tabular" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {t("Tablo analizi adayı")} ({tabularCount})
              </button>
            </div>
          )}
          {files.length > 1 && (
            <button
              type="button"
              aria-pressed={sortAsc}
              data-testid="file-sort-toggle"
              onClick={() => setSortAsc(v => !v)}
              className="rounded-lg border border-border bg-muted/40 px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground"
            >
              A–Z
            </button>
          )}
          {files.length > 2 && (
            <input
              type="search"
              aria-label={t("Filtreler")}
              data-testid="file-name-filter"
              placeholder="…"
              value={nameFilter}
              onChange={e => setNameFilter(e.target.value)}
              className="h-8 w-28 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
            />
          )}
          {canUndoRemoval && onUndoRemoval && (
            <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 px-3" onClick={onUndoRemoval}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {t("Son kaldırılanı geri al")}
            </Button>
          )}
          {files.length > 0 && (
            <Button type="button" variant="ghost" className="h-9 gap-2 px-3 text-muted-foreground hover:text-foreground" onClick={onClear}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t("Tümünü temizle")}
            </Button>
          )}
        </div>
      </div>

      {duplicateWarnings.length > 0 && (
        <div role="status" className="border-b border-amber-500/25 bg-amber-500/5 px-5 py-2.5 text-xs text-amber-900 dark:text-amber-100 sm:px-6">
          {duplicateWarnings.map(warn => (
            <p key={warn.sha256}>
              {t("Aynı içeriğe sahip farklı adlı dosyalar algılandı: {0}", warn.names.join(", "))}
            </p>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <ul className="divide-y divide-border/70" aria-label={t("Seçilen dosyalar")}>
          {shownFiles.map(({ id, file, category }) => {
            const index = files.findIndex(item => item.id === id);
            const CategoryIcon = categoryIconMap[category];
            const tabularCandidate = isTabularAnalysisCandidate(file);
            const ext = getFileExtension(file.name);
            const showLocalPreview = ext === "csv" || ext === "tsv";
            return (
              <li key={id} className="px-5 py-4 sm:px-6">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/50 px-1 text-[11px] font-semibold tabular-nums text-muted-foreground" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary dark:bg-secondary/10 dark:text-secondary">
                    <CategoryIcon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={file.name}><bdi>{file.name}</bdi></p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span>{t(category)} · {formatFileSize(file.size)} ({pct.format(shareById.get(id) ?? 0)})</span>
                      <span className={tabularCandidate ? "rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary dark:bg-secondary/15 dark:text-secondary" : "rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"}>
                        {tabularCandidate ? t("Tablo analizi adayı") : t("Yalnız belge hazırlığı")}
                      </span>
                      {duplicateIds.has(id) && (
                        <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 dark:text-amber-100">
                          {t("Aynı içerik")}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {onReorder && files.length > 1 && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
                          disabled={index === 0}
                          aria-label={t("{0} dosyasını yukarı taşı", file.name)}
                          onClick={() => onReorder(index, "up")}
                        >
                          <ArrowUp className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
                          disabled={index === files.length - 1}
                          aria-label={t("{0} dosyasını aşağı taşı", file.name)}
                          onClick={() => onReorder(index, "down")}
                        >
                          <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="shrink-0 rounded-xl text-muted-foreground hover:text-foreground"
                      aria-label={t("{0} dosyasını kaldır", file.name)}
                      onClick={() => onRemove(id)}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {showLocalPreview && <LocalDelimitedPreview file={file} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
