import type { LocalComparisonTable, LocalSummaryCitation, LocalSummarySentence } from "../../../functions/src/analysis/local-summary";
import { parseScaledDecimal, scaledToNumber, type ComparisonNumberFormat } from "./local-period-comparison";

export interface ExtractedClaimAmount {
  rawAmount: string;
  unit: string | null;
}

export interface TableColumnSum {
  totalScaled: bigint;
  physicalRows: number[];
  skippedRows: number;
}

// Gerçek özet cümlesinden yalnız açık sayısal tutar ve isteğe bağlı para birimini çıkarır; belirsiz birimi uydurmaz.
export function extractClaimAmountCandidate(text: string): ExtractedClaimAmount | null {
  const match = text.match(/(-?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,4})?|-?\d+(?:[.,]\d{1,4})?)\s*(TRY|TL|USD|EUR|GBP)?\b/i);
  if (!match) return null;
  const rawUnit = match[2]?.toUpperCase() ?? null;
  const unit = rawUnit === "TL" ? "TRY" : rawUnit;
  return { rawAmount: match[1], unit };
}

// Gerçek karşılaştırma tablosunun seçili sütununu fiziksel satır numaralarını koruyarak kuruş düzeyinde toplar.
export function sumComparisonTableColumn(
  table: Pick<LocalComparisonTable, "rows">,
  columnIndex: number,
  numberFormat: ComparisonNumberFormat,
): TableColumnSum {
  let totalScaled = 0n;
  const physicalRows: number[] = [];
  let skippedRows = 0;
  for (const entry of table.rows) {
    const raw = entry.values[columnIndex];
    if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") {
      skippedRows += 1;
      continue;
    }
    const scaled = parseScaledDecimal(String(raw), numberFormat);
    if (scaled === null) {
      skippedRows += 1;
      continue;
    }
    totalScaled += scaled;
    physicalRows.push(entry.row);
  }
  return { totalScaled, physicalRows, skippedRows };
}

// Gerçek özet cümlesinden ve OCR bölge güveninden değiştirilemeyen bir belge iddiası oluşturur.
export function buildClaimFromSummarySentence(
  sentence: LocalSummarySentence,
  options: {
    preparationAttempt?: string;
    numberFormat: ComparisonNumberFormat;
    regionConfidence?: number | null;
    period?: string | null;
  },
): InvoiceDocumentClaim | null {
  const candidate = extractClaimAmountCandidate(sentence.text);
  if (!candidate) return null;
  const origin = sentence.origin ?? "ocr";
  const confidence = origin === "text-layer"
    ? 1
    : (typeof options.regionConfidence === "number" && Number.isFinite(options.regionConfidence) ? options.regionConfidence : 0);
  return {
    sourceId: sentence.sourceId,
    fileName: sentence.fileName,
    sha256: sentence.sha256,
    preparationAttempt: options.preparationAttempt,
    rawAmount: candidate.rawAmount,
    numberFormat: options.numberFormat,
    unit: candidate.unit,
    period: options.period ?? null,
    confidence,
    citation: {
      sourceId: sentence.sourceId,
      fileName: sentence.fileName,
      sha256: sentence.sha256,
      chunkId: sentence.chunkId,
      locator: sentence.locator,
      origin,
      ...(sentence.bbox ? { bbox: sentence.bbox } : {}),
      ...(sentence.textRange ? { textRange: sentence.textRange } : {}),
    },
  };
}

export interface InvoiceDocumentClaim {
  sourceId: string;
  fileName: string;
  sha256: string;
  preparationAttempt?: string;
  rawAmount: string;
  numberFormat: ComparisonNumberFormat;
  unit: string | null;
  period: string | null;
  confidence: number;
  citation: LocalSummaryCitation;
}

export interface InvoiceTableTotal {
  sourceId: string;
  fileName: string;
  sha256: string;
  preparationAttempt?: string;
  totalScaled: bigint;
  unit: string | null;
  period: string | null;
  physicalRows: number[];
}

export type ReconciliationStatus =
  | "exact-match"
  | "amount-mismatch"
  | "period-mismatch"
  | "currency-mismatch"
  | "unreadable"
  | "low-confidence"
  | "invalidated";

export interface InvoiceReconciliationResult {
  status: ReconciliationStatus;
  documentAmount: number | null;
  tableTotal: number | null;
  difference: number | null;
  unit: string | null;
  documentCitation: LocalSummaryCitation;
  tablePhysicalRows: number[];
  note: string;
}

const MIN_RECONCILIATION_OCR_CONFIDENCE = 0.65;

