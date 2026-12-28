import { Component, lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { httpsCallable } from "firebase/functions";
import { ArrowRight, Check, Database, Eye, Layers, LoaderCircle, PieChart, RotateCcw, ShieldCheck, Sparkles, TriangleAlert } from "lucide-react";
import type { Analysis } from "../../../functions/src/contracts";
import type { AiJob, AnalysisAccess, AnalysisFailure, AnalysisLimit, AnalysisTable, FullTableAuditResult, TableSelection } from "../../../functions/src/analysis/tabular-contract";
import type { AiArtifact } from "../../../functions/src/analysis/tabular-storage";
import { getLocale, localeTag, t, useLocale } from "../../i18n/runtime";
import { getServices } from "../../lib/firebase";
import { useAuth } from "../../lib/auth-context";
import { WorkspaceContext } from "../../lib/workspace-context";
import { userError } from "../../lib/errors";
import { Button } from "../../components/ui/button";
import { Table } from "../../components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select";
import { PageLoading } from "../../components/page-loading";
import { useDeadlineReached } from "../../hooks/use-deadline-reached";
import { auditTableSample, inspectTableSample } from "./tabular-sample";
import { createAuditFixListCsv, diffFullTableAudits, mergeServerAuditGroups, type AuditFixIssue } from "./audit-fix-list";
import { diffScopeForReuse } from "./scope-reuse";
import { summarizeTablePreviewQuality } from "../files/table-preview-quality";
import { DuplicateAuditControl } from "./duplicate-audit-control";
import { SalesBridgeControl } from "./sales-bridge-control";
import { Wave4ToolsControl } from "./wave4-tools-control";
import { Wave5ToolsControl } from "./wave5-tools-control";
import { Wave6ToolsControl } from "./wave6-tools-control";
import { Wave7ToolsControl } from "./wave7-tools-control";
const LocalAnalysisToolkit = lazy(() => import("./local-analysis-toolkit"));
import { downloadBlob } from "./download-blob";
import {
  analysisResultRequestKey,
  classifyResultLoadError,
  loadAnalysisResult,
  userSessionToken,
  verifyArtifactIdentity,
  type ResultLoadErrorKind,
} from "./analysis-result-loader";

export const SNAPSHOT_WAIT_TIMEOUT_MS = 15_000;
const loadLiveAnalysisReport = () => import("./live-analysis-report");
const LiveAnalysisReport = lazy(loadLiveAnalysisReport);

// Dinamik rapor modülü yeni sürüm sonrası veya geçici ağ hatasında düşerse yeniden analiz başlatmadan toparlanma sunar.
class ReportChunkBoundary extends Component<
  { children: ReactNode; onRetry: () => void },
  { hasError: boolean; reloadRequired: boolean }
> {
  state = { hasError: false, reloadRequired: false };
  static getDerivedStateFromError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    const reloadRequired = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError/i.test(message);
    return { hasError: true, reloadRequired };
  }
  render() {
    if (this.state.hasError) {
      return (
        <section className={panel} data-chunk-error="true">
          <p role="alert" className="text-sm text-destructive">{t("Rapor görünümü yüklenemedi. Yeni analiz başlatmadan tekrar açabilirsiniz.")}</p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={() => {
              if (this.state.reloadRequired && typeof window !== "undefined") {
                window.location.reload();
                return;
              }
              this.setState({ hasError: false, reloadRequired: false });
              this.props.onRetry();
            }}
          >
            {t("Rapor görünümünü yeniden aç")}
          </Button>
        </section>
      );
    }
    return this.props.children;
  }
}
const defaults: TableSelection = { sheet: null, valueColumn: null, groupColumn: null, aggregation: "sum", numberFormat: "plain", unit: "number" };
const panel = "surface rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-7";
const fallbackFailureMessage = "Bu işlemden henüz sonuç alınamadı. Seçiminizi kontrol edip yeniden deneyebilirsiniz.";
const limitMessages: Record<AnalysisLimit, string> = {
  attempts: "Bu çalışma için deneme sınırına ulaşıldı. Kaynaklarınız ve hazırlık özeti korunuyor.",
  "user-day": "Bugünkü analiz haklarınız doldu. Hazırlanan belgeleriniz korunuyor. Kota yenilendiğinde yeniden deneyebilirsiniz.",
  "provider-day": "Analiz servisinin günlük kapasitesi doldu. Hazırlanan belgeleriniz korunuyor. Kapasite yenilendiğinde yeniden deneyebilirsiniz.",
};
const errors: Record<AnalysisFailure, string> = {
  "invalid-data": "Seçilen ölçümde boş, geçersiz veya biçimi uyuşmayan hücreler var. Tabloyu ve sayı biçimini kontrol edin.",
  "invalid-number-format": "Seçilen sayı biçimi bu sütundaki değerlerle uyuşmuyor. Sayı biçimini (1234.56 / 1.234,56 / 1,234.56) değiştirip yeniden deneyin.",
  "currency-precision": "Para birimi seçiminde ikiden fazla ondalık basamaklı hücreler bulundu. Birimi «Sayı» yapın veya belgeyi iki ondalıkla düzenleyin.",
  "invalid-measure": "Seçilen ölçüm sütununda boş, metin veya geçersiz sayısal değerler var. Farklı bir ölçüm alanı seçin ya da «Kayıt sayısı» ile devam edin.",
  "invalid-group": "Seçilen gruplama sütununda boş veya geçersiz değerler var. Başka bir gruplama alanı seçin ya da «Gruplama yok» ile devam edin.",
  "empty-table": "Seçilen tabloda hesaplanabilecek dolu satır bulunamadı. Başka bir tablo veya sayfa seçin.",
  "group-limit": "Seçilen gruplama sütunu en fazla 12 benzersiz grup sınırını aşıyor. Daha az kategori içeren bir alan seçin veya «Gruplama yok» ile devam edin.",
  "row-limit": "Seçilen tablo 5.000 kayıt sınırını aşıyor. Daha küçük bir tablo veya sayfa seçin.",
  "scope-limit": "Bu tablo ilk analiz kapsamını aşıyor. Daha az kayıt veya grup içeren bir tablo seçin.",
  configuration: "Analiz servisine şu anda ulaşılamıyor. Hazırlanan belgeleriniz korunuyor; daha sonra yeniden deneyin.",
  provider: "Özet bu denemede tamamlanamadı. Aynı kapsamla yeniden deneyebilirsiniz.",
  "provider-busy": "Özet servisi şu anda yoğun. Hazırlanan belgeleriniz korunuyor; biraz sonra yeniden deneyin.",
  "provider-rate-limit": "Özet servisi istek sınırına ulaştı. Hazırlanan belgeleriniz korunuyor. Daha sonra yeniden deneyin.",
  validation: "Üretilen sonuç doğrulama kontrolünü geçemedi ve rapor olarak kaydedilmedi. Yeniden deneyebilirsiniz.",
  timeout: "Analiz süresi doldu. Aynı kapsamla yeniden deneyebilirsiniz.",
};

// Sabit hata kodunu kullanıcı dostu yönlendirme metnine çevirir; eski veya bilinmeyen kodlarda genel açıklamayı korur.
function getFailureMessage(code?: string) {
  if (code && Object.prototype.hasOwnProperty.call(errors, code)) return errors[code as AnalysisFailure];
  return fallbackFailureMessage;
}

