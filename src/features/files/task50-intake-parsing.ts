// TASK-0050/0001-0100, 0301-1800: Dosya seçimi etkisi, çakışma çözümü, yükleme kesintisi,
// uygunluk denetimi, CSV/kitap/başlık inceleme, tür/para/oran/takvim/boşluk/tekrar ve kapsam önizleme.

export interface IntakeSelectionItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  accepted: boolean;
  tabularCandidate: boolean;
  sha256?: string;
}

// 0001-0100: Filtreli sepet değişiminin toplam, görünür ve gizli kapsam üzerindeki etkisini ölçer.
export function evaluateSelectionImpact(
  before: readonly IntakeSelectionItem[],
  after: readonly IntakeSelectionItem[],
  searchActive: boolean,
  filterTab: "all" | "tabular",
) {
  const afterTab = after.filter(i => i.tabularCandidate).length;
  const afterDoc = after.length - afterTab;
  const shouldResetTab = filterTab === "tabular" && (afterTab === 0 || afterDoc === 0);
  const shouldResetSearch = searchActive && after.length <= 2;
  const removedIds = before.filter(b => !after.some(a => a.id === b.id)).map(b => b.id);
  const totalBytesBefore = before.reduce((s, i) => s + Math.max(0, i.sizeBytes), 0);
  const totalBytesAfter = after.reduce((s, i) => s + Math.max(0, i.sizeBytes), 0);
  return {
    removedIds,
    shouldResetTab,
    shouldResetSearch,
    totalBytesBefore,
    totalBytesAfter,
    byteDelta: totalBytesAfter - totalBytesBefore,
    remainingCount: after.length,
    tabularCount: afterTab,
    documentOnlyCount: afterDoc,
  };
}

// 0301-0400: Aynı adlı veya aynı içerikli dosya çakışmalarını karar gerektiren gruplara ayırır.
export function resolveFilenameConflicts(items: readonly IntakeSelectionItem[]) {
  const byName = new Map<string, IntakeSelectionItem[]>();
  const byHash = new Map<string, IntakeSelectionItem[]>();
  for (const item of items) {
    const key = item.fileName.trim().toLowerCase();
    const list = byName.get(key) ?? [];
    list.push(item);
    byName.set(key, list);
    if (item.sha256) {
      const hlist = byHash.get(item.sha256) ?? [];
      hlist.push(item);
      byHash.set(item.sha256, hlist);
    }
  }
  const nameCollisions = [...byName.values()].filter(g => g.length > 1).map(g => g.map(i => i.id));
  const duplicateContents = [...byHash.values()].filter(g => g.length > 1).map(g => g.map(i => i.id));
  return {
    hasConflict: nameCollisions.length > 0 || duplicateContents.length > 0,
    nameCollisions,
    duplicateContents,
  };
}

// 0401-0500: Kesilen yüklemenin devam edebilmesi için bayt ve özet tutarlılığını doğrular.
export function validateResumeCheckpoint(input: {
  uploadedBytes: number;
  totalBytes: number;
  expectedSha256: string;
  observedSha256?: string;
}) {
  if (input.totalBytes <= 0 || input.uploadedBytes < 0 || input.uploadedBytes > input.totalBytes) {
    return { resumable: false, reason: "invalid-byte-range" as const, progressPct: 0 };
  }
  if (input.observedSha256 && input.observedSha256 !== input.expectedSha256) {
    return { resumable: false, reason: "hash-mismatch" as const, progressPct: 0 };
  }
  return {
    resumable: input.uploadedBytes < input.totalBytes,
    reason: input.uploadedBytes === input.totalBytes ? "already-complete" as const : null,
    progressPct: Number(((input.uploadedBytes / input.totalBytes) * 100).toFixed(2)),
  };
}

// 0501-0600: Dosya uzantısı, boyut sınırı ve boş dosya kontrolleriyle uygunluk raporu döndürür.
export function inspectFileEligibility(input: {
  fileName: string;
  sizeBytes: number;
  maxBytes: number;
  allowedExts: readonly string[];
}) {
  const ext = input.fileName.includes(".") ? input.fileName.split(".").pop()!.toLowerCase() : "";
  if (!ext || !input.allowedExts.includes(ext)) {
    return { eligible: false, ext, reason: "unsupported-extension" as const };
  }
  if (input.sizeBytes <= 0) return { eligible: false, ext, reason: "empty-file" as const };
  if (input.sizeBytes > input.maxBytes) return { eligible: false, ext, reason: "exceeds-limit" as const };
  return { eligible: true, ext, reason: null };
}