// Yalnız yerel emülatörde belge tutarı ile tablo toplamını kuruş düzeyinde karşılaştırır; belirsiz birimi TRY varsaymaz.
export function reconcileInvoiceWithTable(
  claim: InvoiceDocumentClaim | null,
  table: InvoiceTableTotal | null,
  expectedPreparationAttempt?: string,
  currentSourceShaById?: ReadonlyMap<string, string>,
): InvoiceReconciliationResult {
  const fallbackCitation: LocalSummaryCitation = claim?.citation ?? {
    sourceId: "missing",
    fileName: "",
    sha256: "",
    chunkId: "",
    locator: {},
  };

  if (!claim || !table) {
    return {
      status: "unreadable",
      documentAmount: null,
      tableTotal: table ? scaledToNumber(table.totalScaled) : null,
      difference: null,
      unit: table?.unit ?? claim?.unit ?? null,
      documentCitation: fallbackCitation,
      tablePhysicalRows: table?.physicalRows ?? [],
      note: "Belge tutarı veya tablo toplamı okunamadı.",
    };
  }

  // 158: Belge değiştirildiğinde veya hazırlık sürümü yenilendiğinde eski mutabakat geçersiz olur.
  if (
    (expectedPreparationAttempt && (claim.preparationAttempt !== expectedPreparationAttempt || table.preparationAttempt !== expectedPreparationAttempt))
    || (currentSourceShaById && (currentSourceShaById.get(claim.sourceId) !== claim.sha256 || currentSourceShaById.get(table.sourceId) !== table.sha256))
  ) {
    return {
      status: "invalidated",
      documentAmount: null,
      tableTotal: null,
      difference: null,
      unit: null,
      documentCitation: claim.citation,
      tablePhysicalRows: [],
      note: "Kaynak belge veya hazırlık sürümü değişti; mutabakatı yeniden çalıştırın.",
    };
  }

  // 157: Düşük OCR güveninde kesin eşleşme üretilmez.
  if (claim.citation.origin === "ocr" && (!Number.isFinite(claim.confidence) || claim.confidence < MIN_RECONCILIATION_OCR_CONFIDENCE)) {
    return {
      status: "low-confidence",
      documentAmount: null,
      tableTotal: scaledToNumber(table.totalScaled),
      difference: null,
      unit: table.unit ?? claim.unit ?? null,
      documentCitation: claim.citation,
      tablePhysicalRows: table.physicalRows,
      note: "OCR güveni düşük olduğu için kesin mutabakat sonucu üretilmedi.",
    };
  }

  // 153: Belirsiz para birimi veya birim uyuşmazlığında fark hesaplanmaz.
  if (!claim.unit || !table.unit || claim.unit !== table.unit) {
    return {
      status: "currency-mismatch",
      documentAmount: null,
      tableTotal: scaledToNumber(table.totalScaled),
      difference: null,
      unit: null,
      documentCitation: claim.citation,
      tablePhysicalRows: table.physicalRows,
      note: "Belge ve tablo para birimi eksik veya farklı olduğu için karşılaştırma yapılmadı.",
    };
  }

  if (claim.period && table.period && claim.period !== table.period) {
    return {
      status: "period-mismatch",
      documentAmount: null,
      tableTotal: scaledToNumber(table.totalScaled),
      difference: null,
      unit: claim.unit,
      documentCitation: claim.citation,
      tablePhysicalRows: table.physicalRows,
      note: "Belge ve tablo dönemleri farklı olduğu için mutabakat yapılmadı.",
    };
  }

  const docScaled = parseScaledDecimal(claim.rawAmount, claim.numberFormat);
  if (docScaled === null) {
    return {
      status: "unreadable",
      documentAmount: null,
      tableTotal: scaledToNumber(table.totalScaled),
      difference: null,
      unit: claim.unit,
      documentCitation: claim.citation,
      tablePhysicalRows: table.physicalRows,
      note: "Belge tutarı seçili sayı biçimiyle okunamadı.",
    };
  }

  const diffScaled = docScaled - table.totalScaled;
  const status: ReconciliationStatus = diffScaled === 0n ? "exact-match" : "amount-mismatch";
  return {
    status,
    documentAmount: scaledToNumber(docScaled),
    tableTotal: scaledToNumber(table.totalScaled),
    difference: scaledToNumber(diffScaled),
    unit: claim.unit,
    documentCitation: claim.citation,
    tablePhysicalRows: table.physicalRows,
    note: status === "exact-match"
      ? "Belge tutarı ve doğrulanmış tablo toplamı birebir eşleşiyor."
      : "Belge tutarı ile doğrulanmış tablo toplamı arasında fark bulundu.",
  };
}
