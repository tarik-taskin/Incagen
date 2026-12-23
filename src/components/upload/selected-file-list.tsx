import { localeTag, t, useLocale } from "../../i18n/runtime";
import { File, FileSpreadsheet, FileText, Image, Presentation, Trash2, X } from "lucide-react";
import { LIMITS } from "../../../functions/src/contracts";
import { Button } from "../ui/button";
import { formatFileSize, isTabularAnalysisCandidate, type FileCategory, type PreparedFile } from "../../features/files/file-rules";
import { computeFileSizeShares } from "../../features/files/upload-cart";
import { suggestDelimitedFormat } from "../../features/files/file-intake-diagnostics";

interface SelectedFileListProps {
  files: PreparedFile[];
  limit: number;
  onClear: () => void;
  onRemove: (id: string) => void;
}

const categoryIconMap = {
  Tablo: FileSpreadsheet,
  Belge: FileText,
  Sunum: Presentation,
  Veri: File,
  Görsel: Image,
} satisfies Record<FileCategory, typeof File>;

// Seçilen dosyaları kategori, boyut ve kaldırma kontrolleriyle kullanıcıya özetler.
export function SelectedFileList({ files, limit, onClear, onRemove }: SelectedFileListProps) {
  useLocale();
  if (files.length === 0) return null;
  const sizeShares = computeFileSizeShares(
    files.map(({ id, file }) => ({ id, name: file.name, size: file.size, sha256: "", ext: "" })),
    LIMITS.totalBytes,
  );
  const shareById = new Map(sizeShares.map(item => [item.id, item.shareOfLimit]));
  const pct = new Intl.NumberFormat(localeTag(), { style: "percent", maximumFractionDigits: 0 });

  return (
    <section className="rounded-3xl border border-border/70 bg-card/75 shadow-sm" aria-labelledby="selected-files-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-4 sm:px-6">
        <div>
          <h2 id="selected-files-title" className="font-semibold">{t("Seçilen dosyalar")}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{t("{0}/{1} dosya seçildi", files.length, limit)}</p>
        </div>
        <Button type="button" variant="ghost" className="h-9 gap-2 px-3 text-muted-foreground hover:text-foreground" onClick={onClear}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
           {t("Tümünü temizle")} </Button>
      </div>

      <ul className="divide-y divide-border/70" aria-label={t("Seçilen dosyalar")}>
        {files.map(({ id, file, category }) => {
          const CategoryIcon = categoryIconMap[category];
          const tabularCandidate = isTabularAnalysisCandidate(file);
          return (
            <li key={id} className="flex items-center gap-3 px-5 py-4 sm:px-6">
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
                  {!file.name.includes(".") && (() => {
                    const hint = suggestDelimitedFormat(file.name, "");
                    return hint ? <span className="text-[11px] text-muted-foreground">{hint.toUpperCase()}</span> : null;
                  })()}
                </p>
              </div>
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
            </li>
          );
        })}
      </ul>
    </section>
  );
}
