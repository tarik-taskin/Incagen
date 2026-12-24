// TASK-0043/061-070: Excel formül kaydı incelemesi (önbellek uyarısı, dış başvuru, sabit değer, ağ isteği engeli).
export interface FormulaCellRecord {
  address: string;
  formula: string;
  cachedResult: unknown;
  isErrorResult?: boolean;
  sharedRef?: string;
}

export interface InspectedFormulaCell extends FormulaCellRecord {
  hasCrossSheetRef: boolean;
  hasExternalLink: boolean;
  hasHardcodedConstant: boolean;
  cacheWarning: boolean;
  networkFetchPerformed: false;
}

// 061-070: Formülü sonuçtan ayırır; harici bağlantıyı çağırmadan bildirir ve sabit değerleri işaretler.
export function inspectExcelFormulaRecord(record: FormulaCellRecord): InspectedFormulaCell {
  const f = record.formula ?? "";
  const hasCrossSheetRef = /'[^']+'!|[A-Za-z0-9_]+!/.test(f);
  const hasExternalLink = /\[[^\]]+\]|https?:\/\//i.test(f);
  const strippedRefs = f.replace(/[A-Za-z$]+\d+(?::[A-Za-z$]+\d+)?/g, "");
  const hasHardcodedConstant = /\d+(?:\.\d+)?/.test(strippedRefs);
  const cacheWarning = record.cachedResult === undefined || record.cachedResult === null;
  return {
    ...record,
    hasCrossSheetRef,
    hasExternalLink,
    hasHardcodedConstant,
    cacheWarning,
    networkFetchPerformed: false,
  };
}