// Gelişmiş ayrıntılar açılabilir kalır; seçili değer görünür, başlık gerçek label ve hata açıklamasıyla ilişkilidir.
function Field({ id, label, value, onChange, options, placeholder, disabled, invalid, describedBy }: { id: string; label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; placeholder?: string; disabled?: boolean; invalid?: boolean; describedBy?: string }) {
  return <div className="min-w-0"><label htmlFor={id} className="mb-2 block text-xs font-medium">{t(label)}</label><Select value={value} onValueChange={onChange} disabled={disabled}><SelectTrigger id={id} aria-invalid={invalid || undefined} aria-describedby={describedBy} className="h-11"><SelectValue placeholder={placeholder ? t(placeholder) : undefined} /></SelectTrigger><SelectContent>{options.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>;
}

// Sunucu yenilenme zamanını kullanıcının yerel saat diliminde kısa ve okunur biçimde gösterir.
function formatRetryTime(timestamp: number, tag: string) {
  const target = new Date(timestamp);
  const now = new Date();
  const sameDay = target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth() && target.getDate() === now.getDate();
  return new Intl.DateTimeFormat(tag, sameDay
    ? { hour: "2-digit", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(target);
}

// Eski kayıt ve callable yanıtındaki süreyi, tarayıcıda temsil edilebilen bir tarihse kullanır.
function retryDeadline(timestamp?: number) {
  return typeof timestamp === "number" && Number.isFinite(new Date(timestamp).getTime()) && timestamp > 0 ? timestamp : 0;
}

// Aynı adlı farklı belgeleri kaynak sırasıyla ayırt eder; tekil adlarda ve çok sayfalı XLSX'te kısa biçimi korur.
function formatTableLabel(table: AnalysisTable, tables: readonly AnalysisTable[]) {
  const sourceIdsForName: string[] = [];
  for (const item of tables) {
    if (item.fileName === table.fileName && !sourceIdsForName.includes(item.sourceId)) sourceIdsForName.push(item.sourceId);
  }
  const suffix = sourceIdsForName.length > 1 ? ` (${t("Belge {0}", sourceIdsForName.indexOf(table.sourceId) + 1)})` : "";
  return `${table.fileName}${suffix}${table.sheet ? ` · ${table.sheet}` : ""}`;
}

// Tablo değiştiğinde yeni tabloda geçersiz kalan ölçüm veya gruplama sütununu temizler; geçerli ayarları korur.
function reconcileSelectionForTable(current: TableSelection, prevTable: AnalysisTable | undefined, nextTable: AnalysisTable | undefined): TableSelection {
  if (!nextTable) return { ...current, sheet: null, valueColumn: null, groupColumn: null };
  const keepColumn = (index: number | null) => {
    if (index === null || !Number.isInteger(index) || index < 0 || index >= nextTable.columns.length) return null;
    if (prevTable && prevTable.columns[index] !== nextTable.columns[index]) return null;
    return index;
  };
  const nextValue = current.aggregation === "count" ? null : keepColumn(current.valueColumn);
  const rawGroup = keepColumn(current.groupColumn);
  const nextGroup = rawGroup !== null && rawGroup === nextValue ? null : rawGroup;
  return {
    ...current,
    sheet: nextTable.sheet,
    valueColumn: nextValue,
    groupColumn: nextGroup,
    unit: current.aggregation === "count" ? "count" : current.unit === "count" ? "number" : current.unit,
    numberFormat: current.aggregation === "count" ? "plain" : current.numberFormat,
  };
}

// Gönderilen analiz ayarlarının özellikle kayıt sayımında devre dışı kontrollerle birebir tutarlı olmasını sağlar.
function normalizeSelectionForSubmit(selection: TableSelection, sheet: string | null): TableSelection {
  if (selection.aggregation === "count") {
    return { ...selection, sheet, valueColumn: null, unit: "count", numberFormat: "plain" };
  }
  return { ...selection, sheet, unit: selection.unit === "count" ? "number" : selection.unit };
}

// Seçili tablonun hesaplamaya uygun olmama nedenini döndürür; uygunsa null verir.
function getTableUnavailabilityReason(selected: AnalysisTable | undefined, limits: { rows: number }) {
  if (!selected) return null;
  if (selected.unavailableReason === "empty-table") {
    return t("Bu tabloda hesaplanabilecek veri satırı yok. Boş olmayan bir tablo seçin.");
  }
  if (selected.unavailableReason === "unreadable-table" || selected.unavailableReason === "inconsistent-columns" || selected.columns.length === 0) {
    return t("Bu tablonun sütun yapısı tutarsız veya okunamadı. Başka bir tablo seçin veya belgeyi düzenleyip yeniden yükleyin.");
  }
  if (selected.rows === 0 || selected.nonEmptyRows === 0) {
    return t("Bu tabloda hesaplanabilecek veri satırı yok. Boş olmayan bir tablo seçin.");
  }
  if (selected.unavailableReason === "row-limit" || selected.rows > limits.rows) {
    return t("Bu tablo kayıt sınırını aşıyor ({0}/{1}).", selected.rows, limits.rows);
  }
  return null;
}

// Seçili tablo ve alan ayarlarını tek bakışta anlaşılır kılan özet satırları üretir.
function getScopeSummary(selected: AnalysisTable | undefined, tables: readonly AnalysisTable[], selection: TableSelection) {
  if (!selected) return null;
  const aggLabel = selection.aggregation === "count" ? t("Kayıt sayısı") : selection.aggregation === "mean" ? t("Ortalama") : t("Toplam");
  const measureLabel = selection.aggregation === "count"
    ? t("Dolu satırlar")
    : selection.valueColumn !== null ? (selected.columns[selection.valueColumn] ?? t("Alan seçilmedi")) : t("Alan seçilmedi");
  const groupLabel = selection.groupColumn !== null
    ? (selected.columns[selection.groupColumn] ?? t("Gruplama yok"))
    : t("Gruplama yok");
  const unitLabel = selection.aggregation === "count" ? t("kayıt", 2) : (selection.unit === "number" ? t("Sayı") : selection.unit === "percent" ? "%" : selection.unit);
  const formatLabel = selection.numberFormat === "tr" ? "1.234,56" : selection.numberFormat === "en" ? "1,234.56" : "1234.56";
  return {
    source: formatTableLabel(selected, tables),
    operation: `${aggLabel}: ${measureLabel}`,
    group: groupLabel,
    format: selection.aggregation === "count" ? unitLabel : `${formatLabel} (${unitLabel})`,
  };
}

// Sunucudan dönen tablo/biçim/alan hata kodunu ilgili form alanıyla eşleştirir.
function getServerErrorField(code?: string): "table" | "measure" | "group" | "numberFormat" | "unit" | null {
  if (code === "invalid-number-format") return "numberFormat";
  if (code === "currency-precision") return "unit";
  if (code === "invalid-measure" || code === "invalid-data") return "measure";
  if (code === "invalid-group" || code === "group-limit") return "group";
  if (code === "empty-table" || code === "row-limit" || code === "scope-limit") return "table";
  return null;
}

// Seçim eksik veya geçersiz olduğunda ilgili alanla eşleştirilmiş yerelleştirilmiş yönlendirme döndürür.
function getValidationIssue(selected: AnalysisTable | undefined, selection: TableSelection, limits: { rows: number }): { field: "table" | "measure" | "group"; message: string } | null {
  if (!selected) return { field: "table", message: t("Devam etmek için bir tablo seçin.") };
  const tableIssue = getTableUnavailabilityReason(selected, limits);
  if (tableIssue) return { field: "table", message: tableIssue };
  if (selection.aggregation !== "count" && (selection.valueColumn === null || !Number.isInteger(selection.valueColumn) || selection.valueColumn < 0 || selection.valueColumn >= selected.columns.length)) {
    return { field: "measure", message: t("Hesaplanacak ölçüm alanını seçin.") };
  }
  if (selection.groupColumn !== null && (!Number.isInteger(selection.groupColumn) || selection.groupColumn < 0 || selection.groupColumn >= selected.columns.length)) {
    return { field: "group", message: t("Gruplama alanını yeniden seçin.") };
  }
  if (selection.valueColumn !== null && selection.valueColumn === selection.groupColumn) {
    return { field: "group", message: t("Ölçüm ve gruplama için farklı alanlar seçin.") };
  }
  return null;
}

const sampleIssueLabels = {
  measure: "Ölçüm değeri eksik veya geçersiz.",
  format: "Ölçüm seçilen sayı biçimine uymuyor.",
  range: "Ölçüm desteklenen sayı aralığını aşıyor.",
  precision: "Ölçüm para birimi için ikiden fazla ondalık basamak içeriyor.",
  group: "Gruplama değeri eksik veya geçersiz.",
};

// Örnekten görülen sorunları konumuyla gösterir. Uyarı, gönderimi veya sunucu erişimini değiştirmez.
function SampleIssues({ table, selection }: { table: AnalysisTable; selection: TableSelection }) {
  const issues = inspectTableSample(table, selection);
  if (!issues.length) return null;
  const number = new Intl.NumberFormat(localeTag(), { useGrouping: false });
  const location = t(table.sampleRowNumbering === "file-line" ? "Dosya satırı" : "Kayıt sırası");
  return <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm" role="status">
    <p className="flex items-start gap-2 font-medium"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />{t("Örnek satırlarda kontrol edilmesi gereken değerler var.")}</p>
    <ul className="mt-2 space-y-1 text-xs leading-6 text-muted-foreground">
      {issues.map(({ code, row }) => <li key={code}><strong className="font-medium text-foreground">{location} {number.format(row)} · </strong>{t(sampleIssueLabels[code])}</li>)}
    </ul>
  </div>;
}

// Sıfır tabanlı sütun indeksini Excel sütun harfine (A, B, ..., Z, AA...) dönüştürür.
function columnLetter(index: number): string {
  let n = index;
  let out = "";
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

// Örnek satırlara göre bir sütunun sayı mı yoksa metin mi ağırlıklı olduğunu belirler.
function inferSampleColumnKind(sampleRows: NonNullable<AnalysisTable["sampleRows"]>, colIdx: number): "number" | "text" | "empty" {
  let numeric = 0;
  let nonEmpty = 0;
  for (const row of sampleRows) {
    const raw = row.values[colIdx];
    if (raw === null || raw === undefined || String(raw).trim() === "") continue;
    nonEmpty += 1;
    if (typeof raw === "number" && Number.isFinite(raw)) numeric += 1;
    else if (typeof raw === "string" && /^-?[\d.,\s]+$/.test(raw.trim()) && /\d/.test(raw)) numeric += 1;
  }
  if (nonEmpty === 0) return "empty";
  return numeric === nonEmpty ? "number" : "text";
}

// Hesaplamadan önce seçili tablonun sütunlarını ve küçük satır örneğini gösterir; Python veya model çağrısı başlatmaz.
function TablePreview({ table, label }: { table: AnalysisTable; label: string }) {
  const sampleRows = table.sampleRows ?? [];
  const isFileLine = table.sampleRowNumbering === "file-line";
  return <details className="mt-4 min-w-0 rounded-xl border border-border/70 bg-background/60 text-xs">
    <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3.5 py-2 font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
      <span className="inline-flex items-center gap-2"><Eye className="h-3.5 w-3.5 text-primary dark:text-secondary" aria-hidden="true" />{t("Tablo önizlemesi")}</span>
      <span className="text-[11px] font-normal text-muted-foreground">{sampleRows.length > 0 ? t("İlk {0} satır · {1} sütun", sampleRows.length, table.columns.length) : t("{0} sütun", table.columns.length)}</span>
    </summary>
    <div className="border-t border-border/60 px-3.5 py-3">
      <p dir="auto" className="font-medium text-foreground [overflow-wrap:anywhere]">{label}</p>
      {table.columns.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" aria-label={t("Tablo sütunları")}>{table.columns.map((col, idx) => {
        const kind = inferSampleColumnKind(sampleRows, idx);
        const samples = sampleRows
          .map(r => r.values[idx])
          .filter(v => v !== null && v !== undefined && String(v).trim() !== "")
          .slice(0, 2)
          .map(v => String(v));
        return <span key={`${idx}-${col}`} dir="auto" title={samples.length > 0 ? samples.join(" · ") : undefined} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-border/70 bg-muted/50 px-2 py-0.5 text-[11px] text-foreground [overflow-wrap:anywhere]">
          <span className="rounded bg-background px-1 text-[10px] font-semibold tabular-nums text-muted-foreground">{columnLetter(idx)}</span>
          <span>{col}</span>
          {kind === "number" && <span className="text-[10px] font-medium text-primary dark:text-secondary">· {t("Sayı")}</span>}
        </span>;
      })}</div>}
      {sampleRows.length > 0 ? <>
          <Table scrollLabel={t("Seçili tablodan örnek satırlar")} containerClassName="mt-3 rounded-lg border border-border/70" className="border-collapse text-start text-[11px]">
            <caption className="sr-only">{t("Seçili tablodan örnek satırlar")}</caption>
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="whitespace-nowrap border-b border-border/70 px-2.5 py-1.5 font-medium">{isFileLine ? t("Dosya satırı") : t("Kayıt sırası")}</th>
                {table.columns.map((col, idx) => <th key={`${idx}-${col}`} scope="col" dir="auto" className="whitespace-nowrap border-b border-border/70 px-2.5 py-1.5 font-medium">{col}</th>)}
              </tr>
            </thead>
            <tbody>
              {sampleRows.map(sample => <tr key={sample.row} className="border-t border-border/50">
                <th scope="row" className="whitespace-nowrap px-2.5 py-1.5 font-normal tabular-nums text-muted-foreground">{sample.row}</th>
                {table.columns.map((_col, idx) => {
                  const raw = sample.values[idx];
                  const display = raw === null || raw === undefined || String(raw).trim() === "" ? "—" : String(raw);
                  return <td key={idx} dir="auto" className="max-w-[14rem] truncate whitespace-nowrap px-2.5 py-1.5 text-foreground" title={display}>{display}</td>;
                })}
              </tr>)}
            </tbody>
          </Table>
        <p className="mt-2 text-[11px] leading-5 text-muted-foreground">{t("Yalnızca ilk {0} satır örnek olarak gösterilir; tüm veri satırlarının tam doğrulaması yerine geçmez. Hesaplama başlatıldığında seçilen tablonun tamamı doğrulanır.", sampleRows.length)}</p>
        {!isFileLine && <p className="mt-1 text-[11px] leading-5 text-muted-foreground">{t("Bu kayıtta özgün dosya satır numarası belirlenemediği için veri kaydı sırası gösterilir.")}</p>}
      </> : <p className="mt-2 text-[11px] leading-5 text-muted-foreground">{t("Örnek satır önizlemesi bu kayıt için mevcut değil; sütun başlıklarını yukarıda inceleyebilirsiniz.")}</p>}
    </div>
  </details>;
}

// Dosya/sayfa ikilisinin kimliği liste sırası değişse de sabittir; ayırıcı çakışması oluşturmaz.
function tableIdentity(table: AnalysisTable) { return JSON.stringify([table.sourceId, table.sheet]); }

// Form, bekleyen istek ve sonuç yalnız aynı kullanıcı/oturum/kayıt/hazırlık/denemede paylaşılır.
// Önizleme veri kalitesi ve yerel araçlarını yalnız kullanıcı açtığında oluşturarak ilk çizimi hafif tutar.
function PreviewQualityDetails({ table, tables }: { table: AnalysisTable; tables?: readonly AnalysisTable[] }) {
  const [open, setOpen] = useState(false);
  const quality = open ? summarizeTablePreviewQuality(table) : null;
  const pctFormat = new Intl.NumberFormat(localeTag(), { style: "percent", maximumFractionDigits: 0 });
  return (
    <details
      className="mt-3 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-2 text-xs text-muted-foreground"
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-medium text-foreground">{t("Önizleme veri kalitesi")}</summary>
      {open && quality && (
        <>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] leading-5">
            <span>{t("Satır")}: {quality.checkedSampleRows}</span>
            <span>{t("Blok")}: {quality.blockCount}</span>
            <span>{t("Boş hücre oranı")}: {pctFormat.format(quality.emptyCellRatio)}</span>
            {quality.excelErrorCount > 0 && <span>{t("Excel hata hücresi")}: {quality.excelErrorCount}</span>}
            {quality.replacementCharCount > 0 && <span>{t("Bozuk karakter (UTF-8)")}: {quality.replacementCharCount}</span>}
            {quality.invisibleSpaceCount > 0 && <span>{t("Görünmez boşluk")}: {quality.invisibleSpaceCount}</span>}
            {quality.mixedCurrencyCount > 1 && <span>{t("Para birimi")}: {quality.mixedCurrencyCount}</span>}
            {quality.ambiguousDateCount > 0 && <span>{t("Belirsiz tarih (GG/AA)")}: {quality.ambiguousDateCount}</span>}
            {quality.mixedTypeColumnCount > 0 && <span>{t("Karışık tür sütunu")}: {quality.mixedTypeColumnCount}</span>}
            {quality.extraColumnRowCount > 0 && <span>{t("Fazla sütunlu satır")}: {quality.extraColumnRowCount}</span>}
          </div>
          {quality.distinctColumnSample.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-border/50 pt-2 text-[11px] leading-5">
              {quality.distinctColumnSample.map(col => (
                <li key={col.column} className="min-w-0">
                  <bdi dir="auto" className="font-medium text-foreground">{col.column}</bdi>: {t("{0} farklı değer", col.distinct)} ({pctFormat.format(col.fillRatio)})
                </li>
              ))}
            </ul>
          )}
          <DuplicateAuditControl table={table} />
          <SalesBridgeControl />
          <Wave4ToolsControl table={table} />
          <Wave5ToolsControl table={table} />
          <Wave6ToolsControl table={table} />
          <Wave7ToolsControl />
          <Suspense fallback={null}>
            <LocalAnalysisToolkit table={table} tables={tables} />
          </Suspense>
        </>
      )}
    </details>
  );
}

