// TASK-0047/001-100: Çalışma başlangıcı, kaynak sepeti, eksik dosya bulma, başlık sözlüğü,
// dosya parmak izi, veri türü önizlemesi, bölgesel sayı okuma, takvim birleştirme, satır sınıfı ve hazırlık özeti.
import { isValidIsoCalendarDate } from "./strict-table-values";

export type WorkspaceMode = "single" | "bundle";

export interface WorkspaceEntry {
  id: string;
  mode: WorkspaceMode;
  ownerUid: string;
  isSample: boolean;
  started: boolean;
  readyFiles: string[];
  requiredFields: string[];
  active: boolean;
}

// 0047/001-010: Oturum ve hesap yalıtımlı çalışma başlangıcı deposu.
export function createWorkspaceSessionStore(initialUid: string) {
  let uid = initialUid;
  let lastMode: WorkspaceMode = "single";
  let lastActiveId: string | null = null;
  const entries = new Map<string, WorkspaceEntry>();

  const owned = () => [...entries.values()].filter(e => e.ownerUid === uid);

  return {
    switchAccount(nextUid: string) {
      uid = nextUid;
      lastActiveId = null;
    },
    start(id: string, mode: WorkspaceMode, requiredFields: readonly string[], isSample = false) {
      for (const e of owned()) e.active = false;
      const entry: WorkspaceEntry = {
        id,
        mode,
        ownerUid: uid,
        isSample,
        started: true,
        readyFiles: [],
        requiredFields: [...requiredFields],
        active: true,
      };
      entries.set(id, entry);
      lastMode = mode;
      lastActiveId = id;
      return entry;
    },
    addUnstartedDraft(id: string, mode: WorkspaceMode) {
      entries.set(id, { id, mode, ownerUid: uid, isSample: false, started: false, readyFiles: [], requiredFields: [], active: false });
    },
    discardUnstarted() {
      for (const [k, v] of entries.entries()) {
        if (v.ownerUid === uid && !v.started) entries.delete(k);
      }
    },
    transitionSampleToBlank(id: string) {
      const e = entries.get(id);
      if (!e || e.ownerUid !== uid) return null;
      e.isSample = false;
      e.readyFiles = [];
      return e;
    },
    closeSample(id: string) {
      const e = entries.get(id);
      if (e && e.ownerUid === uid && e.isSample) {
        entries.delete(id);
        if (lastActiveId === id) lastActiveId = null;
      }
    },
    returnToStartKeepingFiles(id: string) {
      const e = entries.get(id);
      if (!e || e.ownerUid !== uid) return [];
      e.active = false;
      return [...e.readyFiles];
    },
    jumpToLast() {
      if (!lastActiveId) return null;
      const e = entries.get(lastActiveId);
      return e && e.ownerUid === uid ? e : null;
    },
    listForAccount: owned,
    getLastMode: () => lastMode,
  };
}

export interface BasketFileInput {
  relativePath: string;
  sizeBytes: number;
  selected?: boolean;
}

const SUPPORTED_EXT_RE = /\.(csv|xlsx|pdf|png|jpg|jpeg)$/i;
const TEMP_OFFICE_RE = /(?:^|\/)(?:~\$|~WRD|\.DS_Store|Thumbs\.db)/i;

