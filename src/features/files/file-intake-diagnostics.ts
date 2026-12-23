// TASK-0041/001-010: Dosya kabulü ve içerik tanıma için saf yerel teşhis yardımcıları.
// Ağ, kota, Firestore/Storage veya hazırlık çağrısı yapmaz (010).

export type MagicFormat = "png" | "jpeg" | "webp" | "pdf" | "zip" | null;

export interface IntakeDiagnosticResult {
  suggestedFormat: "csv" | "tsv" | MagicFormat;
  wrongExtensionReason: string | null;
  emptyFile: boolean;
  headerless: boolean;
  columnLetters: string[];
  preambleRowCount: number;
  doubleHeaderCandidates: number[];
  hiddenFirstSheet: string | null;
  activeColumnCount: number;
  trailingEmptyColumns: number;
  realDataRowCount: number;
  formattingOnlyRowCount: number;
  preparationCallsMade: 0;
}

export interface WorkbookSheetMeta {
  name: string;
  state: "visible" | "hidden" | "veryHidden";
}

// 004: Sıfır tabanlı sütun indeksini Excel tarzı harf etiketine çevirir (0 -> A, 25 -> Z, 26 -> AA).
export function columnIndexToLetter(index: number): string {
  if (!Number.isInteger(index) || index < 0) return "";
  let n = index;
  let result = "";
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

// 002: İlk baytlardan gerçek ikili dosya türünü belirler.
export function detectBinaryMagicFormat(bytes: Uint8Array): MagicFormat {
  if (bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "webp";
  }
  if (bytes.length >= 5
    && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return "pdf";
  }
  if (bytes.length >= 4
    && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05) && (bytes[3] === 0x04 || bytes[3] === 0x06)) {
    return "zip";
  }
  return null;
}

// 002: Dosya uzantısı ile gerçek ikili biçim çelişiyorsa kullanıcıya sade Türkçe açıklama üretir.
export function explainExtensionMismatch(fileName: string, bytes: Uint8Array): string | null {
  const magic = detectBinaryMagicFormat(bytes);
  if (!magic) return null;
  const dot = fileName.lastIndexOf(".");
  const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  const zipExtensions = new Set(["zip", "xlsx", "docx", "pptx"]);
  if (magic === "zip" && zipExtensions.has(ext)) return null;
  if (magic === "jpeg" && (ext === "jpg" || ext === "jpeg")) return null;
  if (magic === ext) return null;
  const labels: Record<Exclude<MagicFormat, null>, string> = {
    png: "PNG görseli",
    jpeg: "JPEG görseli",
    webp: "WEBP görseli",
    pdf: "PDF belgesi",
    zip: "ZIP/Office arşivi",
  };
  return ext
    ? `Dosya .${ext} uzantılı ancak içeriği ${labels[magic]} olarak görünüyor.`
    : `Uzantısız dosyanın içeriği ${labels[magic]} olarak algılandı.`;
}

// 001: Uzantısız metin dosyasının tutarlı ayraçla CSV veya TSV olup olmadığını önerir.
export function suggestDelimitedFormat(fileName: string, sampleText: string): "csv" | "tsv" | null {
  if (fileName.includes(".")) return null;
  const lines = sampleText.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim().length > 0).slice(0, 10);
  if (lines.length < 2) return null;
  for (const [delimiter, format] of [["\t", "tsv"], [";", "csv"], [",", "csv"]] as const) {
    const counts = lines.map(line => line.split(delimiter).length);
    if (counts[0] >= 2 && counts.every(count => count === counts[0])) return format;
  }
  return null;
}

const isNumericLike = (cell: string) => {
  const v = cell.trim().replace(/\s+/g, "");
  return /^-?\d+(?:[.,]\d+)*$/.test(v);
};

