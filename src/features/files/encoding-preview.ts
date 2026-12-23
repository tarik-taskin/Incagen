// TASK-0041/031-040: Kodlama önizlemesi, Türkçe Windows-1254 dönüşümü ve satır sonu incelemesi.

export type SupportedEncoding = "utf-8" | "windows-1254" | "latin-1";

// CP1254 (Türkçe) 0x80..0xFF aralığındaki karakter tablosu; latin-1'den ayrılan Türkçe ve tipografik kodlar dahil.
const CP1254_HIGH: Record<number, string> = {
  0x80: "\u20AC", 0x82: "\u201A", 0x83: "\u0192", 0x84: "\u201E", 0x85: "\u2026", 0x86: "\u2020", 0x87: "\u2021",
  0x88: "\u02C6", 0x89: "\u2030", 0x8A: "\u0160", 0x8B: "\u2039", 0x8C: "\u0152",
  0x91: "\u2018", 0x92: "\u2019", 0x93: "\u201C", 0x94: "\u201D", 0x95: "\u2022", 0x96: "\u2013", 0x97: "\u2014",
  0x98: "\u02DC", 0x99: "\u2122", 0x9A: "\u0161", 0x9B: "\u203A", 0x9C: "\u0153", 0x9F: "\u0178",
  0xD0: "\u011E", // Ğ
  0xDD: "\u0130", // İ
  0xDE: "\u015E", // Ş
  0xF0: "\u011F", // ğ
  0xFD: "\u0131", // ı
  0xFE: "\u015F", // ş
};

// 031: Bayt dizisinin geçerli UTF-8 olup olmadığını katı modda kontrol eder; ilk hatalı bayt konumunu döndürür.
export function detectNonUtf8Bytes(bytes: Uint8Array): { validUtf8: boolean; firstInvalidOffset: number | null } {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    decoder.decode(bytes);
    return { validUtf8: true, firstInvalidOffset: null };
  } catch {
    let low = 0;
    let high = bytes.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      try {
        decoder.decode(bytes.subarray(0, mid));
        low = mid + 1;
      } catch {
        high = mid;
      }
    }
    return { validUtf8: false, firstInvalidOffset: Math.max(0, low - 1) };
  }
}

// 032: Bayt dizisini deterministik CP1254 tablosuyla Türkçe karakterleri koruyarak önizler.
export function decodeWindows1254Preview(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    out += b < 0x80 ? String.fromCharCode(b) : (CP1254_HIGH[b] ?? String.fromCharCode(b));
  }
  return out;
}

// 033: Aynı baytlarda Latin-1 ile Windows-1254 arasında farklı çözülen konum ve karakter çiftlerini işaretler.
export function diffLatin1VsWindows1254(bytes: Uint8Array): Array<{ offset: number; byteHex: string; latin1: string; windows1254: string }> {
  const diffs: Array<{ offset: number; byteHex: string; latin1: string; windows1254: string }> = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b < 0x80) continue;
    const latin1 = String.fromCharCode(b);
    const windows1254 = CP1254_HIGH[b] ?? latin1;
    if (latin1 !== windows1254) {
      diffs.push({
        offset: i,
        byteHex: `0x${b.toString(16).toUpperCase().padStart(2, "0")}`,
        latin1,
        windows1254,
      });
    }
  }
  return diffs;
}

// 034: Metin içinde oluşan bozuk/yerine koyma karakteri (U+FFFD) sayısını raporlar.
export function countReplacementCharacters(text: string): number {
  let count = 0;
  for (const ch of text) {
    if (ch === "\uFFFD") count += 1;
  }
  return count;
}

// 035: Dosya başındaki BOM işareti ile seçilen kodlama arasında çelişki olup olmadığını tespit eder.
export function detectBomEncodingConflict(
  bytes: Uint8Array,
  selectedEncoding: SupportedEncoding,
): { bom: "utf-8" | "utf-16le" | "utf-16be" | null; conflict: boolean; reason: string | null } {
  let bom: "utf-8" | "utf-16le" | "utf-16be" | null = null;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bom = "utf-8";
  else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) bom = "utf-16le";
  else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) bom = "utf-16be";

  if (!bom) return { bom: null, conflict: false, reason: null };
  if (bom === "utf-8" && selectedEncoding === "utf-8") return { bom, conflict: false, reason: null };
  return {
    bom,
    conflict: true,
    reason: `Dosya ${bom.toUpperCase()} BOM taşıyor ancak seçili kodlama ${selectedEncoding.toUpperCase()}.`,
  };
}

// 036-037: CRLF, LF ve CR satır sonu sayılarını çıkarır ve karışık satır sonunu uyarır.
export function inspectLineEndings(text: string): { crlf: number; lf: number; cr: number; mixed: boolean; dominant: "crlf" | "lf" | "cr" | "none" } {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\r") {
      if (text[i + 1] === "\n") {
        crlf += 1;
        i += 1;
      } else {
        cr += 1;
      }
    } else if (ch === "\n") {
      lf += 1;
    }
  }
  const activeKinds = [crlf > 0, lf > 0, cr > 0].filter(Boolean).length;
  const max = Math.max(crlf, lf, cr);
  const dominant = max === 0 ? "none" : crlf === max ? "crlf" : lf === max ? "lf" : "cr";
  return { crlf, lf, cr, mixed: activeKinds > 1, dominant };
}

// 038: Özgün bayt dizisini değiştirmeden seçilen kaynak kodlamadan yeni bir UTF-8 kopyası üretir.
export function createUtf8Copy(bytes: Uint8Array, sourceEncoding: SupportedEncoding): { text: string; utf8Bytes: Uint8Array; mutatedOriginal: false } {
  let text: string;
  if (sourceEncoding === "windows-1254") {
    text = decodeWindows1254Preview(bytes);
  } else if (sourceEncoding === "latin-1") {
    let out = "";
    for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
    text = out;
  } else {
    text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
  const utf8Bytes = new TextEncoder().encode(text);
  return { text, utf8Bytes, mutatedOriginal: false };
}

// 039: Kodlama dönüşümü öncesi ve sonrasında satır bazında sütun sayısının korunup korunmadığını karşılaştırır.
export function compareColumnCountsAfterTranscode(beforeText: string, afterText: string, delimiter: string): {
  matches: boolean;
  beforeRows: number;
  afterRows: number;
  mismatchedRowIndices: number[];
} {
  const split = (value: string) => value.split(/\r?\n/).filter(line => line.length > 0).map(line => line.split(delimiter).length);
  const before = split(beforeText);
  const after = split(afterText);
  const maxLen = Math.max(before.length, after.length);
  const mismatchedRowIndices: number[] = [];
  for (let i = 0; i < maxLen; i += 1) {
    if (before[i] !== after[i]) mismatchedRowIndices.push(i);
  }
  return {
    matches: before.length === after.length && mismatchedRowIndices.length === 0,
    beforeRows: before.length,
    afterRows: after.length,
    mismatchedRowIndices,
  };
}

// 040: Türkçe karakter içeren metnin UTF-8 kodla/çöz döngüsünde birebir korunduğunu doğrular.
export function verifyTurkishRoundTrip(text: string): { identical: boolean; replacementChars: number; byteLength: number } {
  const encoded = new TextEncoder().encode(text);
  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(encoded);
  return {
    identical: decoded === text,
    replacementChars: countReplacementCharacters(decoded),
    byteLength: encoded.byteLength,
  };
}