// 0047/011-020: Klasör yolunu dışarı sızdırmadan desteklenen dosyaları süzer ve aynı adlıları yerel etiketle ayırır.
export function scanSourceBasket(
  files: readonly BasketFileInput[],
  options: { includeSubfolders?: boolean; supportsFolderPicker?: boolean } = {},
) {
  const includeSubfolders = options.includeSubfolders ?? true;
  const fallbackMultiSelect = options.supportsFolderPicker === false;
  const filtered: Array<{ id: string; name: string; label: string; sizeBytes: number; selected: boolean }> = [];
  let tempSkipped = 0;
  const nameCounts = new Map<string, number>();

  for (const f of files) {
    const cleanRel = f.relativePath.replace(/^\/+/, "").replace(/\\/g, "/");
    if (!includeSubfolders && cleanRel.includes("/")) continue;
    if (TEMP_OFFICE_RE.test(cleanRel)) {
      tempSkipped += 1;
      continue;
    }
    const base = cleanRel.split("/").pop() ?? cleanRel;
    if (!SUPPORTED_EXT_RE.test(base)) continue;
    nameCounts.set(base.toLowerCase(), (nameCounts.get(base.toLowerCase()) ?? 0) + 1);
  }

  const seenIdx = new Map<string, number>();
  for (const f of files) {
    const cleanRel = f.relativePath.replace(/^\/+/, "").replace(/\\/g, "/");
    if (!includeSubfolders && cleanRel.includes("/")) continue;
    if (TEMP_OFFICE_RE.test(cleanRel) || !SUPPORTED_EXT_RE.test(cleanRel)) continue;
    const base = cleanRel.split("/").pop() ?? cleanRel;
    const lower = base.toLowerCase();
    const total = nameCounts.get(lower) ?? 1;
    const nextIdx = (seenIdx.get(lower) ?? 0) + 1;
    seenIdx.set(lower, nextIdx);
    filtered.push({
      id: `local-${nextIdx}-${lower}`,
      name: base,
      label: total > 1 ? `${base} (#${nextIdx})` : base,
      sizeBytes: Math.max(0, f.sizeBytes),
      selected: f.selected ?? true,
    });
  }

  const selectedItems = filtered.filter(i => i.selected);
  return {
    items: filtered,
    tempSkipped,
    fallbackMultiSelect,
    totalSelectedBytes: selectedItems.reduce((s, i) => s + i.sizeBytes, 0),
    emptyMessage: filtered.length === 0 ? "Bu klasörde desteklenen belge bulunamadı." : null,
  };
}

// 0047/021-030: Eksik dosya yerine seçilen adayı yalnız ada göre değil başlık uyumuna göre geçici değerlendirir.
export function evaluateReplacementCandidate(input: {
  expectedHeaders: readonly string[];
  candidateHeaders: readonly string[];
  expectedUnit?: string;
  candidateUnit?: string;
  candidateSheets?: readonly string[];
  expectedSheet?: string;
  prevRowCount: number;
  nextRowCount: number;
  keepAlias?: boolean;
  oldAlias: string;
  newName: string;
  firstDependentStep: string;
}) {
  const norm = (s: string) => s.normalize("NFKC").toLocaleLowerCase("tr-TR").trim();
  const expSet = new Set(input.expectedHeaders.map(norm));
  const candSet = new Set(input.candidateHeaders.map(norm));
  const matched = [...expSet].filter(h => candSet.has(h));
  const headerScore = expSet.size > 0 ? Number((matched.length / expSet.size).toFixed(4)) : 0;
  const sheetMissing = Boolean(input.expectedSheet && !(input.candidateSheets ?? []).includes(input.expectedSheet));
  const unitChanged = Boolean(input.expectedUnit && input.candidateUnit && input.expectedUnit !== input.candidateUnit);
  const matchedOk = headerScore > 0 && !sheetMissing;
  return {
    firstDependentStep: input.firstDependentStep,
    autoBoundByNameOnly: false,
    headerScore,
    matchedHeaders: matched,
    sheetMissing,
    availableSheets: sheetMissing ? [...(input.candidateSheets ?? [])] : [],
    unitChanged,
    rowDelta: input.nextRowCount - input.prevRowCount,
    stagedTemporarily: matchedOk,
    targetKeptOpen: !matchedOk,
    displayAlias: input.keepAlias ? input.oldAlias : input.newName,
  };
}

