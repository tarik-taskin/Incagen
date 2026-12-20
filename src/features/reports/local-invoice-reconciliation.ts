import type { LocalSummaryCitation } from "../../../functions/src/analysis/local-summary";
import { parseScaledDecimal, scaledToNumber, type ComparisonNumberFormat } from "./local-period-comparison";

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