// 0601-0700: CSV metninde BOM, NUL baytı, tırnak dengesi ve baskın ayracı belirler.
export function inspectCsvReadability(rawText: string) {
  const hasBom = rawText.charCodeAt(0) === 0xfeff;
  const hasNul = rawText.includes("\u0000");
  const text = hasBom ? rawText.slice(1) : rawText;
  const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length === 0) {
    return { readable: false, hasBom, hasNul, delimiter: null, unclosedQuote: false, rowCount: 0 };
  }
  const countQuotes = (s: string) => (s.match(/"/g) ?? []).length;
  const unclosedQuote = countQuotes(text) % 2 !== 0;
  const counts = { ",": 0, ";": 0, "\t": 0, "|": 0 };
  for (const ch of lines[0]) {
    if (ch in counts) counts[ch as keyof typeof counts] += 1;
  }
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const delimiter = ranked[0][1] > 0 ? ranked[0][0] : null;
  return {
    readable: !hasNul && !unclosedQuote && delimiter !== null,
    hasBom,
    hasNul,
    delimiter,
    unclosedQuote,
    rowCount: lines.length,
  };
}

// 0701-0800: Çok sayfalı çalışma kitaplarında gizli/boş sayfaları ayırıp indeks sırasını korur.
export function buildWorkbookNavigator(
  sheets: readonly { name: string; index: number; rows: number; hidden?: boolean }[],
) {
  const visible = sheets.filter(s => !s.hidden && s.rows > 0).sort((a, b) => a.index - b.index);
  const empty = sheets.filter(s => !s.hidden && s.rows === 0);
  const hidden = sheets.filter(s => s.hidden);
  return {
    defaultSheet: visible[0]?.name ?? null,
    selectableCount: visible.length,
    emptyNames: empty.map(s => s.name),
    hiddenNames: hidden.map(s => s.name),
    sheets: visible,
  };
}

// 0801-0900: Boş, tekrarlı veya boşluklu sütun başlıklarını deterministik olarak onarır.
export function suggestHeaderRepair(rawHeaders: readonly string[]) {
  const seen = new Map<string, number>();
  const repaired: string[] = [];
  let changedCount = 0;
  for (let i = 0; i < rawHeaders.length; i += 1) {
    const base = rawHeaders[i].trim().replace(/\s+/g, " ") || `Sütun ${i + 1}`;
    const key = base.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    const finalName = count > 1 ? `${base} (${count})` : base;
    if (finalName !== rawHeaders[i]) changedCount += 1;
    repaired.push(finalName);
  }
  return { repaired, changedCount, hasDuplicates: [...seen.values()].some(c => c > 1) };
}

// 0901-1000: Baştaki sıfırlı kimlik kodlarını sayısal ölçü sanmadan sütun türünü çıkarır.
export function inferColumnSemanticType(values: readonly unknown[]): "id" | "number" | "date" | "boolean" | "text" | "empty" {
  const nonEmpty = values.filter(v => v !== null && v !== undefined && String(v).trim() !== "");
  if (nonEmpty.length === 0) return "empty";
  const strs = nonEmpty.map(v => String(v).trim());
  if (strs.some(s => /^0\d+$/.test(s))) return "id";
  if (strs.every(s => /^(true|false|evet|hayır|hayir|0|1)$/i.test(s))) return "boolean";
  if (strs.every(s => /^\d{4}-\d{2}-\d{2}$/.test(s))) return "date";
  if (strs.every(s => /^-?\d+(?:[.,]\d+)?$/.test(s))) return "number";
  return "text";
}

// 1001-1100: Para birimi ifadelerini katı biçimde ayrıştırıp karışık simge veya bozuk gruplamayı reddeder.
export function parseStrictCurrency(raw: string): { ok: boolean; value: number | null; currency: string | null } {
  const text = raw.trim();
  if (!text) return { ok: false, value: null, currency: null };
  const currencyMatch = text.match(/(TRY|TL|₺|USD|\$|EUR|€|GBP|£)/i);
  const currency = currencyMatch
    ? ({ "₺": "TRY", tl: "TRY", $: "USD", "€": "EUR", "£": "GBP" }[currencyMatch[1].toLowerCase()] ?? currencyMatch[1].toUpperCase())
    : null;
  const cleaned = text.replace(/(TRY|TL|₺|USD|\$|EUR|€|GBP|£)/gi, "").trim();
  if (!/^-?\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?$|^-?\d+(?:[.,]\d{1,2})?$/.test(cleaned)) {
    return { ok: false, value: null, currency };
  }
  const normalized = cleaned.includes(",") && cleaned.includes(".")
    ? (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".") ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned.replace(/,/g, ""))
    : cleaned.replace(/\s+/g, "").replace(",", ".");
  const num = Number(normalized);
  return Number.isFinite(num) ? { ok: true, value: num, currency } : { ok: false, value: null, currency };
}