// 0047/031-040: Rol bazlı başlık sözlüğü; aksan farklarını, kısaltmaları ve reddedilen önerileri izler.
export function createHeaderDictionary() {
  const aliasesByRole = new Map<string, Set<string>>();
  const abbreviations = new Map<string, Set<string>>();
  const rejected = new Set<string>();

  const stripAccent = (s: string) => s.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("tr-TR").trim();

  return {
    registerAlias(role: string, alias: string) {
      if (!aliasesByRole.has(role)) aliasesByRole.set(role, new Set());
      aliasesByRole.get(role)!.add(alias);
    },
    registerAbbreviation(shortForm: string, expansion: string) {
      if (!abbreviations.has(shortForm)) abbreviations.set(shortForm, new Set());
      abbreviations.get(shortForm)!.add(expansion);
    },
    rejectSuggestion(role: string, header: string) {
      rejected.add(`${role}::${header}`);
    },
    suggest(header: string) {
      const hNorm = stripAccent(header);
      const isQtyLike = /adet|miktar|qty|count/i.test(hNorm);
      const isAmtLike = /tutar|fiyat|gelir|amount|price/i.test(hNorm);
      const results: Array<{ role: string; confidence: number; reason: string; needsManualConfirm: boolean }> = [];
      for (const [role, set] of aliasesByRole.entries()) {
        if (rejected.has(`${role}::${header}`)) continue;
        // 040: Adet ve tutar rollerini birbirine karıştırmaz.
        if (isQtyLike && /amount|tutar/i.test(role)) continue;
        if (isAmtLike && /qty|adet/i.test(role)) continue;
        for (const alias of set) {
          if (alias.toLocaleLowerCase("tr-TR") === header.toLocaleLowerCase("tr-TR")) {
            results.push({ role, confidence: 1, reason: "exact", needsManualConfirm: false });
          } else if (stripAccent(alias) === hNorm) {
            results.push({ role, confidence: 0.85, reason: "accent-diff", needsManualConfirm: true });
          } else if (hNorm.includes(stripAccent(alias)) || stripAccent(alias).includes(hNorm)) {
            results.push({ role, confidence: 0.5, reason: "near-spelling", needsManualConfirm: true });
          }
        }
      }
      return results.sort((a, b) => b.confidence - a.confidence);
    },
    getExpansions: (shortForm: string) => [...(abbreviations.get(shortForm) ?? [])],
    compareRecords: (roleA: string, roleB: string) => ({
      roleA,
      roleB,
      aliasesA: [...(aliasesByRole.get(roleA) ?? [])],
      aliasesB: [...(aliasesByRole.get(roleB) ?? [])],
      merged: false,
    }),
  };
}

// 0047/041-050: Yalnız bellekte çalışan, sıra bağımsız ve iptal edilebilir içerik parmak izi karşılaştırıcısı.
export function compareTableFingerprints(
  left: { name: string; headers: readonly string[]; rows: readonly (readonly string[])[]; encoding?: string },
  right: { name: string; headers: readonly string[]; rows: readonly (readonly string[])[]; encoding?: string },
  options: { previewLimit?: number; signal?: AbortSignal } = {},
) {
  if (options.signal?.aborted) return { aborted: true, storedOnDisk: false };
  const limit = options.previewLimit ?? 1000;
  const trimTrailingEmpty = (arr: readonly string[]) => {
    const out = [...arr];
    while (out.length > 0 && out[out.length - 1] === "") out.pop();
    return out;
  };
  const normLeftHeaders = trimTrailingEmpty(left.headers);
  const normRightHeaders = trimTrailingEmpty(right.headers);
  const trailingEmptyColDiff = Math.abs(left.headers.length - right.headers.length) > 0
    && JSON.stringify(normLeftHeaders) === JSON.stringify(normRightHeaders);

  const lRows = left.rows.slice(0, limit).map(r => JSON.stringify(r.map(c => c.normalize("NFC"))));
  const rRows = right.rows.slice(0, limit).map(r => JSON.stringify(r.map(c => c.normalize("NFC"))));
  const lCounts = new Map<string, number>();
  const rCounts = new Map<string, number>();
  for (const k of lRows) lCounts.set(k, (lCounts.get(k) ?? 0) + 1);
  for (const k of rRows) rCounts.set(k, (rCounts.get(k) ?? 0) + 1);

  const sameMultiset = lRows.length === rRows.length && [...lCounts.entries()].every(([k, c]) => rCounts.get(k) === c);
  const sameOrder = sameMultiset && lRows.every((row, i) => row === rRows[i]);
  const headersEqual = JSON.stringify(left.headers) === JSON.stringify(right.headers);
  const duplicateRowCountLeft = lRows.length - lCounts.size;
  const duplicateRowCountRight = rRows.length - rCounts.size;

  return {
    aborted: false,
    storedOnDisk: false,
    sameName: left.name === right.name,
    headersEqual,
    contentEqual: sameMultiset && headersEqual,
    headerOnlyDiff: sameMultiset && !headersEqual,
    orderChangedOnly: sameMultiset && !sameOrder,
    duplicateRowCountDiff: duplicateRowCountRight - duplicateRowCountLeft,
    trailingEmptyColDiff,
    encodingDiff: (left.encoding ?? "utf-8") !== (right.encoding ?? "utf-8") && sameMultiset,
    previewBounded: left.rows.length > limit || right.rows.length > limit,
  };
}

