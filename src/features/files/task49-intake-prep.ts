// TASK-0049/0001-0300 (Paket 1-10): Dosya sepeti, kaynak karar günlüğü, okunamayan belgeler,
// ayraç önizleme karşılaştırması, sayfa kapsamı, açık ölçü/grup seçimi, çoklu sütun koordinatı,
// kapsam fişi ve hazırlıktan yeniden başlama yardımcıları.

export interface CartFileRecord {
  id: string;
  fileName: string;
  sizeBytes: number;
  ext: string;
  category: "Tablo" | "Belge" | "Sunum" | "Veri" | "Görsel";
  sha256?: string;
  accepted: boolean;
  tabularCandidate: boolean;
  rejectionReason?: string;
  alias?: string;
}

export interface DecisionLogEntry {
  sourceId: string;
  sha256: string;
  decision: "accepted" | "rejected" | "pinned" | "replaced";
  reason: string;
  at: number;
}

// 0049/0001-0030: Filtreye göre görünür/gizli sayıları, uzantı dağılımını ve 0 bayt korumasını hesaplar.
export function computeFilteredCartView<T extends CartFileRecord>(
  items: readonly T[],
  opts: { tab: "all" | "tabular"; query?: string; sortAsc?: boolean; extFilter?: string | null; locale?: string },
) {
  const locale = opts.locale ?? "tr";
  const accepted = items.filter(i => i.accepted);
  const tabularCount = accepted.filter(i => i.tabularCandidate).length;
  const docOnlyCount = accepted.length - tabularCount;
  // Son tablo veya son belge kaldırılınca süzgeç otomatik olarak "all" kapsamına döner.
  const effectiveTab: "all" | "tabular" = opts.tab === "tabular" && tabularCount > 0 && docOnlyCount > 0 ? "tabular" : "all";
  const extCounts: Record<string, number> = {};
  for (const item of accepted) {
    const key = item.ext.toLowerCase() || "unknown";
    extCounts[key] = (extCounts[key] ?? 0) + 1;
  }
  const effectiveExt = opts.extFilter && extCounts[opts.extFilter.toLowerCase()] ? opts.extFilter.toLowerCase() : null;
  const q = (opts.query ?? "").trim().toLocaleLowerCase(locale);

  let visible = accepted.filter(item => {
    if (effectiveTab === "tabular" && !item.tabularCandidate) return false;
    if (effectiveExt && item.ext.toLowerCase() !== effectiveExt) return false;
    if (q && !item.fileName.toLocaleLowerCase(locale).includes(q) && !(item.alias ?? "").toLocaleLowerCase(locale).includes(q)) return false;
    return true;
  });

  if (opts.sortAsc) {
    visible = [...visible].sort((a, b) => a.fileName.localeCompare(b.fileName, locale) || accepted.indexOf(a) - accepted.indexOf(b));
  }

  return {
    effectiveTab,
    effectiveExt,
    visible,
    visibleCount: visible.length,
    visibleBytes: visible.reduce((sum, i) => sum + Math.max(0, i.sizeBytes), 0),
    hiddenCount: Math.max(0, accepted.length - visible.length),
    totalAcceptedCount: accepted.length,
    totalAcceptedBytes: accepted.reduce((sum, i) => sum + Math.max(0, i.sizeBytes), 0),
    rejectedCount: items.length - accepted.length,
    extCounts,
  };
}

// 0049/0009, 0019: Çıkarılan kaydı önceki komşu silinmişse geçerli en yakın sıraya geri döndürür.
export function restoreRemovedAtValidIndex<T extends { id: string }>(
  current: readonly T[],
  removed: T,
  previousIndex: number,
  previousNeighborId?: string | null,
): T[] {
  const copy = [...current];
  if (previousNeighborId) {
    const neighborIdx = copy.findIndex(item => item.id === previousNeighborId);
    if (neighborIdx >= 0) {
      copy.splice(neighborIdx + 1, 0, removed);
      return copy;
    }
  }
  const safeIndex = Math.max(0, Math.min(copy.length, previousIndex));
  copy.splice(safeIndex, 0, removed);
  return copy;
}

