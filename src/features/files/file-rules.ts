import { explainExtensionMismatch, suggestDelimitedFormat } from "./file-intake-diagnostics";
import { PLAN_RULES } from "../plans/plan-rules";
import {
  getSupportedExtension,
  LIMITS,
  SUPPORTED_FILE_EXTENSIONS,
  SUPPORTED_FILE_FORMATS,
  type DocumentCategory,
  type SupportedFileExtension,
} from "../../../functions/src/contracts";

export const FREE_PLAN_FILE_LIMIT: number = PLAN_RULES.free.filesPerAnalysis;

export const SUPPORTED_FILE_ACCEPT = SUPPORTED_FILE_EXTENSIONS
  .map((extension) => `.${extension}`)
  .join(",");

const CATEGORY_ORDER: readonly DocumentCategory[] = ["Tablo", "Belge", "Sunum", "Veri", "Görsel"];

// Görünür format rehberini yalnız backend sözleşmesindeki desteklenen uzantılardan üretir.
export function getSupportedFormatGroups(): { category: DocumentCategory; extensions: SupportedFileExtension[] }[] {
  const byCategory = new Map<DocumentCategory, SupportedFileExtension[]>();
  for (const extension of SUPPORTED_FILE_EXTENSIONS) {
    const category = SUPPORTED_FILE_FORMATS[extension].category;
    const group = byCategory.get(category) ?? [];
    group.push(extension);
    byCategory.set(category, group);
  }
  return CATEGORY_ORDER
    .map((category) => ({ category, extensions: byCategory.get(category) ?? [] }))
    .filter((group) => group.extensions.length > 0);
}

export const SUPPORTED_FORMAT_GROUPS = getSupportedFormatGroups();

export type FileCategory = DocumentCategory;

export interface PreparedFile {
  id: string;
  file: File;
  category: FileCategory;
}

export interface FileRejection {
  id: string;
  fileName: string;
  reason: string;
  formatHint?: "csv" | "tsv";
  mismatchHint?: string;
}

// Dosya adındaki son uzantıyı küçük harfli ve karşılaştırılabilir biçimde döndürür.
export function getFileExtension(fileName: string) {
  const finalDot = fileName.lastIndexOf(".");
  return finalDot > -1 ? fileName.slice(finalDot + 1).toLowerCase() : "";
}

// Dosyanın desteklenen ürün formatlarından birine ait olup olmadığını istemci tarafında kontrol eder.
export function isSupportedFile(file: File) {
  return getSupportedExtension(file.name) !== null;
}

// İlk tablo analizi kapsamına giren dosya türlerini (CSV ve XLSX) hazırlanan diğer belgelerden ayırır.
export function isTabularAnalysisCandidate(file: File | string) {
  const extension = getFileExtension(typeof file === "string" ? file : file.name);
  return extension === "csv" || extension === "xlsx";
}

export interface SelectionScopeSummary {
  kind: "empty" | "tabular-only" | "preparation-only" | "mixed";
  tabularFiles: PreparedFile[];
  preparationOnlyFiles: PreparedFile[];
}

// Seçili dosyaları ilk tablo analizi adayları ve yalnız belge hazırlığında ayrıştırılanlar olarak sınıflandırır.
export function summarizeSelectionScope(files: readonly PreparedFile[]): SelectionScopeSummary {
  const tabularFiles: PreparedFile[] = [];
  const preparationOnlyFiles: PreparedFile[] = [];
  for (const item of files) {
    if (isTabularAnalysisCandidate(item.file)) tabularFiles.push(item);
    else preparationOnlyFiles.push(item);
  }
  if (files.length === 0) return { kind: "empty", tabularFiles, preparationOnlyFiles };
  if (tabularFiles.length === files.length) return { kind: "tabular-only", tabularFiles, preparationOnlyFiles };
  if (tabularFiles.length === 0) return { kind: "preparation-only", tabularFiles, preparationOnlyFiles };
  return { kind: "mixed", tabularFiles, preparationOnlyFiles };
}

// Dosyayı arayüzde gösterilecek iş verisi kategorisine eşler.
export function getFileCategory(file: File): FileCategory {
  const extension = getSupportedExtension(file.name);
  return extension ? SUPPORTED_FILE_FORMATS[extension].category : "Belge";
}

// Aynı dosyanın tek seçimde veya sonraki seçimlerde tekrar eklenmesini belirlemek için kararlı bir kimlik üretir.
export function getFileIdentity(file: File) {
  return `${file.name.toLocaleLowerCase("tr-TR")}::${file.size}::${file.lastModified}`;
}