// 0047/051-060: Dönüşüm öncesi ham/biçimli karşılaştırma, kayıp satır sayacı ve kod ("0008") koruması.
export function previewColumnTypeConversion(
  values: readonly string[],
  targetType: "number" | "code" | "date",
  options: { trimWhitespace?: boolean } = {},
) {
  let lossCount = 0;
  let firstBrokenIndex: number | null = null;
  let textStoredNumberCount = 0;
  let looksLikeLeadingZeroCode = false;

  const preview = values.map((raw, idx) => {
    const work = options.trimWhitespace ? raw.trim() : raw;
    if (/^0\d+$/.test(work)) looksLikeLeadingZeroCode = true;
    if (/^-?\d+(?:\.\d+)?$/.test(work) && raw !== work) textStoredNumberCount += 1;

    let formatted: string | number | null = work;
    let valid = true;
    if (targetType === "number") {
      if (!/^-?\d+(?:\.\d+)?$/.test(work)) { valid = false; formatted = null; }
      else formatted = Number(work);
    } else if (targetType === "date") {
      if (!isValidIsoCalendarDate(work)) { valid = false; formatted = null; }
    } else {
      formatted = raw; // "0008" kod rolünde baştaki sıfırlarla korunur.
    }
    if (!valid) {
      lossCount += 1;
      if (firstBrokenIndex === null) firstBrokenIndex = idx;
    }
    return { rowIndex: idx, raw, formatted, valid, visualKind: valid ? "converted" : "broken" };
  });

  return { targetType, preview, lossCount, firstBrokenIndex, textStoredNumberCount, looksLikeLeadingZeroCode };
}