export function TabularAnalysisPanel({ analysis, snapshotTimeoutMs = SNAPSHOT_WAIT_TIMEOUT_MS }: { analysis: Analysis; snapshotTimeoutMs?: number }) {
  const { user } = useAuth();
  return <AnalysisSession key={JSON.stringify([user?.uid, userSessionToken(user), analysis.id, analysis.artifactAttempt, analysis.ai?.attemptId])} analysis={analysis} snapshotTimeoutMs={snapshotTimeoutMs} />;
}

// Geç gelen kaynak/sonuç ve manuel başlatma yanıtları kapanan oturuma state yazamaz.
function AnalysisSession({ analysis, snapshotTimeoutMs }: { analysis: Analysis; snapshotTimeoutMs: number }) {
  useLocale();
  const { user } = useAuth();
  const workspace = useContext(WorkspaceContext);
  const job = analysis.ai;
  const [selection, setSelection] = useState<TableSelection>(job?.selection ?? defaults);
  const [tableKey, setTableKey] = useState("");
  const [access, setAccess] = useState<AnalysisAccess | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [tables, setTables] = useState<AnalysisTable[] | null>(null);
  const [limits, setLimits] = useState({ rows: 5000, groups: 12, attempts: 3 });
  const [error, setError] = useState("");
  const [resultErrorKind, setResultErrorKind] = useState<ResultLoadErrorKind>("recoverable");
  const [pending, setPending] = useState(false);
  const [awaitingCompletedSnapshot, setAwaitingCompletedSnapshot] = useState(false);
  const [snapshotTimedOut, setSnapshotTimedOut] = useState(false);
  const [recheckingResult, setRecheckingResult] = useState(false);
  const [attemptLimitReached, setAttemptLimitReached] = useState(false);
  const [callableRetryAfter, setCallableRetryAfter] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [chunkRetry, setChunkRetry] = useState(0);
  const [auditOpen, setAuditOpen] = useState(false);
  const [fullAudit, setFullAudit] = useState<FullTableAuditResult | null>(null);
  const [fullAuditKey, setFullAuditKey] = useState("");
  const [fullAuditPending, setFullAuditPending] = useState(false);
  const [fullAuditError, setFullAuditError] = useState("");
  const [auditBlankOnly, setAuditBlankOnly] = useState(false);
  const [prevFullAudit, setPrevFullAudit] = useState<FullTableAuditResult | null>(null);
  const fullAuditInFlightRef = useRef<string>("");
  const [artifactState, setArtifactState] = useState<{
    mode: "normal" | "recovered";
    uid: string;
    analysisId: string;
    sessionToken: string;
    preparationAttempt: string;
    attemptId: string;
    artifactSha256: string;
    key: string;
    data: AiArtifact;
  } | null>(null);
  const lifetime = useRef({ active: true, starting: false, reloading: false });
  const catalogRequestId = useRef(0);
  const recoveryRequestId = useRef(0);
  const previousTablesRef = useRef<AnalysisTable[] | null>(null);
  const tableKeyRef = useRef(tableKey);
  const jobRef = useRef(job);
  const artifactStateRef = useRef(artifactState);
  const sessionToken = userSessionToken(user);
  const uid = user?.uid ?? "";
  const preparationAttempt = analysis.artifactAttempt ?? "";
  const currentResultKey = analysisResultRequestKey(uid, analysis.id, job?.attemptId, job?.artifactSha256, sessionToken, preparationAttempt);
  const latestResultKeyRef = useRef(currentResultKey);
  const latestScopeRef = useRef({ uid, analysisId: analysis.id, sessionToken, preparationAttempt });
  useEffect(() => {
    tableKeyRef.current = tableKey;
    jobRef.current = job;
    artifactStateRef.current = artifactState;
    latestResultKeyRef.current = currentResultKey;
    latestScopeRef.current = { uid, analysisId: analysis.id, sessionToken, preparationAttempt };
  }, [tableKey, job, artifactState, currentResultKey, uid, analysis.id, sessionToken, preparationAttempt]);
  useEffect(() => {
    const current = lifetime.current;
    current.active = true;
    return () => { current.active = false; };
  }, []);
  const leaseUntil = job?.status === "running" ? job.leaseUntil : undefined;
  const running = !useDeadlineReached(leaseUntil);
  const retryAfter = Math.max(job?.status === "failed" ? retryDeadline(job.retryAfter) : 0, callableRetryAfter);
  const cooling = !useDeadlineReached(running ? undefined : retryAfter);
  const ready = job?.status === "completed";
  const sameContextArtifact = artifactState
    && artifactState.uid === uid
    && artifactState.analysisId === analysis.id
    && artifactState.sessionToken === sessionToken
    ? artifactState
    : null;
  const expectedIdentity = {
    analysisId: analysis.id,
    preparationAttempt: preparationAttempt || undefined,
    attemptId: job?.attemptId,
    artifactSha256: job?.artifactSha256,
    requireIdentity: Boolean(job?.artifactSha256),
  };
  const normalArtifact = sameContextArtifact?.mode === "normal"
    && sameContextArtifact.key === currentResultKey
    && verifyArtifactIdentity(sameContextArtifact.data.meta, expectedIdentity, sameContextArtifact.data.result?.analysisId)
    ? sameContextArtifact.data
    : null;
  // Toparlanmış içerik yalnız aynı kullanıcı/oturum/kayıt/hazırlık için ve aktif snapshot varsa onun deneme + SHA eşliğiyle gösterilir.
  const recoveredMatchesReady = Boolean(
    sameContextArtifact?.mode === "recovered"
    && ready
    && verifyArtifactIdentity(sameContextArtifact.data.meta, expectedIdentity, sameContextArtifact.data.result?.analysisId),
  );
  const recoveredArtifact = sameContextArtifact?.mode === "recovered"
    && (!ready ? (!preparationAttempt || !sameContextArtifact.preparationAttempt || sameContextArtifact.preparationAttempt === preparationAttempt) : recoveredMatchesReady)
    ? sameContextArtifact.data
    : null;
  const artifact = normalArtifact ?? recoveredArtifact;
  useEffect(() => {
    if (!awaitingCompletedSnapshot || ready) return;
    const timer = setTimeout(() => {
      if (lifetime.current.active) setSnapshotTimedOut(true);
    }, snapshotTimeoutMs);
    return () => clearTimeout(timer);
  }, [awaitingCompletedSnapshot, ready, snapshotTimeoutMs]);
  useEffect(() => {
    if (!uid || ready || running) return;
    let active = true;
    const reqId = ++catalogRequestId.current;
    httpsCallable<{ id: string }, { tables: AnalysisTable[]; limits: typeof limits; access?: AnalysisAccess }>(getServices().functions, "getAnalysisTables")({ id: analysis.id })
      .then(({ data }) => {
        if (!active || reqId !== catalogRequestId.current) return;
        const prevTables = previousTablesRef.current;
        previousTablesRef.current = data.tables;
        if (prevTables) {
          const currentKey = tableKeyRef.current;
          const currentJob = jobRef.current;
          const prevSelected = currentKey
            ? prevTables.find(table => tableIdentity(table) === currentKey)
            : currentJob ? prevTables.find(table => table.sourceId === currentJob.sourceId && table.sheet === currentJob.selection.sheet)
              : prevTables.length === 1 ? prevTables[0] : undefined;
          const nextSelected = currentKey
            ? data.tables.find(table => tableIdentity(table) === currentKey)
            : currentJob ? data.tables.find(table => table.sourceId === currentJob.sourceId && table.sheet === currentJob.selection.sheet)
              : data.tables.length === 1 ? data.tables[0] : undefined;
          // Katalog yenilendiğinde kaybolan tablo veya değişen şema nedeniyle geçersiz kalan sütunları temizle.
          if (prevSelected && (!nextSelected || prevSelected.columns.length !== nextSelected.columns.length || prevSelected.columns.some((col, idx) => nextSelected.columns[idx] !== col))) {
            setSelection(current => reconcileSelectionForTable(current, prevSelected, nextSelected));
          }
        }
        setTables(data.tables);
        setLimits(data.limits);
        setAccess(data.access === "available" || data.access === "invite-required" ? data.access : "closed");
        setError("");
      })
      .catch(failure => {
        if (!active || reqId !== catalogRequestId.current) return;
        setAccess(null);
        setError(userError(failure));
      })
      .finally(() => {
        if (!active || reqId !== catalogRequestId.current) return;
        lifetime.current.reloading = false;
        setCheckingAccess(false);
      });
    return () => { active = false; };
  }, [analysis.id, uid, ready, running, refresh]);
  useEffect(() => {
    if (!uid || !ready) return;
    let active = true;
    // Sonuç verisi gelirken rapor bileşeni parçasını paralel ön-yükleyerek yenileme gecikmesini azaltır; prefetch reddi sessiz yakalanır.
    void loadLiveAnalysisReport().catch(() => undefined);
    const requestKey = analysisResultRequestKey(uid, analysis.id, job?.attemptId, job?.artifactSha256, sessionToken, preparationAttempt);
    loadAnalysisResult(
      requestKey,
      () => httpsCallable<{ id: string }, AiArtifact>(getServices().functions, "getAnalysisResult")({ id: analysis.id }).then(response => response.data),
    )
      .then(data => {
        if (!active || requestKey !== latestResultKeyRef.current) return;
        const currentJob = jobRef.current;
        const scopeNow = latestScopeRef.current;
        if (!verifyArtifactIdentity(data.meta, {
          analysisId: scopeNow.analysisId,
          preparationAttempt: scopeNow.preparationAttempt || undefined,
          attemptId: currentJob?.attemptId,
          artifactSha256: currentJob?.artifactSha256,
          requireIdentity: Boolean(currentJob?.artifactSha256),
        }, data.result?.analysisId)) {
          setArtifactState(null);
          setResultErrorKind("recoverable");
          setError("Rapor sürümü güncel kayıtla eşleşmedi; lütfen yeniden yükleyin.");
          return;
        }
        setArtifactState({
          mode: "normal",
          uid,
          analysisId: analysis.id,
          sessionToken,
          preparationAttempt: data.meta?.preparationAttempt ?? "",
          attemptId: data.meta?.attemptId ?? "",
          artifactSha256: data.meta?.artifactSha256 ?? "",
          key: requestKey,
          data,
        });
        setError("");
        setResultErrorKind("recoverable");
      })
      .catch(failure => {
        if (!active || requestKey !== latestResultKeyRef.current) return;
        const kind = classifyResultLoadError(failure);
        if (kind !== "recoverable") setArtifactState(null);
        setResultErrorKind(kind);
        setError(userError(failure));
      })
      .finally(() => { if (active) lifetime.current.reloading = false; });
    return () => { active = false; };
  }, [analysis.id, uid, ready, job?.attemptId, job?.artifactSha256, sessionToken, preparationAttempt, refresh]);
  const savedTable = tables?.find(table => table.sourceId === job?.sourceId && table.sheet === job?.selection?.sheet);
  const selected = tableKey ? tables?.find(table => tableIdentity(table) === tableKey) : job ? savedTable : tables?.length === 1 ? tables[0] : undefined;
  const tableUnavailable = Boolean(getTableUnavailabilityReason(selected, limits));
  const normalizedSelection = normalizeSelectionForSubmit(selection, selected?.sheet ?? selection.sheet);
  const validationIssue = getValidationIssue(selected, normalizedSelection, limits);
  const validationReason = validationIssue?.message ?? null;
  const valid = validationIssue === null;
  const canStart = access === "available" && !checkingAccess;
  const summary = tables ? getScopeSummary(selected, tables, normalizedSelection) : null;
  const exhausted = attemptLimitReached || (job?.attempts ?? 0) >= (job?.maxAttempts ?? limits.attempts);
  const jobFailureMessage = job?.error ? getFailureMessage(job.error) : "";
  const dailyLimitMessage = error === limitMessages["user-day"] || error === limitMessages["provider-day"];
  const quotaMessageExpired = retryAfter > 0 && !cooling && dailyLimitMessage;
  const retryTimeText = cooling && retryAfter > 0 ? formatRetryTime(retryAfter, localeTag()) : "";
  const showValidationHint = canStart && !exhausted && !cooling && Boolean(validationReason);
  const serverField = job?.selection && !exhausted && selected?.sourceId === job.sourceId && normalizedSelection.sheet === job.selection.sheet
    ? getServerErrorField(job.error) : null;
  const activeServerField = serverField === "numberFormat" && normalizedSelection.numberFormat === job?.selection?.numberFormat ? "numberFormat"
    : serverField === "unit" && normalizedSelection.unit === job?.selection?.unit ? "unit"
    : serverField === "measure" && normalizedSelection.valueColumn === job?.selection?.valueColumn && normalizedSelection.aggregation === job?.selection?.aggregation ? "measure"
    : serverField === "group" && normalizedSelection.groupColumn === job?.selection?.groupColumn ? "group"
    : serverField === "table" ? "table" : null;
  const fieldFeedback = (field: "table" | "measure" | "group" | "numberFormat" | "unit") => {
    if (showValidationHint && validationIssue?.field === field) return { invalid: true, describedBy: "ai-validation-status" };
    if (activeServerField === field) return { invalid: true, describedBy: "ai-job-status" };
    return { invalid: false, describedBy: undefined };
  };

  const currentAuditKey = selected
    ? JSON.stringify([analysis.id, preparationAttempt, selected.sourceId, selected.sheet, normalizedSelection.valueColumn, normalizedSelection.groupColumn, normalizedSelection.aggregation, normalizedSelection.numberFormat, normalizedSelection.unit])
    : "";
  const activeFullAudit = fullAudit && fullAuditKey === currentAuditKey && fullAudit.preparationAttempt === preparationAttempt
    ? fullAudit
    : null;

  // 062, 068: Kotasız tam tablo denetimini aynı istek anahtarı için tekilleştirerek çalıştırır.
  async function runFullTableAudit() {
    if (!selected || !currentAuditKey || fullAuditInFlightRef.current === currentAuditKey) return;
    setAuditOpen(true);
    setFullAuditPending(true);
    setFullAuditError("");
    fullAuditInFlightRef.current = currentAuditKey;
    const reqKey = currentAuditKey;
    const previous = fullAudit && fullAudit.sourceId === selected.sourceId && fullAudit.sheet === selected.sheet
      ? fullAudit
      : prevFullAudit;
    try {
      const response = await httpsCallable<{ id: string; auditSelection: Record<string, unknown> }, { audit?: FullTableAuditResult }>(
        getServices().functions,
        "getAnalysisTables",
      )({
        id: analysis.id,
        auditSelection: {
          sourceId: selected.sourceId,
          sheet: selected.sheet,
          valueColumn: normalizedSelection.valueColumn,
          groupColumn: normalizedSelection.groupColumn,
          aggregation: normalizedSelection.aggregation,
          numberFormat: normalizedSelection.numberFormat,
          unit: normalizedSelection.unit,
        },
      });
      if (!lifetime.current.active || fullAuditInFlightRef.current !== reqKey) return;
      if (response.data?.audit) {
        if (fullAudit && fullAudit.preparationAttempt !== response.data.audit.preparationAttempt) {
          setPrevFullAudit(fullAudit);
        } else if (previous) {
          setPrevFullAudit(previous);
        }
        setFullAudit(response.data.audit);
        setFullAuditKey(reqKey);
      }
    } catch (failure) {
      if (!lifetime.current.active) return;
      setFullAuditError(userError(failure));
    } finally {
      if (fullAuditInFlightRef.current === reqKey) fullAuditInFlightRef.current = "";
      if (lifetime.current.active) setFullAuditPending(false);
    }
  }

  // Kullanıcının açık seçimi gönderilir; başlık, kaynak yolu, metrik veya prompt istemciden üretilmez.
  async function start() {
    if (!canStart || !selected || !valid || lifetime.current.starting || exhausted || cooling) return;
    lifetime.current.starting = true;
    setPending(true); setError(""); setCallableRetryAfter(0);
    try {
      const response = await httpsCallable<unknown, { status?: string }>(getServices().functions, "startAnalysis", { timeout: 190_000 })({ id: analysis.id, sourceId: selected.sourceId, selection: normalizedSelection, locale: job?.status === "running" ? job.locale : getLocale() });
      if (lifetime.current.active && response?.data?.status === "completed") {
        void loadLiveAnalysisReport().catch(() => undefined);
        setSnapshotTimedOut(false);
        setAwaitingCompletedSnapshot(true);
      }
    }
    catch (failure) {
      if (!lifetime.current.active) return;
      const details = (failure as { details?: { analysisFailure?: string; analysisAccess?: string; analysisLimit?: AnalysisLimit; retryAfter?: number } })?.details;
      const reason = details?.analysisFailure;
      const deadline = retryDeadline(details?.retryAfter);
      if (deadline > Date.now()) setCallableRetryAfter(deadline);
      if (details?.analysisAccess === "invite-required") {
        setAccess("invite-required");
        return;
      }
      if (reason === "configuration") setAccess("closed");
      const limit = details?.analysisLimit;
      if (limit === "attempts") setAttemptLimitReached(true);
      const limitMessage = limit && Object.prototype.hasOwnProperty.call(limitMessages, limit) ? limitMessages[limit] : "";
      setError(limitMessage || (reason ? getFailureMessage(reason) : userError(failure)));
    }
    finally { lifetime.current.starting = false; if (lifetime.current.active) setPending(false); }
  }

  // Tek yeniden yükleme isteği açar ve eski hatayı bekleme durumuyla değiştirir.
  function reload() {
    if (lifetime.current.reloading) return;
    lifetime.current.reloading = true;
    setError("");
    setRefresh(value => value + 1);
  }

  // Snapshot geciktiğinde yeni model çağrısı başlatmadan salt okunur sonuç uç noktasını kontrol eder.
  async function recheckResult() {
    if (!uid || recheckingResult) return;
    setRecheckingResult(true);
    setError("");
    const reqNum = ++recoveryRequestId.current;
    const reqUid = uid;
    const reqAnalysisId = analysis.id;
    const reqSession = sessionToken;
    const reqPrepAttempt = preparationAttempt;
    const recoverKey = analysisResultRequestKey(reqUid, reqAnalysisId, "recovered", String(reqNum), reqSession, reqPrepAttempt);
    try {
      const data = await loadAnalysisResult(
        recoverKey,
        () => httpsCallable<{ id: string }, AiArtifact>(getServices().functions, "getAnalysisResult")({ id: reqAnalysisId }).then(response => response.data),
      );
      if (!lifetime.current.active) return;
      const scopeNow = latestScopeRef.current;
      if (
        scopeNow.uid !== reqUid
        || scopeNow.analysisId !== reqAnalysisId
        || scopeNow.sessionToken !== reqSession
        || scopeNow.preparationAttempt !== reqPrepAttempt
      ) return;
      if (reqNum !== recoveryRequestId.current) return;

      const currentState = artifactStateRef.current;
      // Normal Firestore snapshot sonucu zaten geldiyse geç kalan toparlanma yanıtını görünümü ezmemesi için yoksay.
      if (currentState?.mode === "normal" && currentState.key === latestResultKeyRef.current) {
        setSnapshotTimedOut(false);
        setAwaitingCompletedSnapshot(false);
        return;
      }
      const currentJob = jobRef.current;
      if (!verifyArtifactIdentity(data.meta, {
        preparationAttempt: scopeNow.preparationAttempt || undefined,
        attemptId: currentJob?.status === "completed" ? currentJob.attemptId : undefined,
        artifactSha256: currentJob?.status === "completed" ? currentJob.artifactSha256 : undefined,
      })) {
        setArtifactState(null);
        setResultErrorKind("recoverable");
        setError("Rapor sürümü güncel kayıtla eşleşmedi; lütfen yeniden yükleyin.");
        return;
      }

      setArtifactState({
        mode: "recovered",
        uid: reqUid,
        analysisId: reqAnalysisId,
        sessionToken: reqSession,
        preparationAttempt: data.meta?.preparationAttempt ?? "",
        attemptId: data.meta?.attemptId ?? "",
        artifactSha256: data.meta?.artifactSha256 ?? "",
        key: recoverKey,
        data,
      });
      setSnapshotTimedOut(false);
      setAwaitingCompletedSnapshot(false);
      setResultErrorKind("recoverable");
    } catch (failure) {
      if (!lifetime.current.active) return;
      const scopeNow = latestScopeRef.current;
      if (scopeNow.uid !== reqUid || scopeNow.analysisId !== reqAnalysisId || scopeNow.sessionToken !== reqSession) return;
      const kind = classifyResultLoadError(failure);
      if (kind !== "recoverable") {
        setArtifactState(null);
        setAwaitingCompletedSnapshot(false);
      }
      setResultErrorKind(kind);
      setError(userError(failure));
    } finally {
      if (lifetime.current.active) setRecheckingResult(false);
    }
  }

  // Yeni davet varsa Firebase oturum bilgisini tazeler ve ücretli iş oluşturmadan tekrar tablo erişimini okur.
  async function recheckAccess() {
    if (!user || lifetime.current.reloading) return;
    lifetime.current.reloading = true;
    // Geciken önceki katalog yanıtı yeni erişim yenilemesinin durumunu ezemez.
    const reqId = ++catalogRequestId.current;
    setCheckingAccess(true);
    setError("");
    try {
      await user.getIdToken(true);
      if (lifetime.current.active && reqId === catalogRequestId.current) setRefresh(value => value + 1);
    } catch (failure) {
      if (!lifetime.current.active || reqId !== catalogRequestId.current) return;
      lifetime.current.reloading = false;
      setCheckingAccess(false);
      setAccess(null);
      setError(userError(failure));
    }
  }

  if (ready || recoveredArtifact) {
    const verifiedAttemptId = job?.attemptId ?? artifact?.meta?.attemptId ?? "";
    const snapshotPending = !job;
    const resolvedJob: AiJob = job ?? {
      status: "completed",
      attemptId: verifiedAttemptId || "recovered",
      attempts: 0,
      maxAttempts: limits.attempts,
      startedAt: 0,
      leaseUntil: 0,
      stage: "saving",
      locale: artifact?.locale ?? "tr",
      sourceId: artifact?.sources[0]?.sourceId ?? "",
      selection: artifact?.scope.selection ?? defaults,
    };
    return <div className="mt-7">{error ? <section className={panel} data-result-error={resultErrorKind}><p role="alert" className="text-sm text-destructive">{t(error)}</p>{resultErrorKind === "recoverable" && <Button className="mt-4" variant="outline" onClick={reload}>{t("Yeniden yükle")}</Button>}</section> : artifact ? <ReportChunkBoundary key={`${currentResultKey}:${chunkRetry}`} onRetry={() => setChunkRetry(v => v + 1)}><Suspense fallback={<PageLoading label="Analiz yükleniyor…" />}><LiveAnalysisReport artifact={artifact} job={resolvedJob} analysisId={analysis.id} preparationAttempt={analysis.artifactAttempt} snapshotPending={snapshotPending} sourceStoragePath={analysis.manifest?.[resolvedJob.sourceId]?.storagePath} /></Suspense></ReportChunkBoundary> : <PageLoading label="Analiz yükleniyor…" />}</div>;
  }
  if (awaitingCompletedSnapshot) {
    if (snapshotTimedOut || error) {
      return <section className={`${panel} mt-7`} data-snapshot-timeout="true" data-result-error={resultErrorKind}>
        <p role="alert" className="text-sm text-foreground">{t(error || "Analiz tamamlandı ancak rapor durumu henüz güncellenmedi. Yeni analiz başlatmadan sonucu yeniden kontrol edebilirsiniz.")}</p>
        {resultErrorKind === "recoverable" && <Button className="mt-4" variant="outline" disabled={recheckingResult} onClick={recheckResult}>{t("Sonucu yeniden kontrol et")}</Button>}
      </section>;
    }
    return <div className="mt-7"><PageLoading label="Analiz yükleniyor…" /></div>;
  }
  if (running || pending) {
    // Yeni deneme sunucu tarafından doğrulanana kadar önceki başarısız işin aşaması gösterilmez.
    const stages = ["calculating", "interpreting", "saving"] as const;
    const stage = running ? (job?.stage ?? "calculating") : null;
    const activeIndex = stage ? stages.indexOf(stage) : -1;
    const stageMessage = stage === null ? "Analiz isteği gönderiliyor…"
      : stage === "calculating" ? "Tablo hesaplanıyor."
      : stage === "interpreting" ? "Kaynaklı özet hazırlanıyor."
      : "Rapor kaydediliyor.";
    return <section className={`${panel} mt-7`} aria-labelledby="ai-progress-title" aria-busy="true"><div className="flex items-start gap-4"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:text-secondary"><Sparkles className="h-5 w-5" aria-hidden="true" /></span><div><h2 id="ai-progress-title" className="text-lg font-semibold">{t("Analiziniz hazırlanıyor")}</h2><p role="status" className="mt-2 text-sm text-muted-foreground">{t(stageMessage)}</p><p className="mt-2 text-xs leading-6 text-muted-foreground">{t("Bu sayfadan ayrılabilirsiniz. Sonucu geçmişinizden açabilirsiniz; aynı isteği tekrarlamak yeni analiz başlatmaz.")}</p></div></div><ol className="mt-6 grid grid-cols-3 gap-3" aria-label={t("Analiz aşamaları")}>{["Hesaplar", "Özet", "Kayıt"].map((label, position) => <li key={label} aria-current={position === activeIndex ? "step" : undefined} className={`border-t-2 pt-3 text-xs ${activeIndex >= 0 && position <= activeIndex ? "border-primary font-medium text-primary dark:border-secondary dark:text-secondary" : "border-border text-muted-foreground"}`}><span className="inline-flex items-center gap-2">{activeIndex >= 0 && position < activeIndex ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : position === activeIndex ? <LoaderCircle className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}{t(label)}</span></li>)}</ol></section>;
  }
  return <section className={`${panel} mt-7`} aria-labelledby="ai-setup-title"><div className="flex items-start gap-4"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:text-secondary"><Sparkles className="h-5 w-5" aria-hidden="true" /></span><div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary dark:text-secondary">{t("Kaynaklı analiz")}</p><h2 id="ai-setup-title" className="mt-1 text-xl font-semibold tracking-tight">{t("Tablodan net bir özet.")}</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{t("Bir tablo ve ölçüm seçin. Hesaplar kaynak satırlarıyla doğrulanır; özet, analiz hedefinize göre hazırlanır.")}</p></div></div>
    {job && <p id="ai-job-status" role="status" className="mt-5 flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-xs leading-6"><TriangleAlert className="mt-1 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" /><span>{t(exhausted ? "Bu çalışma için deneme sınırına ulaşıldı. Kaynaklarınız ve hazırlık özeti korunuyor." : jobFailureMessage || "Bu işlemden henüz sonuç alınamadı. Aynı kapsamla yeniden deneyebilirsiniz.")}{cooling && !dailyLimitMessage && <span className="mt-1 block">{retryTimeText ? t("Yeniden deneme {0} itibarıyla açılacak; işlem kendiliğinden başlamaz.", retryTimeText) : t("Yeniden deneme kısa bir süre sonra açılacak; işlem kendiliğinden başlamaz.")}</span>}</span></p>}
    {error && !quotaMessageExpired && !(job && (exhausted ? limitMessages.attempts === error : jobFailureMessage === error)) && <p role="alert" className="mt-4 text-sm text-destructive">{t(error)}{dailyLimitMessage && retryTimeText && <span className="mt-1 block text-xs text-muted-foreground">{t("Kota {0} itibarıyla yenilenir; işlem kendiliğinden başlamaz.", retryTimeText)}</span>}{!job && cooling && !dailyLimitMessage && retryTimeText && <span className="mt-1 block text-xs text-muted-foreground">{t("Yeniden deneme {0} itibarıyla açılacak; işlem kendiliğinden başlamaz.", retryTimeText)}</span>}</p>}
    {tables !== null && tables.length > 0 && !canStart && <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-4">
      <p id="table-access-status" role="status" className="text-sm leading-6 text-muted-foreground">
        {checkingAccess ? t("Tablo analizi erişimi kontrol ediliyor…") : access === "invite-required"
          ? t("Bu hesap tablo analizi betasına dahil değil. Hazırlanan belgeleri inceleyebilirsiniz.")
          : access === "closed" ? t("Tablo analizi şu anda kapalı. Hazırlanan belgeleri inceleyebilirsiniz.")
            : t("Tablo analizi erişimi doğrulanamadı. Yeniden kontrol edin.")}
      </p>
      <Button variant="outline" onClick={recheckAccess} disabled={checkingAccess}>{t("Erişimi kontrol et")}</Button>
    </div>}
    {tables === null ? <div className="mt-5 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">{error ? <Button variant="outline" onClick={reload}>{t("Tabloları yeniden yükle")}</Button> : <span role="status" className="inline-flex items-center gap-3"><LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />{t("Tablolar kontrol ediliyor…")}</span>}</div> : tables.length === 0 ? <p className="mt-5 text-sm leading-6 text-muted-foreground">{t("Bu ilk analiz sürümü CSV ve XLSX tablolarını kullanır. Diğer belgelerinizin hazırlık özetini aşağıda inceleyebilirsiniz.")}</p> : <>
      {selected && workspace?.reusedScopeHint && (() => {
        const hint = workspace.reusedScopeHint;
        const reuseDiff = diffScopeForReuse(hint, selected);
        const suggestedMeasure = reuseDiff.suggestedSelection.valueColumn !== null
          ? selected.columns[reuseDiff.suggestedSelection.valueColumn] ?? "—"
          : "—";
        const suggestedGroup = reuseDiff.suggestedSelection.groupColumn !== null
          ? selected.columns[reuseDiff.suggestedSelection.groupColumn] ?? "—"
          : "—";
        const diffRows: Array<[string, string, string]> = [
          ["CSV / XLSX", hint.sheet ?? "CSV", reuseDiff.suggestedSelection.sheet ?? "CSV"],
          ["Ölçüm", hint.measureName ?? "—", suggestedMeasure],
          ["Grup", hint.groupName ?? "—", suggestedGroup],
          ["Birim", hint.unit ?? "—", reuseDiff.suggestedSelection.unit ?? "—"],
          ["Sayı biçimi", hint.numberFormat, reuseDiff.suggestedSelection.numberFormat],
        ];
        return (
          <div role="status" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/[0.04] p-4 text-xs dark:border-secondary/30 dark:bg-secondary/[0.05]">
            <div className="min-w-0 space-y-1.5">
              <p className="font-semibold text-foreground">{t("Önceki analiz kapsamı hazır")}</p>
              <p className="text-muted-foreground">
                {reuseDiff.requiresConfirmation
                  ? t("Yeni tablonun sayfa veya sütun yapısı farklı olabilir; uygulamadan önce seçimleri kontrol edin.")
                  : t("Önceki hesaplama yöntemi, sayı biçimi ve birim uygulanabilir. İşlem kendiliğinden başlamaz.")}
              </p>
              <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                {diffRows.map(([label, prevVal, nextVal]) => (
                  <div key={label} className="flex items-center gap-1">
                    <dt className="font-medium text-foreground">{label}:</dt>
                    <dd dir="auto">
                      <span>{prevVal}</span>
                      <span aria-hidden="true"> → </span>
                      <span className={prevVal !== nextVal ? "font-semibold text-primary dark:text-secondary" : ""}>{nextVal}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setSelection(reuseDiff.suggestedSelection);
                  workspace.dismissReusedScopeHint?.();
                }}
              >
                {t("Önerilen kapsamı uygula")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => workspace.dismissReusedScopeHint?.()}>
                {t("Yoksay")}
              </Button>
            </div>
          </div>
        );
      })()}
      <div className="mt-6 space-y-6">
        {/* Bölüm 1: Veri kaynağı */}
        <div className="rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <Database className="h-3.5 w-3.5 text-primary dark:text-secondary" aria-hidden="true" />
            <span>{t("1. İncelenecek veri kaynağı")}</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="ai-table" label="Analiz tablosu" value={selected ? tableIdentity(selected) : ""} placeholder="Tablo seç" disabled={exhausted} {...fieldFeedback("table")} onChange={value => { const nextTable = tables.find(table => tableIdentity(table) === value); setTableKey(value); setSelection(current => reconcileSelectionForTable(current, selected, nextTable)); setError(""); }} options={tables.map(table => ({ value: tableIdentity(table), label: formatTableLabel(table, tables) }))} />
            <div className="flex flex-col justify-end text-xs leading-5 text-muted-foreground">
              <p className="font-medium text-foreground">{selected ? t("{0} kayıt · {1} alan", selected.rows, selected.columns.length) : t("İncelemek istediğiniz tabloyu seçin.")}</p>
              <p className="mt-0.5 text-[11px]">{t("En fazla {0} kayıt ve {1} grup.", limits.rows, limits.groups)}</p>
            </div>
          </div>
          {selected && selected.columns.length > 0 && <TablePreview table={selected} label={formatTableLabel(selected, tables)} />}
          {selected && tableUnavailable && (
            <p role="status" className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-800 dark:text-amber-200">
              {tables.length > 1
                ? t("Seçili tablo bu kapsam için uygun değil; yukarıdan başka bir tablo veya çalışma sayfası seçebilirsiniz.")
                : t("Seçili tablo bu kapsam için uygun değil; Yeni analiz ekranından farklı bir CSV/XLSX dosyası seçebilirsiniz.")}
            </p>
          )}
        </div>

        {/* Bölüm 2: Ne hesaplanacak */}
        <div className="rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <PieChart className="h-3.5 w-3.5 text-primary dark:text-secondary" aria-hidden="true" />
            <span>{t("2. Hesaplama yöntemi ve ölçüm")}</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="ai-aggregation" label="Hesaplama" value={normalizedSelection.aggregation} disabled={!selected || tableUnavailable || exhausted} onChange={value => setSelection(current => ({ ...current, aggregation: value as TableSelection["aggregation"], valueColumn: value === "count" ? null : current.valueColumn, numberFormat: value === "count" ? "plain" : current.numberFormat, unit: value === "count" ? "count" : current.unit === "count" ? "number" : current.unit }))} options={[{ value: "sum", label: t("Toplam") }, { value: "mean", label: t("Ortalama") }, { value: "count", label: t("Kayıt sayısı") }]} />
            <Field id="ai-measure" label="Ölçüm alanı" value={normalizedSelection.valueColumn === null ? "" : String(normalizedSelection.valueColumn)} placeholder={normalizedSelection.aggregation === "count" ? "Dolu kayıtlar" : "Alan seç"} disabled={!selected || tableUnavailable || exhausted || normalizedSelection.aggregation === "count"} {...fieldFeedback("measure")} onChange={value => setSelection(current => ({ ...current, valueColumn: Number(value), groupColumn: current.groupColumn === Number(value) ? null : current.groupColumn }))} options={(selected?.columns ?? []).map((column, n) => ({ value: String(n), label: column }))} />
          </div>
          <p className="mt-2.5 text-xs text-muted-foreground">{normalizedSelection.aggregation === "count"
            ? t("Kayıt sayısı seçildiğinde boş olmayan tüm satırlar sayılır; ölçüm sütunu seçilmez.")
            : t("Her dolu satırda geçerli bir ölçüm değeri gerekir. Sayı biçimi ondalık ve binlik ayracını belirler.")}</p>
        </div>

        {/* Bölüm 3: Kapsam ve biçim */}
        <div className="rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <Layers className="h-3.5 w-3.5 text-primary dark:text-secondary" aria-hidden="true" />
            <span>{t("3. Gruplama ve gösterim biçimi")}</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="ai-group" label="Gruplama" value={normalizedSelection.groupColumn === null ? "none" : String(normalizedSelection.groupColumn)} disabled={!selected || tableUnavailable || exhausted} {...fieldFeedback("group")} onChange={value => setSelection(current => ({ ...current, groupColumn: value === "none" ? null : Number(value) }))} options={[{ value: "none", label: t("Gruplama yok") }, ...(selected?.columns ?? []).map((column, n) => ({ value: String(n), label: column })).filter(option => Number(option.value) !== normalizedSelection.valueColumn)]} />
            <Field id="ai-number-format" label="Sayı biçimi" value={normalizedSelection.numberFormat} disabled={!selected || tableUnavailable || exhausted || normalizedSelection.aggregation === "count"} {...fieldFeedback("numberFormat")} onChange={value => setSelection(current => ({ ...current, numberFormat: value as TableSelection["numberFormat"] }))} options={[{ value: "plain", label: "1234.56" }, { value: "tr", label: "1.234,56" }, { value: "en", label: "1,234.56" }]} />
            <Field id="ai-unit" label="Birim" value={normalizedSelection.unit} disabled={!selected || tableUnavailable || exhausted || normalizedSelection.aggregation === "count"} {...fieldFeedback("unit")} onChange={value => setSelection(current => ({ ...current, unit: value as TableSelection["unit"] }))} options={[{ value: "number", label: t("Sayı") }, { value: "count", label: t("kayıt", 2) }, { value: "TRY", label: "TRY · ₺" }, { value: "USD", label: "USD · $" }, { value: "EUR", label: "EUR · €" }, { value: "percent", label: "%" }].filter(option => normalizedSelection.aggregation === "count" || option.value !== "count")} />
          </div>
        </div>
      </div>

      {/* Seçili Kapsam Özeti */}
      {summary && (
        <div className="mt-5 rounded-2xl border border-primary/20 bg-primary/[0.03] p-4 text-xs dark:border-secondary/20 dark:bg-secondary/[0.03]" aria-label={t("Kapsam özeti")}>
          <p className="font-semibold text-primary dark:text-secondary">{t("Kapsam özeti")}</p>
          <div className="mt-2 grid grid-cols-1 gap-3 text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0">
              <span className="block text-[11px] font-medium text-foreground/85">{t("Kaynak:")}</span>
              <strong className="block font-medium text-foreground [overflow-wrap:anywhere]"><bdi dir="auto">{summary.source}</bdi></strong>
            </div>
            <div className="min-w-0">
              <span className="block text-[11px] font-medium text-foreground/85">{t("Hesap:")}</span>
              <strong className="block font-medium text-foreground [overflow-wrap:anywhere]"><bdi dir="auto">{summary.operation}</bdi></strong>
            </div>
            <div className="min-w-0">
              <span className="block text-[11px] font-medium text-foreground/85">{t("Gruplama:")}</span>
              <strong className="block font-medium text-foreground [overflow-wrap:anywhere]"><bdi dir="auto">{summary.group}</bdi></strong>
            </div>
            <div className="min-w-0">
              <span className="block text-[11px] font-medium text-foreground/85">{t("Gösterim:")}</span>
              <strong className="block font-medium text-foreground [overflow-wrap:anywhere]"><bdi dir="auto">{summary.format}</bdi></strong>
            </div>
          </div>
        </div>
      )}

      {selected && valid && <SampleIssues table={selected} selection={normalizedSelection} />}
      {selected && (selected.sampleRows?.length ?? 0) > 0 && <PreviewQualityDetails table={selected} tables={tables ?? undefined} />}
      {selected && (selected.sampleRows?.length ?? 0) > 0 && (() => {
        const audit = auditOpen ? auditTableSample(selected, normalizedSelection) : null;
        const fixIssues: AuditFixIssue[] = activeFullAudit
          ? activeFullAudit.issues.map(item => ({ code: item.code, row: item.row, sheet: item.sheet }))
          : [];
        const fixGroups = activeFullAudit ? mergeServerAuditGroups(activeFullAudit.countsByCode, fixIssues, auditBlankOnly) : [];
        const fixDiff = activeFullAudit && prevFullAudit ? diffFullTableAudits(prevFullAudit, activeFullAudit) : null;
        return (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAuditOpen(v => !v)}>
                {t("Örnek kontrolü")}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={fullAuditPending} onClick={() => { void runFullTableAudit(); }}>
                {fullAuditPending ? t("Denetleniyor…") : t("Tabloyu tam kontrol et")}
              </Button>
            </div>
            {fullAuditError && <p role="alert" className="text-xs text-destructive">{fullAuditError}</p>}
            {audit && !activeFullAudit && (
              <div role="status" className="rounded-xl border border-border bg-muted/40 p-3 text-xs leading-6">
                <p className="font-medium text-foreground">
                  {t("Örnek kontrolü: {0} / {1} satır incelendi", audit.checkedRows, audit.totalRows)}
                  {audit.emptyMeasureCount > 0 ? ` · ${t("Boş ölçüm: {0}", audit.emptyMeasureCount)}` : ""}
                  {audit.uniqueGroupCount !== null ? ` · ${t("Benzersiz grup: {0}", audit.uniqueGroupCount)}` : ""}
                </p>
                {audit.isPartialSample && (
                  <p className="mt-1 text-muted-foreground">{t("Bu denetim yalnız örnek satırları kapsar; tüm satırlar analizde doğrulanır.")}</p>
                )}
                {audit.ambiguities.slice(0, 3).map((item, idx) => (
                  <p key={`${item.row}-${idx}`} className="mt-1 text-amber-800 dark:text-amber-200">
                    {t("Satır {0}: {1} değeri iki farklı biçimde okunabilir ({2} / {3}).", item.row, item.raw, item.trValue, item.enValue)}
                  </p>
                ))}
              </div>
            )}
            {activeFullAudit && (
              <div role="status" data-testid="full-table-audit" className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-6">
                <p className="font-medium text-foreground">
                  {t("Tam tablo denetimi: {0} / {1} satır incelendi", activeFullAudit.scannedRows, activeFullAudit.totalRows)}
                  {activeFullAudit.unscannedRows > 0 ? ` · ${t("Taranmayan: {0}", activeFullAudit.unscannedRows)}` : ""}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {t("Geçersiz ölçüm: {0}", activeFullAudit.invalidMeasureCount)}
                  {` · ${t("Boş ölçüm: {0}", activeFullAudit.blankMeasureCount)}`}
                  {` · ${t("Biçim hatası: {0}", activeFullAudit.formatMismatchCount)}`}
                  {` · ${t("Benzersiz grup: {0}", activeFullAudit.uniqueGroupCount)}`}
                  {activeFullAudit.firstErrorRow !== null ? ` · ${t("İlk hata satırı: {0}", activeFullAudit.firstErrorRow)}` : ""}
                </p>
                {activeFullAudit.truncatedIssues > 0 && (
                  <p className="mt-1 text-amber-800 dark:text-amber-200">
                    {t("Ayrıntılı liste ilk {0} sorunla sınırlıdır; {1} ek sorun gizlendi. Üstteki toplamlar tüm taranan satırları kapsar.", activeFullAudit.issues.length, activeFullAudit.truncatedIssues)}
                  </p>
                )}
                {fixDiff && (
                  <p className="mt-1 text-emerald-800 dark:text-emerald-300">
                    {fixDiff.mode === "incomplete-scan"
                      ? t("Eksik tarama nedeniyle önceki denetimle kesin fark hesaplanamadı.")
                      : t("Önceki denetime göre toplam sorun farkı: {0}", fixDiff.deltaTotal! > 0 ? `+${fixDiff.deltaTotal}` : fixDiff.deltaTotal)}
                  </p>
                )}
                {activeFullAudit.issues.filter(item => item.code === "ambiguous-format" && item.interpretations).slice(0, 3).map((item, idx) => (
                  <p key={`ambig-${item.row}-${idx}`} className="mt-1 text-amber-800 dark:text-amber-200">
                    {t("Satır {0}: iki farklı biçimde okunabilir ({1} / {2}).", item.row, item.interpretations!.tr, item.interpretations!.en)}
                  </p>
                ))}
                {fixIssues.length > 0 && (() => {
                  const csvIssues = auditBlankOnly
                    ? fixIssues.filter(item => item.code === "blank-measure" || item.code === "measure" || item.code === "empty")
                    : fixIssues;
                  return (
                  <div className="mt-2 border-t border-border/60 pt-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px]">
                        <input type="checkbox" checked={auditBlankOnly} onChange={e => setAuditBlankOnly(e.target.checked)} />
                        <span>{t("Yalnız boş ölçümleri göster")}</span>
                      </label>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11px]"
                        onClick={() => downloadBlob(new Blob([createAuditFixListCsv(csvIssues)], { type: "text/csv;charset=utf-8" }), "incagen-audit-fix-list.csv")}
                      >
                        {t("Düzeltme listesini indir (.csv)")}
                      </Button>
                    </div>
                    <ul className="mt-2 space-y-1 text-[11px]">
                      {fixGroups.map(group => {
                        const serverCount = activeFullAudit.countsByCode?.[group.code as keyof typeof activeFullAudit.countsByCode] ?? group.count;
                        return (
                        <li key={group.code} className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground">{group.code} ({serverCount})</span>
                          <span className="text-muted-foreground">{t("Örnek satırlar:")} {group.sampleRows.join(", ")}</span>
                          {group.code === "blank-group" && (
                            <button
                              type="button"
                              className="underline hover:text-primary"
                              onClick={() => document.getElementById("ai-group")?.focus()}
                            >
                              {t("Gruplama seçimine git")}
                            </button>
                          )}
                        </li>
                        );
                      })}
                    </ul>
                  </div>
                  );
                })()}
              </div>
            )}
          </div>
        );
      })()}

      {/* Alt Eylem ve Durum Çubuğu */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
        <div className="text-xs leading-6 text-muted-foreground">
          {canStart && !exhausted && !cooling && (validationReason ? (
            <p id="ai-validation-status" className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{validationReason}</span>
            </p>
          ) : (
            <p className="text-muted-foreground">{valid ? t("Analiz oluşturulmaya hazır.") : t("Seçimlerinizi tamamlayın.")}</p>
          ))}
        </div>
        <Button onClick={start} disabled={!canStart || !valid || exhausted || cooling} aria-describedby={!canStart ? "table-access-status" : showValidationHint ? "ai-validation-status" : job && (exhausted || cooling) ? "ai-job-status" : undefined} className="min-h-11 gap-2">
          {job ? <RotateCcw className="h-4 w-4" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {cooling && !dailyLimitMessage ? t("Kısa bir süre bekleyin") : job ? t("Yeniden dene") : t("Analizi oluştur")}
          <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
        </Button>
      </div>
      <details className="mt-4 text-xs text-muted-foreground"><summary className="w-fit cursor-pointer rounded py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{t("Nasıl hesaplanır?")}</summary><div className="mt-2 max-w-3xl space-y-2 leading-6"><p className="flex items-start gap-2"><ShieldCheck className="mt-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t("Yalnız seçilen tablo işlenir. Ölçüm, birim ve sayı biçimi tahmin edilmez; eksik veya geçersiz ölçüm hücreleri hesaplamayı durdurur.")}</p><p>{t("Seçilen tablo ve doğrulanmış hesaplar yapay zekâ özetinde kullanılır. Diğer belgeler bu analizin kapsamına eklenmez.")}</p><p>{t("Parasal sonuçlar iki, diğer sonuçlar altı ondalık hanede yuvarlanır. Tamamen boş satırlar kayıt sayısına dahil edilmez.")}</p></div></details>
    </>}
  </section>;
}
