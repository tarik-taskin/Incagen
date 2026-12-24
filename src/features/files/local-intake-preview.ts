// TASK-0041/031-070: Seçili CSV/TSV dosyaları için yükleme öncesi yerel okuma önizlemesi.
// Ağ, kota, Firestore veya Storage çağrısı yapmadan ilk 32 KiB üzerinde kodlama, ayraç ve blok analizi üretir.
import { readHeadBytes } from "./file-rules";
import {
  findExtraColumnRows,
  parseDelimitedPreviewRows,
  requiresManualDelimiterChoice,
  scoreDelimiterCandidates,
  type DelimiterCandidate,
  type DelimiterScore,
} from "./delimiter-inspector";
import {
  countReplacementCharacters,
  decodeWindows1254Preview,
  detectBomEncodingConflict,
  detectNonUtf8Bytes,
  inspectLineEndings,
  type SupportedEncoding,
} from "./encoding-preview";
import { suggestBlankRowBlocks } from "./table-boundary";

export const LOCAL_PREVIEW_MAX_BYTES = 32 * 1024;

export interface LocalIntakePreview {
  bytesInspected: number;
  truncated: boolean;
  encodingUsed: SupportedEncoding;
  validUtf8: boolean;
  firstInvalidOffset: number | null;
  bom: "utf-8" | "utf-16le" | "utf-16be" | null;
  bomConflict: boolean;
  replacementCharCount: number;
  lineEndings: { dominant: "crlf" | "lf" | "cr" | "none"; mixed: boolean };
  delimiterScores: DelimiterScore[];
  selectedDelimiter: DelimiterCandidate;
  requiresManualDelimiter: boolean;
  unclosedQuote: { line: number; column: number } | null;
  rowCount: number;
  columnCount: number;
  blockCount: number;
  extraColumnRowCount: number;
  sampleRows: string[][];
}

// İlk baytları seçilen kodlama ve ayraçla (veya otomatik öneriyle) yerelde ayrıştırır.
export async function buildLocalIntakePreview(
  file: Blob,
  options?: { encoding?: SupportedEncoding; delimiter?: DelimiterCandidate },
): Promise<LocalIntakePreview> {
  const bytes = await readHeadBytes(file, LOCAL_PREVIEW_MAX_BYTES);
  const utf8Check = detectNonUtf8Bytes(bytes);
  const encodingUsed: SupportedEncoding = options?.encoding ?? (utf8Check.validUtf8 ? "utf-8" : "windows-1254");
  const bomCheck = detectBomEncodingConflict(bytes, encodingUsed);

  let decodedText: string;
  if (encodingUsed === "windows-1254") {
    decodedText = decodeWindows1254Preview(bytes);
  } else if (encodingUsed === "latin-1") {
    let out = "";
    for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
    decodedText = out;
  } else {
    decodedText = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }

  const stripped = decodedText.replace(/^\uFEFF/, "");
  const lineEndings = inspectLineEndings(stripped);
  const delimiterScores = scoreDelimiterCandidates(stripped);
  const requiresManualDelimiter = requiresManualDelimiterChoice(delimiterScores);
  const autoDelimiter = delimiterScores[0]?.score > 0 ? delimiterScores[0].delimiter : ",";
  const selectedDelimiter = options?.delimiter ?? autoDelimiter;

  const parsed = parseDelimitedPreviewRows(stripped, selectedDelimiter);
  const nonEmptyRows = parsed.rows.filter(row => row.some(cell => cell.trim() !== ""));
  const columnCount = nonEmptyRows.reduce((max, row) => Math.max(max, row.length), 0);
  const extraColumnRowCount = columnCount > 0 ? findExtraColumnRows(nonEmptyRows, nonEmptyRows[0]?.length ?? columnCount).length : 0;
  const blockCount = suggestBlankRowBlocks(parsed.rows).length;

  return {
    bytesInspected: bytes.byteLength,
    truncated: file.size > LOCAL_PREVIEW_MAX_BYTES,
    encodingUsed,
    validUtf8: utf8Check.validUtf8,
    firstInvalidOffset: utf8Check.firstInvalidOffset,
    bom: bomCheck.bom,
    bomConflict: bomCheck.conflict,
    replacementCharCount: countReplacementCharacters(stripped),
    lineEndings: { dominant: lineEndings.dominant, mixed: lineEndings.mixed },
    delimiterScores,
    selectedDelimiter,
    requiresManualDelimiter,
    unclosedQuote: parsed.unclosedQuote,
    rowCount: nonEmptyRows.length,
    columnCount,
    blockCount,
    extraColumnRowCount,
    sampleRows: nonEmptyRows.slice(0, 4).map(row => row.slice(0, 6)),
  };
}
