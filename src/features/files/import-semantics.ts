// TASK-0043/001-020: İçe aktarma merkezi durum sınıflandırması ve sütun anlamı önerileri.
// Öneriler analiz isteğini kendiliğinden değiştirmez; yalnız yerel önizlemede iki örnek göstererek karar sunar.
export type ImportReadinessBucket = "ready" | "needs-decision" | "unreadable";

export interface ImportStatusItem {
  id: string;
  name: string;
  hasReadError?: boolean;
  requiresDecision?: boolean;
  appliedSettingLabel?: string;
}

export interface ImportBucketSummary {
  ready: ImportStatusItem[];
  needsDecision: ImportStatusItem[];
  unreadable: ImportStatusItem[];
  firstNeedsDecisionId: string | null;
  interventionCount: number;
}

// 001-002, 009: Dosyaları hazır, karar bekleyen ve okunamayan gruplarına ayırır.
export function groupImportItems(items: readonly ImportStatusItem[]): ImportBucketSummary {
  const ready: ImportStatusItem[] = [];
  const needsDecision: ImportStatusItem[] = [];
  const unreadable: ImportStatusItem[] = [];
  for (const item of items) {
    if (item.hasReadError) unreadable.push(item);
    else if (item.requiresDecision) needsDecision.push(item);
    else ready.push(item);
  }
  return {
    ready,
    needsDecision,
    unreadable,
    firstNeedsDecisionId: needsDecision[0]?.id ?? null,
    interventionCount: needsDecision.length + unreadable.length,
  };
}

export type SemanticColumnRole =
  | "document-id"
  | "quantity"
  | "amount"
  | "tax-rate"
  | "tax-amount"
  | "date-single"
  | "date-range"
  | "text";

export interface SemanticSuggestion {
  column: string;
  suggestedRoles: SemanticColumnRole[];
  headerContentConflict: boolean;
  ambiguous: boolean;
  sampleExamples: string[];
}

// 011-020: Başlık ve ilk değer örneklerini birlikte inceleyerek yerel sütun anlamı önerisi üretir.
export function suggestColumnSemantics(column: string, values: readonly unknown[]): SemanticSuggestion {
  const header = column.trim().toLocaleLowerCase("tr-TR");
  const samples = values
    .map(v => (v === null || v === undefined ? "" : String(v).trim()))
    .filter(s => s !== "");
  const sampleExamples = samples.slice(0, 2);

  const roles = new Set<SemanticColumnRole>();
  const isTaxHeader = /kdv|vergi|tax|vat/.test(header);
  const isRateHeader = /oran|rate|%|yüzde/.test(header);
  const isQtyHeader = /adet|miktar|qty|quantity|count|sayı/.test(header);
  const isAmountHeader = /tutar|fiyat|gelir|maliyet|c[iı]ro|amount|price|revenue|total/.test(header);
  const isIdHeader = /\b(id|no|kod|belge|fatura|sipariş|sku)\b/.test(header);
  const isDateHeader = /tarih|dönem|date|period/.test(header);

  if (isIdHeader) roles.add("document-id");
  if (isTaxHeader && isRateHeader) roles.add("tax-rate");
  else if (isTaxHeader) roles.add("tax-amount");
  if (isQtyHeader) roles.add("quantity");
  if (isAmountHeader && !isTaxHeader) roles.add("amount");

  const hasRangeSample = samples.some(s => /\d{4}-\d{2}-\d{2}\s*[-–/]\s*\d{4}-\d{2}-\d{2}/.test(s));
  const hasSingleDateSample = samples.some(s => /^\d{4}-\d{2}-\d{2}$|^\d{2}[./]\d{2}[./]\d{4}$/.test(s));
  if (isDateHeader || hasRangeSample || hasSingleDateSample) {
    if (hasRangeSample) roles.add("date-range");
    else if (hasSingleDateSample || isDateHeader) roles.add("date-single");
  }

  const allNumericStrings = samples.length > 0 && samples.every(s => /^-?\d+(?:[.,]\d+)?$/.test(s));
  const hasLeadingZeros = samples.some(s => /^0\d{2,}$/.test(s));
  if (hasLeadingZeros && !roles.has("document-id")) {
    roles.add("document-id");
  }

  const hasRateValues = samples.length > 0 && samples.every(s => /^0\.\d+$|^\d{1,2}%$/.test(s));
  if (isTaxHeader && !isRateHeader && hasRateValues) {
    roles.add("tax-rate");
  }

  // Başlık ve içerik çelişkisi (016): örn. tutar/adet başlığında sayısal olmayan metinler.
  const numericHeader = isAmountHeader || isQtyHeader || (isTaxHeader && !isRateHeader);
  const headerContentConflict = numericHeader && samples.length > 0 && !allNumericStrings && !samples.every(s => /\d/.test(s));

  if (roles.size === 0) roles.add("text");
  const suggestedRoles = Array.from(roles);
  return {
    column,
    suggestedRoles,
    headerContentConflict,
    ambiguous: suggestedRoles.length > 1,
    sampleExamples,
  };
}