// 0049/0031-0060: Kaynak içeriği değiştiğinde eski sabitleme/kabul kararını düşürür.
export function resolveSourceDecision(
  entries: readonly DecisionLogEntry[],
  source: { sourceId: string; sha256: string },
) {
  const matching = entries.filter(e => e.sourceId === source.sourceId && e.sha256 === source.sha256);
  const latest = matching.sort((a, b) => b.at - a.at)[0] ?? null;
  const staleEntries = entries.filter(e => e.sourceId === source.sourceId && e.sha256 !== source.sha256);
  return {
    activeDecision: latest,
    pinned: latest?.decision === "pinned",
    hasStalePriorDecision: staleEntries.length > 0,
    requiresReconfirmation: latest === null && staleEntries.length > 0,
  };
}

// 0049/0061-0090: Reddedilen dosyaları teknik yığın izi göstermeden gruplayıp hazır devam kapsamını üretir.
export function groupUnreadableFiles(items: readonly CartFileRecord[]) {
  const valid = items.filter(i => i.accepted);
  const rejected = items.filter(i => !i.accepted);
  const groups = new Map<string, string[]>();
  for (const r of rejected) {
    const key = r.rejectionReason ?? "unsupported-format";
    const list = groups.get(key) ?? [];
    list.push(r.fileName);
    groups.set(key, list);
  }
  return {
    canContinueWithValid: valid.length > 0,
    validIds: valid.map(v => v.id),
    excludedIds: rejected.map(r => r.id),
    groupedReasons: [...groups.entries()].map(([reason, fileNames]) => ({ reason, count: fileNames.length, fileNames })),
  };
}

// 0049/0091-0120: Tırnak içi ayraçları koruyarak iki ayraç adayını kayıpsızlık açısından karşılaştırır.
export function compareDelimiterCandidates(sampleText: string, leftDelim: "," | ";", rightDelim: "," | ";") {
  const parseLine = (line: string, delim: string) => {
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === "\"") {
        if (inQuotes && line[i + 1] === "\"") {
          cur += "\"";
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        cells.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur);
    return cells;
  };
  const lines = sampleText.split(/\r?\n/).filter(l => l.length > 0);
  const score = (delim: string) => {
    if (lines.length === 0) return { delim, colCounts: [] as number[], consistent: false, singleRow: true };
    const counts = lines.map(l => parseLine(l, delim).length);
    const consistent = counts.every(c => c === counts[0]) && counts[0] >= 2;
    return { delim, colCounts: counts, consistent, singleRow: lines.length === 1, firstRow: parseLine(lines[0], delim) };
  };
  const left = score(leftDelim);
  const right = score(rightDelim);
  const recommended = left.consistent && !right.consistent ? leftDelim : right.consistent && !left.consistent ? rightDelim : null;
  return { left, right, recommended };
}

// 0049/0121-0150: Gizli/boş sayfaları ayırırken özgün 1-tabanlı sayfa numaralarını korur.
export function summarizeWorkbookSheetScope(
  sheets: readonly { originalIndex: number; name: string; rowCount: number; hidden?: boolean; columns: readonly string[] }[],
) {
  const visible = sheets.filter(s => !s.hidden);
  const nonEmpty = visible.filter(s => s.rowCount > 0);
  const empty = visible.filter(s => s.rowCount === 0);
  const sharedColumns = visible.length > 1
    ? visible[0].columns.filter(col => visible.every(s => s.columns.includes(col)))
    : [];
  const byDensity = [...visible].sort((a, b) => b.rowCount - a.rowCount || a.originalIndex - b.originalIndex);
  return { visibleCount: visible.length, nonEmpty, empty, sharedColumns, byDensity };
}

