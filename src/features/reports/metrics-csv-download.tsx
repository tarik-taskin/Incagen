import { useState } from "react";
import { Check, Download } from "lucide-react";
import type { AiResult } from "../../../functions/src/analysis/result-contract";
import { Button } from "../../components/ui/button";
import { t } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { createMetricsCsv } from "./metrics-csv";
import type { ReportSource } from "./source-dialog";

export type MetricsCsvAction = { fileName: string; canDownload?: () => boolean };

// Rapor zaten açıkken yerel CSV oluşturur. Gerçek raporda etkin oturum tıklama anında kontrol edilir.
export function MetricsCsvDownload({ metrics, sources, fileName, canDownload, inline = false }: MetricsCsvAction & {
  metrics: AiResult["metrics"];
  sources: ReportSource[];
  inline?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  if (metrics.length === 0) return null;

  function download() {
    try {
      if (canDownload && !canDownload()) throw new Error("Report session changed.");
      const csv = createMetricsCsv(metrics, sources);
      downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), fileName);
      setFailed(false);
      setDownloaded(true);
    } catch {
      setDownloaded(false);
      setFailed(true);
    }
  }

  return <div className={inline ? "flex flex-wrap items-center gap-2" : "mb-4 flex flex-wrap items-center justify-end gap-3"}>
    {failed && <p role="alert" className="text-sm text-destructive">{t("CSV hazırlanamadı. Raporu yeniden açıp deneyin.")}</p>}
    {downloaded && !failed && <span role="status" className="sr-only">{t("Hesap CSV’si indirildi.")}</span>}
    <Button type="button" variant="outline" className="min-h-11 gap-2 whitespace-normal text-start" onClick={download}>
      {downloaded && !failed ? <Check className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" /> : <Download className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {t("Hesapları CSV olarak indir")}
    </Button>
  </div>;
}