// 003-009: Satır matrisini başlıksız tablo, açıklama satırı, çift başlık, boş son sütun ve yalnız biçimli satır açısından inceler.
export function inspectTableIntakeRows(
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
  sheets: readonly WorkbookSheetMeta[] = [],
): Omit<IntakeDiagnosticResult, "suggestedFormat" | "wrongExtensionReason" | "preparationCallsMade"> {
  // 007: İlk sayfa gizli ise kullanıcıya bildir.
  const hiddenFirstSheet = sheets.length > 0 && sheets[0].state !== "visible" ? sheets[0].name : null;

  const normalizedRows = rows.map(row => row.map(cell => (cell === null || cell === undefined ? "" : String(cell).trim())));
  const maxWidth = normalizedRows.reduce((max, row) => Math.max(max, row.length), 0);

  // 008: Tüm satırlarda boş kalan son sütunları aktif sayımdan ayır.
  let activeColumnCount = maxWidth;
  while (activeColumnCount > 0) {
    const colIdx = activeColumnCount - 1;
    const anyFilled = normalizedRows.some(row => (row[colIdx] ?? "") !== "");
    if (anyFilled) break;
    activeColumnCount -= 1;
  }
  const trailingEmptyColumns = maxWidth - activeColumnCount;

  // 009: Hiç değer içermeyen (yalnız biçimlendirilmiş / boş) satırları gerçek veriden ayır.
  let formattingOnlyRowCount = 0;
  const nonEmptyRows: string[][] = [];
  for (const row of normalizedRows) {
    const sliced = row.slice(0, activeColumnCount);
    if (sliced.every(cell => cell === "")) {
      formattingOnlyRowCount += 1;
    } else {
      nonEmptyRows.push(sliced);
    }
  }

  // 003: Boş çalışma kitabı veya boş CSV erken ayrılır.
  if (nonEmptyRows.length === 0 || activeColumnCount === 0) {
    return {
      emptyFile: true,
      headerless: false,
      columnLetters: [],
      preambleRowCount: 0,
      doubleHeaderCandidates: [],
      hiddenFirstSheet,
      activeColumnCount: 0,
      trailingEmptyColumns,
      realDataRowCount: 0,
      formattingOnlyRowCount,
    };
  }

  // 005: Başlık öncesi tek hücreli açıklama/not satırlarını say (tablo >= 2 sütunsa).
  let preambleRowCount = 0;
  if (activeColumnCount >= 2) {
    while (preambleRowCount < nonEmptyRows.length - 1) {
      const filled = nonEmptyRows[preambleRowCount].filter(cell => cell !== "").length;
      if (filled <= 1) preambleRowCount += 1;
      else break;
    }
  }

  const candidateRows = nonEmptyRows.slice(preambleRowCount);
  const first = candidateRows[0] ?? [];
  const second = candidateRows[1] ?? [];

  // 004: İlk satır sayısal ağırlıklıysa başlıksız say ve A, B, C... harfleri üret.
  const firstFilled = first.filter(cell => cell !== "");
  const firstNumericCount = firstFilled.filter(isNumericLike).length;
  const headerless = firstFilled.length > 0 && firstNumericCount >= Math.ceil(firstFilled.length / 2);
  const columnLetters = Array.from({ length: activeColumnCount }, (_, idx) => columnIndexToLetter(idx));

  // 006: Başlık adayı ilk iki satır da metin ağırlıklıysa ve veri satırı geliyorsa çift başlık seçtir.
  let doubleHeaderCandidates: number[] = [];
  if (!headerless && candidateRows.length >= 3) {
    const secondFilled = second.filter(cell => cell !== "");
    const secondNumericCount = secondFilled.filter(isNumericLike).length;
    const thirdFilled = candidateRows[2].filter(cell => cell !== "");
    const thirdHasNumbers = thirdFilled.some(isNumericLike);
    if (secondFilled.length > 0 && secondNumericCount === 0 && thirdHasNumbers) {
      doubleHeaderCandidates = [preambleRowCount, preambleRowCount + 1];
    }
  }

  const headerRowsConsumed = headerless ? 0 : doubleHeaderCandidates.length === 2 ? 2 : 1;
  const realDataRowCount = Math.max(0, candidateRows.length - headerRowsConsumed);

  return {
    emptyFile: false,
    headerless,
    columnLetters,
    preambleRowCount,
    doubleHeaderCandidates,
    hiddenFirstSheet,
    activeColumnCount,
    trailingEmptyColumns,
    realDataRowCount,
    formattingOnlyRowCount,
  };
}

// 001-010: Dosya kabulü için tüm yerel tanıları tek çağrıda üretir; sıfır hazırlık tüketir.
export function diagnoseFileIntake(input: {
  fileName: string;
  bytes: Uint8Array;
  sampleText?: string;
  rows?: readonly (readonly (string | number | boolean | null | undefined)[])[];
  sheets?: readonly WorkbookSheetMeta[];
}): IntakeDiagnosticResult {
  const magic = detectBinaryMagicFormat(input.bytes);
  const delimited = !magic && input.sampleText ? suggestDelimitedFormat(input.fileName, input.sampleText) : null;
  const wrongExtensionReason = explainExtensionMismatch(input.fileName, input.bytes);
  const rowDiag = inspectTableIntakeRows(input.rows ?? [], input.sheets ?? []);
  return {
    suggestedFormat: delimited ?? magic,
    wrongExtensionReason,
    ...rowDiag,
    preparationCallsMade: 0,
  };
}