// 0049/0151-0180: Kimlik kodlarını ("001") sayısal ölçüden ayırıp gerçek sıfır ile boşu korur.
export function evaluateMeasureColumn(values: readonly unknown[], columnName: string) {
  const idLikeHeader = /(^id$|_id$|kod|code|belge|sku|barkod)/i.test(columnName.trim());
  let validCount = 0;
  let zeroCount = 0;
  let negativeCount = 0;
  let missingCount = 0;
  let invalidCount = 0;
  let leadingZeroCount = 0;
  let total = 0;

  for (const raw of values) {
    if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
      missingCount += 1;
      continue;
    }
    if (typeof raw === "string" && /^0\d+$/.test(raw.trim())) {
      leadingZeroCount += 1;
      invalidCount += 1;
      continue;
    }
    const num = typeof raw === "number" ? raw : Number(String(raw).trim().replace(",", "."));
    if (!Number.isFinite(num)) {
      invalidCount += 1;
      continue;
    }
    validCount += 1;
    total += num;
    if (Object.is(num, -0) || num === 0) zeroCount += 1;
    else if (num < 0) negativeCount += 1;
  }

  return {
    likelyIdColumn: idLikeHeader || leadingZeroCount > 0,
    validCount,
    zeroCount,
    negativeCount,
    missingCount,
    invalidCount,
    leadingZeroCount,
    total: validCount > 0 ? Number(total.toFixed(6)) : null,
    suitabilityPct: values.length > 0 ? Number(((validCount / values.length) * 100).toFixed(2)) : null,
  };
}

// 0049/0181-0210: Boş grupları metin olarak "Boş" adını taşıyan gruptan ayrı sayar.
export function summarizeGroupsDistinct(values: readonly unknown[], caseSensitive = true) {
  let emptyCount = 0;
  const counts = new Map<string, number>();
  for (const raw of values) {
    if (raw === null || raw === undefined || String(raw).trim() === "") {
      emptyCount += 1;
      continue;
    }
    const text = String(raw).trim();
    const key = caseSensitive ? text : text.toLocaleLowerCase("tr");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const ranked = [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "tr"));
  return {
    emptyCount,
    distinctNamedCount: ranked.length,
    singletons: ranked.filter(g => g.count === 1),
    ranked,
  };
}

// 0049/0211-0240: A, C, AA gibi çok harfli sütun koordinatlarını karışmadan etiketler.
export function disambiguateColumnsWithLetters(columns: readonly string[]) {
  const letterOf = (idx: number) => {
    let n = idx;
    let out = "";
    while (n >= 0) {
      out = String.fromCharCode((n % 26) + 65) + out;
      n = Math.floor(n / 26) - 1;
    }
    return out;
  };
  return columns.map((name, idx) => ({
    index: idx,
    letter: letterOf(idx),
    rawName: name,
    displayLabel: `${letterOf(idx)} · ${name}`,
  }));
}

// 0049/0241-0270: Önizleme yüzdesini tam sayı sınırlarıyla üretir; payda yoksa oran gizlenir.
export function buildScopeReceipt(input: {
  sampleRowCount: number;
  totalRowCount: number | null;
  skippedHeaderRows: number;
  includedSourceIds: readonly string[];
  unit: string | null;
}) {
  const isPartial = input.totalRowCount !== null && input.sampleRowCount < input.totalRowCount;
  const previewPct = input.totalRowCount !== null && input.totalRowCount > 0
    ? Number(((input.sampleRowCount / input.totalRowCount) * 100).toFixed(2))
    : null;
  return {
    sampleRowCount: input.sampleRowCount,
    totalRowCount: input.totalRowCount,
    skippedHeaderRows: Math.max(0, input.skippedHeaderRows),
    includedSourceIds: [...input.includedSourceIds],
    unit: input.unit,
    isPartial,
    previewPct,
  };
}

// 0049/0271-0300: Hazırlıktan yeniden başlamada yalnız eksik adımları ve korunan dosyaları döndürür.
export function planRestartFromPrep(input: {
  preservedSourceIds: readonly string[];
  completedSteps: readonly string[];
  allSteps: readonly string[];
}) {
  const done = new Set(input.completedSteps);
  const remainingSteps = input.allSteps.filter(s => !done.has(s));
  return {
    preservedCount: input.preservedSourceIds.length,
    nextStep: remainingSteps[0] ?? null,
    remainingSteps,
    readyToRun: remainingSteps.length === 0 && input.preservedSourceIds.length > 0,
  };
}