// 1101-1200: Yüzde ve oran metinlerini güvenli ayrıştırır; sıfır payda korumasını uygular.
export function parseStrictRatio(raw: string): { ok: boolean; fraction: number | null; displayPct: number | null } {
  const text = raw.trim();
  if (!text) return { ok: false, fraction: null, displayPct: null };
  if (text.endsWith("%")) {
    const num = Number(text.slice(0, -1).trim().replace(",", "."));
    if (!Number.isFinite(num)) return { ok: false, fraction: null, displayPct: null };
    return { ok: true, fraction: Number((num / 100).toFixed(6)), displayPct: num };
  }
  const frac = text.match(/^(-?\d+(?:[.,]\d+)?)\s*\/\s*(-?\d+(?:[.,]\d+)?)$/);
  if (frac) {
    const num = Number(frac[1].replace(",", "."));
    const den = Number(frac[2].replace(",", "."));
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return { ok: false, fraction: null, displayPct: null };
    const ratio = num / den;
    return { ok: true, fraction: Number(ratio.toFixed(6)), displayPct: Number((ratio * 100).toFixed(2)) };
  }
  return { ok: false, fraction: null, displayPct: null };
}

// 1201-1300: ISO tarihlerini gerçek takvim günü sınırlarıyla (artık yıl dahil) doğrular.
export function interpretCalendarValue(raw: string): { valid: boolean; iso: string | null; quarter: string | null } {
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { valid: false, iso: null, quarter: null };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return { valid: false, iso: null, quarter: null };
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return { valid: false, iso: null, quarter: null };
  }
  return { valid: true, iso: `${m[1]}-${m[2]}-${m[3]}`, quarter: `${year}-Q${Math.ceil(month / 3)}` };
}

// 1301-1400: Boş hücreleri gerçek sıfırdan ayırır ve hesap kapsamındaki etkisini sayar.
export function evaluateBlankPolicy(values: readonly unknown[]) {
  let empty = 0;
  let zero = 0;
  let nonEmpty = 0;
  for (const v of values) {
    if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) {
      empty += 1;
    } else if (v === 0 || (typeof v === "string" && v.trim() === "0")) {
      zero += 1;
      nonEmpty += 1;
    } else {
      nonEmpty += 1;
    }
  }
  return { total: values.length, empty, zero, nonEmpty, missingPct: values.length ? Number(((empty / values.length) * 100).toFixed(2)) : 0 };
}

// 1401-1500: Verilen anahtar sütunlarına göre tam tekrarlı kayıt gruplarını bulur.
export function detectDuplicateRecords(rows: readonly Record<string, unknown>[], keyCols: readonly string[]) {
  const seen = new Map<string, number[]>();
  rows.forEach((row, idx) => {
    const key = keyCols.map(c => String(row[c] ?? "").trim()).join("||");
    const list = seen.get(key) ?? [];
    list.push(idx + 1);
    seen.set(key, list);
  });
  const duplicateGroups = [...seen.entries()]
    .filter(([, idxs]) => idxs.length > 1)
    .map(([key, rowNumbers]) => ({ key, rowNumbers }));
  return { duplicateGroups, duplicateRowCount: duplicateGroups.reduce((s, g) => s + g.rowNumbers.length - 1, 0) };
}

// 1501-1600: Kimlik/kod olmayan sayısal sütunları ölçü adayı olarak önerir.
export function adviseMeasureColumn(columns: readonly { name: string; values: readonly unknown[] }[]) {
  const scored = columns.map((col, index) => {
    const type = inferColumnSemanticType(col.values);
    const idName = /(^id$|_id$|kod|code|sku|barkod|belge)/i.test(col.name);
    const suitable = type === "number" && !idName;
    return { index, name: col.name, type, suitable };
  });
  return { candidates: scored.filter(c => c.suitable), rejectedIds: scored.filter(c => !c.suitable).map(c => c.name) };
}

// 1601-1700: Aşırı yüksek kardinaliteli sütunları gruplama dışı bırakıp uygun kırılımları önerir.
export function adviseGroupColumn(columns: readonly { name: string; values: readonly unknown[] }[], maxGroups = 12) {
  return columns.map((col, index) => {
    const distinct = new Set(col.values.map(v => String(v ?? "").trim()).filter(Boolean)).size;
    return { index, name: col.name, distinct, recommended: distinct >= 2 && distinct <= maxGroups };
  });
}

// 1701-1800: Analiz başlatmadan önce satır, kaynak ve birim kapsamının dürüst önizlemesini oluşturur.
export function buildPreRunScopePreview(input: {
  sourceCount: number;
  includedRows: number;
  excludedEmptyRows: number;
  unit: string | null;
  groupCount: number;
}) {
  return {
    sourceCount: Math.max(0, input.sourceCount),
    includedRows: Math.max(0, input.includedRows),
    excludedEmptyRows: Math.max(0, input.excludedEmptyRows),
    unit: input.unit || null,
    groupCount: Math.max(0, input.groupCount),
    ready: input.sourceCount > 0 && input.includedRows > 0,
  };
}
