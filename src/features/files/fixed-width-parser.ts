// TASK-0043/031-040: Sabit genişlikli metin önizleme, karakter/bayt konumu ayrımı ve sekme genişliği.
export interface FixedWidthField {
  name: string;
  startChar: number;
  endChar: number;
  trimLeft?: boolean;
  trimRight?: boolean;
}

// 034-035: Sekmeleri genişleterek karakter ve UTF-8 bayt konumlarını ayrı hesaplar.
export function inspectFixedWidthLine(line: string, tabWidth = 4) {
  const expanded = line.replace(/\t/g, " ".repeat(Math.max(1, tabWidth)));
  const chars = Array.from(expanded);
  const byteLength = new TextEncoder().encode(line).byteLength;
  return {
    original: line,
    expanded,
    charLength: chars.length,
    byteLength,
    hasMultibyteChars: byteLength !== Array.from(line).length,
  };
}

// 036: Satırları karakter uzunluğuna göre gruplar.
export function groupLinesByLength(lines: readonly string[]): Record<number, string[]> {
  const groups: Record<number, string[]> = {};
  for (const line of lines) {
    const len = Array.from(line).length;
    groups[len] = groups[len] ?? [];
    groups[len].push(line);
  }
  return groups;
}

// 037, 039-040: Türkçe karakter sırasını koruyarak (Unicode kod noktası bazlı) sabit genişlikli alanları çıkarır.
export function parseFixedWidthFields(line: string, fields: readonly FixedWidthField[]): Record<string, string> {
  const chars = Array.from(line);
  const result: Record<string, string> = {};
  for (const f of fields) {
    let raw = chars.slice(f.startChar, f.endChar).join("");
    if (f.trimLeft !== false) raw = raw.replace(/^\s+/, "");
    if (f.trimRight !== false) raw = raw.replace(/\s+$/, "");
    result[f.name] = raw;
  }
  return result;
}