// Bayt değerini kullanıcıya okunabilir kısa bir dosya boyutuna dönüştürür.
export function formatFileSize(bytes: number) {
  if (bytes === 0) return "0 B";

  const units = ["B", "KB", "MB", "GB"];
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** unitIndex;
  return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

// Yeni seçimi format, tekrar ve plan sınırı kurallarına göre kabul edilenler ile reddedilenlere ayırır.
export function validateFileSelection(
  existingFiles: PreparedFile[],
  incomingFiles: File[],
  limit = FREE_PLAN_FILE_LIMIT,
) {
  const accepted: PreparedFile[] = [];
  const rejected: FileRejection[] = [];
  const knownIds = new Set(existingFiles.map(({ id }) => id));
  let selectedBytes = existingFiles.reduce((total, { file }) => total + file.size, 0);

  incomingFiles.forEach((file, index) => {
    const id = getFileIdentity(file);
    let reason = "";

    if (!isSupportedFile(file)) {
      reason = "Bu dosya türü şu anda desteklenmiyor.";
    } else if (file.size === 0) {
      reason = "Dosya boş olamaz.";
    } else if (knownIds.has(id)) {
      reason = "Bu dosya zaten seçili.";
    } else if (existingFiles.length + accepted.length >= limit) {
      reason = `Free planda bir analiz için en fazla ${limit} dosya seçebilirsiniz.`;
    } else if (selectedBytes + file.size > LIMITS.totalBytes) {
      reason = `Free planda bir analizdeki belgelerin toplamı ${LIMITS.totalBytes / 1024 ** 2} MB sınırını aşamaz.`;
    }

    if (reason) {
      rejected.push({ id: `${id}::${index}::${reason}`, fileName: file.name, reason });
      return;
    }

    knownIds.add(id);
    selectedBytes += file.size;
    accepted.push({ id, file, category: getFileCategory(file) });
  });

  return { accepted, rejected };
}

const SNIPPET_INSPECT_BYTES = 4096;

// Dosyanın ilk baytlarını hem modern tarayıcılarda hem jsdom ortamında güvenle okur.
export async function readHeadBytes(file: Blob, maxBytes: number): Promise<Uint8Array> {
  const slice = file.slice(0, maxBytes);
  if (typeof slice.arrayBuffer === "function") {
    return new Uint8Array(await slice.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result && typeof reader.result !== "string") resolve(new Uint8Array(reader.result));
      else resolve(new Uint8Array());
    };
    reader.onerror = () => reject(reader.error ?? new Error("Dosya önizlemesi okunamadı."));
    reader.readAsArrayBuffer(slice);
  });
}

// Desteklenmeyen veya uzantısız reddedilen dosyalarda ilk 4 KiB yerel önizlemeyle biçim önerisi üretir; yüklemeyi açmaz.
export async function inspectRejectedFileFormats(
  incomingFiles: File[],
  rejected: FileRejection[],
): Promise<Map<string, { formatHint?: "csv" | "tsv"; mismatchHint?: string }>> {
  const hints = new Map<string, { formatHint?: "csv" | "tsv"; mismatchHint?: string }>();
  const filesByIndex = new Map<number, File>();
  incomingFiles.forEach((file, index) => filesByIndex.set(index, file));
  for (const item of rejected) {
    if (item.reason !== "Bu dosya türü şu anda desteklenmiyor.") continue;
    const idParts = item.id.split("::");
    const indexPart = idParts.length >= 2 ? Number(idParts[idParts.length - 2]) : Number.NaN;
    const file = Number.isInteger(indexPart) && filesByIndex.has(indexPart)
      ? filesByIndex.get(indexPart)
      : incomingFiles.find(candidate => candidate.name === item.fileName);
    if (!file || file.size === 0) continue;
    try {
      const bytes = await readHeadBytes(file, SNIPPET_INSPECT_BYTES);
      const mismatchHint = explainExtensionMismatch(file.name, bytes) ?? undefined;
      const snippet = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      const suggested = mismatchHint ? null : suggestDelimitedFormat(file.name, snippet);
      const formatHint = suggested === "csv" || suggested === "tsv" ? suggested : undefined;
      if (formatHint || mismatchHint) {
        hints.set(item.id, { ...(formatHint ? { formatHint } : {}), ...(mismatchHint ? { mismatchHint } : {}) });
      }
    } catch {
      // Yerel önizleme okunamazsa ret mesajı olduğu gibi korunur.
    }
  }
  return hints;
}