// 0047/061-070: Apostrof, ince boşluk, Unicode eksi, sondaki eksi ve yüzde dahil bölgesel sayı ayrıştırıcı.
export function parseRegionalNumber(
  raw: string,
  options: { locale?: "tr" | "en" | "de" | "ch"; zeroDecimalCurrency?: boolean; confirmTrailingMinus?: boolean } = {},
) {
  const original = raw.trim();
  const hasUnicodeMinus = original.includes("\u2212");
  const normalizedMinus = original.replace(/\u2212/g, "-");
  const hasTrailingMinus = /^[\d.,'\u2009\u00A0\s]+-$/.test(normalizedMinus);
  if (hasTrailingMinus && !options.confirmTrailingMinus) {
    return { ok: false, reason: "confirm-trailing-minus", value: null, hasUnicodeMinus, ambiguous: false, precisionPrompt: false };
  }
  let body = hasTrailingMinus ? `-${normalizedMinus.slice(0, -1).trim()}` : normalizedMinus;
  const isPercent = body.includes("%");
  body = body.replace(/%/g, "").trim();
  // Apostrof ve ince boşluk binlik ayıracı temizlenir.
  const compact = body.replace(/[\u2009\u00A0']/g, "");
  if (!/^-?\d+(?:[.,]\d+)*$/.test(compact)) {
    return { ok: false, reason: "invalid-grouping", value: null, hasUnicodeMinus, ambiguous: false, precisionPrompt: false };
  }
  // Tek ayraçlı ve tam 3 basamaklı desen (ör. "1.234" veya "1,234") belirsizdir.
  const singleSep = /^-?\d{1,3}([.,])\d{3}$/.exec(compact);
  if (singleSep && !options.locale) {
    return { ok: false, reason: "ambiguous-separator", value: null, hasUnicodeMinus, ambiguous: true, precisionPrompt: false };
  }

  let canonical = compact;
  const hasDot = compact.includes(".");
  const hasComma = compact.includes(",");
  if (hasDot && hasComma) {
    const lastDot = compact.lastIndexOf(".");
    const lastComma = compact.lastIndexOf(",");
    if (lastComma > lastDot) canonical = compact.replace(/\./g, "").replace(",", ".");
    else canonical = compact.replace(/,/g, "");
  } else if (hasComma) {
    canonical = options.locale === "en" || options.locale === "ch" ? compact.replace(/,/g, "") : compact.replace(",", ".");
  } else if (hasDot && (options.locale === "tr" || options.locale === "de") && singleSep) {
    canonical = compact.replace(/\./g, "");
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(canonical)) {
    return { ok: false, reason: "invalid-grouping", value: null, hasUnicodeMinus, ambiguous: false, precisionPrompt: false };
  }
  const num = Number(canonical);
  const precisionPrompt = Boolean(options.zeroDecimalCurrency && canonical.includes("."));
  return {
    ok: Number.isFinite(num),
    reason: null,
    value: isPercent ? Number((num / 100).toFixed(6)) : num,
    isPercent,
    hasUnicodeMinus,
    ambiguous: false,
    precisionPrompt,
  };
}

const TR_MONTHS: Record<string, number> = {
  oca: 1, şub: 2, sub: 2, mar: 3, nis: 4, may: 5, haz: 6, tem: 7, ağu: 8, agu: 8, eyl: 9, eki: 10, kas: 11, ara: 12,
};

// 0047/071-080: Yıl/Ay/Gün birleştirme, Türkçe ay kısaltması, ISO hafta-53 sınırı ve gün adı uyuşmazlık denetimi.
export function assembleCalendarField(input: {
  year?: number | string;
  month?: number | string;
  day?: number | string;
  isoWeek?: number;
  isoWeekYear?: number;
  twoDigitCenturyBase?: number;
  time?: string;
  expectedWeekday?: number;
}) {
  if (input.isoWeek && input.isoWeekYear) {
    // ISO hafta 1, 4 Ocak'ı içeren haftadır.
    const jan4 = new Date(Date.UTC(input.isoWeekYear, 0, 4));
    const dayOfWeek = jan4.getUTCDay() || 7;
    const monday = new Date(jan4.getTime() + ((input.isoWeek - 1) * 7 - (dayOfWeek - 1)) * 86_400_000);
    const sunday = new Date(monday.getTime() + 6 * 86_400_000);
    return {
      ok: true,
      kind: "iso-week" as const,
      weekYear: input.isoWeekYear,
      calendarYear: monday.getUTCFullYear(),
      startIso: monday.toISOString().slice(0, 10),
      endIso: sunday.toISOString().slice(0, 10),
      timePart: input.time ?? null,
    };
  }

  let y = Number(input.year);
  if (Number.isFinite(y) && y < 100) {
    if (input.twoDigitCenturyBase === undefined) {
      return { ok: false, reason: "two-digit-year-needs-range", iso: null };
    }
    y = input.twoDigitCenturyBase + y;
  }
  const m = typeof input.month === "string" && /[a-zçğıöşü]/i.test(input.month)
    ? TR_MONTHS[input.month.trim().toLocaleLowerCase("tr-TR").slice(0, 3)] ?? NaN
    : Number(input.month);

  if (input.day === undefined || input.day === "") {
    if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return { ok: false, reason: "invalid-month", iso: null };
    return { ok: true, kind: "month-only" as const, iso: `${y}-${String(m).padStart(2, "0")}`, addedFakeDay: false, timePart: input.time ?? null };
  }

  const d = Number(input.day);
  const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (!isValidIsoCalendarDate(iso)) return { ok: false, reason: "invalid-date", iso: null };
  const actualWeekday = new Date(`${iso}T00:00:00Z`).getUTCDay();
  const weekdayMismatch = input.expectedWeekday !== undefined && actualWeekday !== input.expectedWeekday;
  return { ok: true, kind: "date" as const, iso, weekdayMismatch, timePart: input.time ?? null, sources: ["year", "month", "day"] };
}

export type ReportRowClass = "transaction" | "section-header" | "subtotal" | "grand-total" | "repeated-header" | "page-number" | "description" | "signature";

// 0047/081-090: Alt toplam, genel toplam, sayfa no ve imza satırlarını hareket toplamından ayırır.
export function classifyReportRows(
  rows: readonly { id: string; text: string; amount: number | null; override?: ReportRowClass }[],
) {
  const seenHeaders = new Set<string>();
  const classified: Array<{ id: string; kind: ReportRowClass; amount: number | null; parentId: string | null }> = [];
  let lastTxnId: string | null = null;

  for (const r of rows) {
    const low = r.text.toLocaleLowerCase("tr-TR").trim();
    let kind: ReportRowClass = r.override ?? "transaction";
    if (!r.override) {
      if (/^sayfa\s*\d+/i.test(low) || /^page\s*\d+/i.test(low)) kind = "page-number";
      else if (/genel toplam|grand total/.test(low)) kind = "grand-total";
      else if (/ara toplam|alt toplam|subtotal/.test(low)) kind = "subtotal";
      else if (/imza|signature|onaylayan/.test(low)) kind = "signature";
      else if (r.amount === null && low.startsWith("bölüm")) kind = "section-header";
      else if (r.amount === null && seenHeaders.has(low)) kind = "repeated-header";
      else if (r.amount === null) kind = "description";
    }
    if (kind === "section-header" || kind === "description") seenHeaders.add(low);
    const parentId = kind === "description" ? lastTxnId : null;
    if (kind === "transaction") lastTxnId = r.id;
    classified.push({ id: r.id, kind, amount: r.amount, parentId });
  }

  const validTransactions = classified.filter(c => c.kind === "transaction");
  const validTotal = Number(validTransactions.reduce((s, c) => s + (c.amount ?? 0), 0).toFixed(2));
  const dataRowCount = classified.filter(c => c.kind !== "page-number" && c.kind !== "signature").length;
  return { classified, validTransactionCount: validTransactions.length, dataRowCount, validTotal };
}

// 0047/091-100: Dosyadan hesaba kalan adımları önem ve toplam etkisine göre sıralayan yerel hazırlık özeti.
export function buildPreparationSummary(input: {
  steps: readonly { id: string; role: string; ready: boolean; severity: number; affectsTotal: boolean; calcName: string }[];
  recentChanges: readonly string[];
}) {
  const pending = input.steps
    .filter(s => !s.ready)
    .sort((a, b) => Number(b.affectsTotal) - Number(a.affectsTotal) || b.severity - a.severity);
  const ready = input.steps.filter(s => s.ready);
  return {
    localOnlyCostZero: true,
    networkRequestsMade: 0,
    readyCount: ready.length,
    pendingCount: pending.length,
    firstBlockerId: pending[0]?.id ?? null,
    orderedPending: pending,
    readyItems: ready,
    recentChanges: [...input.recentChanges],
  };
}
