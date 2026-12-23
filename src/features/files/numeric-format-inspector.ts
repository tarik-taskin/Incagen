// TASK-0041/081-090: Sayısal biçim inceleme, para kodu ayrımı ve dönüşüm karşılaştırma CSV'si.

// 084: Arapça-Hintçe rakamları ve bölgesel ayraçları ASCII karşılıklarına dönüştürür.
export function normalizeArabicIndicDigits(raw: string): string {
  const digitMap: Record<string, string> = {
    "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
    "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
    "٫": ".", "٬": ",", "−": "-",
  };
  return Array.from(raw, ch => digitMap[ch] ?? ch).join("");
}

function parseLocaleNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Binlik boşluk (NBSP/NNBSP/boşluk) kullanıldıysa her grup tam 3 haneli olmalıdır ("12\u00A034" reddedilir).
  if (/[\s\u00A0\u202F]/.test(trimmed)) {
    if (!/^-?\d{1,3}(?:[\s\u00A0\u202F]\d{3})+(?:[.,]\d+)?$/.test(trimmed)) return null;
  }
  const cleaned = trimmed.replace(/[\s\u00A0\u202F]/g, "");
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  let normalized = cleaned;
  if (lastComma > lastDot) {
    // Türkçe/Avrupa biçimi: binlik noktası varsa her grup tam 3 haneli olmalıdır.
    if (lastDot >= 0 && !/^-?\d{1,3}(?:\.\d{3})+,\d+$/.test(cleaned)) return null;
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > lastComma) {
    // İngilizce biçim: binlik virgülü varsa her grup tam 3 haneli olmalıdır ("1,2,3.45" reddedilir).
    if (lastComma >= 0 && !/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)) return null;
    normalized = cleaned.replace(/,/g, "");
  } else if (lastComma >= 0 && !/^-?\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
    return null;
  } else if (lastDot >= 0 && (cleaned.match(/\./g) ?? []).length > 1) {
    if (!/^-?\d{1,3}(?:\.\d{3})+$/.test(cleaned)) return null;
    normalized = cleaned.replace(/\./g, "");
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

// 081: Parantezli muhasebe eksi tutarlarını ((1,250.50)) negatif sayı olarak çözer.
export function parseAccountingNegative(raw: string): number | null {
  const match = /^\s*\((.+)\)\s*$/.exec(normalizeArabicIndicDigits(raw));
  if (!match) return null;
  const value = parseLocaleNumber(match[1]);
  return value !== null && value >= 0 ? -value : null;
}

// 082: Sondaki eksi işaretini (1250-) ayrı sınıflandırarak çözer.
export function parseTrailingMinus(raw: string): { value: number; format: "trailing-minus" } | null {
  const match = /^\s*([^()-]+)-\s*$/.exec(normalizeArabicIndicDigits(raw));
  if (!match) return null;
  const value = parseLocaleNumber(match[1]);
  return value !== null && value >= 0 ? { value: -value, format: "trailing-minus" } : null;
}

// 083: Bölünmez boşluklu binlik yazımı (1\u00A0250,50) çözümler.
export function parseNbspThousands(raw: string): number | null {
  if (!/[\u00A0\u202F]/.test(raw)) return null;
  return parseLocaleNumber(normalizeArabicIndicDigits(raw));
}

// 085: Yüzde işaretinin katsayı etkisini (12% -> 0.12) sayısal ve metinsel olarak açıklar.
export function explainPercentageFactor(raw: string): { factor: number; displayPercent: number; explanation: string } | null {
  const match = /^\s*(-?\d+(?:[.,]\d+)?)\s*%\s*$/.exec(normalizeArabicIndicDigits(raw));
  if (!match) return null;
  const displayPercent = parseLocaleNumber(match[1]);
  if (displayPercent === null) return null;
  return {
    factor: displayPercent / 100,
    displayPercent,
    explanation: `%${displayPercent} değeri hesaplamada ${displayPercent / 100} katsayısına karşılık gelir.`,
  };
}

// 086: Metin para kodunu/sembolünü tutar değerinden ayırır.
export function extractCurrencyCodeAndAmount(raw: string): { currency: string | null; amountRaw: string } {
  const trimmed = normalizeArabicIndicDigits(raw).trim();
  const codeMatch = /\b(TRY|USD|EUR|GBP|CHF|JPY|SAR|AED)\b/i.exec(trimmed);
  if (codeMatch) {
    return {
      currency: codeMatch[1].toUpperCase(),
      amountRaw: trimmed.replace(codeMatch[0], "").trim(),
    };
  }
  const symbolMap: Record<string, string> = { "₺": "TRY", "$": "USD", "€": "EUR", "£": "GBP" };
  for (const [symbol, code] of Object.entries(symbolMap)) {
    if (trimmed.includes(symbol)) {
      return { currency: code, amountRaw: trimmed.split(symbol).join("").trim() };
    }
  }
  return { currency: null, amountRaw: trimmed };
}

// 087: Değer listesindeki farklı para birimlerini tekil olarak listeler.
export function listMixedCurrencies(values: readonly string[]) {
  const found = new Set<string>();
  for (const v of values) {
    const { currency } = extractCurrencyCodeAndAmount(v);
    if (currency) found.add(currency);
  }
  const currencies = Array.from(found).sort();
  return { currencies, isMixed: currencies.length > 1 };
}

// 088: Büyük bilimsel gösterimli dizgeleri (ör. barkod/kimlik 1.23E+15) ölçümden ayırır.
export function isScientificNotationIdentifier(raw: string): boolean {
  const match = /^\s*\d+(?:\.\d+)?[eE]\+?(\d+)\s*$/.exec(raw);
  if (!match) return false;
  return Number(match[1]) >= 12;
}

// 089: IEEE-754 float sınırını aşabilecek aşırı uzun ondalıklarda hassasiyet kaybını önizler.
export function previewDecimalPrecisionLoss(raw: string) {
  const cleaned = normalizeArabicIndicDigits(raw).trim().replace(/^[-+]/, "").replace(/[.,]/g, "").replace(/^0+/, "");
  const significantDigits = cleaned.length;
  const losesPrecision = significantDigits > 15;
  return {
    significantDigits,
    losesPrecision,
    parsedFloat: losesPrecision ? Number(parseLocaleNumber(raw)) : parseLocaleNumber(raw),
  };
}

// 090: Kabul edilen sayısal dönüşümlerin önce/sonra karşılaştırmasını güvenli CSV olarak üretir.
export function buildConversionBeforeAfterCsv(rows: readonly { row: number; before: string; after: string }[]): string {
  const esc = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, "\"\"")}"`;
  };
  return [
    "row,before,after",
    ...rows.map(item => `${item.row},${esc(item.before)},${esc(item.after)}`),
  ].join("\n");
}
