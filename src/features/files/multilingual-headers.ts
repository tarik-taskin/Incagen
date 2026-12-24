// TASK-0043/021-030: Beş dilde satış başlığı eşleme, Arapça bidi temizliği ve birim ayrımı.
export type CanonicalSalesField = "revenue" | "quantity" | "unit_price" | "date" | "product" | "customer" | "discount" | "tax";

const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

const ABBREVIATIONS: Record<string, string> = {
  qty: "quantity",
  rev: "revenue",
  amt: "amount",
  kdv: "tax",
  vat: "tax",
  mwst: "tax",
  iva: "tax",
};

const DICTIONARY: Record<CanonicalSalesField, readonly string[]> = {
  revenue: ["tutar", "gelir", "ciro", "revenue", "sales", "amount", "total", "umsatz", "betrag", "ingresos", "total", "الإيرادات", "المبلغ"],
  quantity: ["adet", "miktar", "sayı", "quantity", "qty", "menge", "anzahl", "cantidad", "الكمية"],
  unit_price: ["birim fiyat", "fiyat", "unit price", "price", "einzelpreis", "preis", "precio unitario", "precio", "سعر الوحدة"],
  date: ["tarih", "dönem", "date", "period", "datum", "zeitraum", "fecha", "periodo", "التاريخ", "الفترة"],
  product: ["ürün", "hizmet", "product", "item", "sku", "produkt", "artikel", "producto", "المنتج"],
  customer: ["müşteri", "customer", "client", "kunde", "cliente", "العميل"],
  discount: ["indirim", "iskonto", "discount", "rabatt", "descuento", "الخصم"],
  tax: ["vergi", "kdv", "tax", "vat", "steuer", "mwst", "impuesto", "iva", "الضريبة"],
};

// 022-025: Aksanlı özgün biçimi korurken karşılaştırma için Arapça yön işaretlerini ve birim ekini ayırır.
export function parseHeaderWithUnit(rawHeader: string, locale = "tr"): {
  original: string;
  normalized: string;
  unit: string | null;
} {
  const withoutBidi = rawHeader.replace(BIDI_MARKS, "").trim();
  const unitMatch = /\s*\(([^)]+)\)\s*$/.exec(withoutBidi);
  const unit = unitMatch ? unitMatch[1].trim() : null;
  const base = unitMatch ? withoutBidi.slice(0, unitMatch.index).trim() : withoutBidi;
  const lowered = base.toLocaleLowerCase(locale === "tr" ? "tr-TR" : "en-US");
  const normalized = ABBREVIATIONS[lowered] ?? lowered;
  return { original: rawHeader, normalized, unit };
}

// 021, 026-030: Önce oturumluk kullanıcı karşılığını, ardından beş dilli sözlüğü uygular; farklı birimli eş adları birleştirmez.
export function mapSalesHeader(
  rawHeader: string,
  options?: { locale?: string; sessionOverrides?: Readonly<Record<string, CanonicalSalesField>> },
): { original: string; canonicalField: CanonicalSalesField | null; unit: string | null; columnKey: string } {
  const parsed = parseHeaderWithUnit(rawHeader, options?.locale ?? "tr");
  const override = options?.sessionOverrides?.[parsed.original] ?? options?.sessionOverrides?.[parsed.normalized];
  if (override) {
    return {
      original: rawHeader,
      canonicalField: override,
      unit: parsed.unit,
      columnKey: parsed.unit ? `${override}::${parsed.unit.toUpperCase()}` : override,
    };
  }
  for (const [field, synonyms] of Object.entries(DICTIONARY) as Array<[CanonicalSalesField, readonly string[]]>) {
    if (synonyms.some(syn => syn.replace(BIDI_MARKS, "").toLocaleLowerCase("tr-TR") === parsed.normalized || syn.toLowerCase() === parsed.normalized)) {
      return {
        original: rawHeader,
        canonicalField: field,
        unit: parsed.unit,
        columnKey: parsed.unit ? `${field}::${parsed.unit.toUpperCase()}` : field,
      };
    }
  }
  return { original: rawHeader, canonicalField: null, unit: parsed.unit, columnKey: rawHeader };
}
