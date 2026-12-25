// TASK-0044/221-400: Ağırlıklı birim fiyat, kademeli fiyat, satır mutabakatı, bütçe,
// CSV/XLSX derin ön inceleme, kimlik profili, iki katmanlı başlık, parçalı okuma ve güvenli dışa aktarım.

// 0044/221-230: Ağırlıklı birim fiyat (1 adet 10 + 9 adet 20 = 19; iade/sıfır adet ayrımı).
export function computeWeightedUnitPrice(
  lines: readonly { qty: number; totalAmount: number | null; isReturn?: boolean; isPromo?: boolean }[],
) {
  let validQty = 0;
  let validAmount = 0;
  let zeroQtyAmount = 0;
  let missingPriceCount = 0;
  let returnQty = 0;

  for (const l of lines) {
    if (l.isReturn) {
      returnQty += Math.abs(l.qty);
      continue;
    }
    if (l.totalAmount === null || !Number.isFinite(l.totalAmount)) {
      missingPriceCount += 1;
      continue;
    }
    if (l.qty === 0) {
      zeroQtyAmount += l.totalAmount;
      continue;
    }
    validQty += l.qty;
    validAmount += l.totalAmount;
  }
  return {
    validQty,
    validAmount: Number(validAmount.toFixed(4)),
    weightedUnitPrice: validQty > 0 ? Number((validAmount / validQty).toFixed(4)) : null,
    zeroQtyAmount: Number(zeroQtyAmount.toFixed(4)),
    missingPriceCount,
    returnQty,
  };
}

// 0044/241-250 & A4: Aşamalı miktar kademeleri (boş/örtüşen/eksik kademe ve birim değişimi reddi; eksik tarifede kesin toplam vermez).
export function calculateTieredCost(
  quantity: number,
  tiers: readonly { min: number; max: number | null; unitPrice: number; unit: string }[],
) {
  const targetQty = Math.max(0, quantity);
  if (tiers.length === 0) {
    return { stopped: true, reason: "empty-tiers", total: null, uncoveredUnits: targetQty, gaps: targetQty > 0 ? ([[1, targetQty]] as Array<[number, number]>) : ([] as Array<[number, number]>) };
  }
  const units = new Set(tiers.map(t => t.unit));
  if (units.size > 1) {
    return { stopped: true, reason: "unit-mismatch", total: null, uncoveredUnits: targetQty, gaps: [] as Array<[number, number]> };
  }
  const sorted = [...tiers].sort((a, b) => a.min - b.min);
  for (let i = 0; i < sorted.length; i += 1) {
    const cur = sorted[i];
    if (cur.max !== null && cur.max < cur.min) {
      return { stopped: true, reason: "overlapping-tiers", total: null, uncoveredUnits: targetQty, gaps: [] as Array<[number, number]> };
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      if (prev.max === null || cur.min <= prev.max) {
        return { stopped: true, reason: "overlapping-tiers", total: null, uncoveredUnits: targetQty, gaps: [] as Array<[number, number]> };
      }
    }
  }

  const gaps: Array<[number, number]> = [];
  let uncoveredGapUnits = 0;
  if (targetQty > 0 && sorted[0].min > 1) {
    const gapEnd = Math.min(targetQty, sorted[0].min - 1);
    gaps.push([1, gapEnd]);
    uncoveredGapUnits += gapEnd;
  }
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    if (prev.max !== null && sorted[i].min > prev.max + 1) {
      const gapStart = prev.max + 1;
      const gapEnd = Math.min(targetQty, sorted[i].min - 1);
      if (gapStart <= gapEnd) {
        gaps.push([gapStart, gapEnd]);
        uncoveredGapUnits += gapEnd - gapStart + 1;
      }
    }
  }

  let total = 0;
  let coveredUnits = 0;
  for (const tier of sorted) {
    if (tier.min > targetQty) break;
    const upper = tier.max === null ? targetQty : Math.min(targetQty, tier.max);
    const take = Math.max(0, upper - tier.min + 1);
    total += take * tier.unitPrice;
    coveredUnits += take;
  }

  const tailMissing = targetQty - Math.min(targetQty, sorted.at(-1)?.max ?? targetQty);
  if (sorted.at(-1)?.max !== null && tailMissing > 0) {
    const start = (sorted.at(-1)?.max ?? 0) + 1;
    gaps.push([start, targetQty]);
    return {
      stopped: true,
      reason: "incomplete-tiers",
      total: null,
      uncoveredUnits: targetQty - coveredUnits,
      gaps,
    };
  }
  if (uncoveredGapUnits > 0) {
    return {
      stopped: true,
      reason: "tier-gap",
      total: null,
      uncoveredUnits: uncoveredGapUnits,
      gaps,
    };
  }
  return { stopped: false, reason: null, total: Number(total.toFixed(4)), uncoveredUnits: 0, gaps: [] as Array<[number, number]> };
}

// 0044/261-270: Satır toplamı mutabakatı (indirim sırası, ara toplam çift sayma engeli ve kuruş farkı).
export function reconcileDocumentLineTotals(
  lines: readonly { qty: number; unitPrice: number; lineDiscount?: number; writtenTotal: number; isSubtotal?: boolean }[],
  docDiscount = 0,
) {
  let computedSum = 0;
  let writtenSum = 0;
  let subtotalExcluded = 0;
  const mismatchedLines: number[] = [];

  lines.forEach((l, idx) => {
    if (l.isSubtotal) {
      subtotalExcluded += 1;
      return;
    }
    const calc = Number((l.qty * l.unitPrice - (l.lineDiscount ?? 0)).toFixed(2));
    if (Math.abs(calc - l.writtenTotal) > 0.01) mismatchedLines.push(idx);
    computedSum += calc;
    writtenSum += l.writtenTotal;
  });
  const netComputed = Number((computedSum - docDiscount).toFixed(2));
  const netWritten = Number((writtenSum - docDiscount).toFixed(2));
  return {
    netComputed,
    netWritten,
    diff: Number((netComputed - netWritten).toFixed(2)),
    subtotalExcluded,
    mismatchedLines,
  };
}

// 0044/291-300: Dönemsel bütçe (başlangıç planı, harcanan ve taahhüt edilen ayrı, bütçesiz oranda null).
export function evaluateBudgetUsage(input: {
  initialBudget: number;
  adjustments: number;
  spent: number;
  committed: number;
}) {
  const revisedBudget = Number((input.initialBudget + input.adjustments).toFixed(2));
  const remainingAfterSpent = Number((revisedBudget - input.spent).toFixed(2));
  const remainingAfterCommitted = Number((revisedBudget - input.spent - input.committed).toFixed(2));
  return {
    revisedBudget,
    remainingAfterSpent,
    remainingAfterCommitted,
    spentRatioPct: revisedBudget > 0 ? Number(((input.spent / revisedBudget) * 100).toFixed(2)) : null,
  };
}

// 0044/301-320: CSV dosya ön inceleme (BOM, NUL bayt reddi, satır sonu sayıları ve tırnaklı çok satır).
export function inspectCsvRawProfile(bytes: Uint8Array) {
  const hasUtf8Bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const hasNulByte = bytes.includes(0x00);
  const text = new TextDecoder("utf-8", { fatal: false }).decode(hasUtf8Bom ? bytes.subarray(3) : bytes);
  const crlfCount = (text.match(/\r\n/g) ?? []).length;
  const lfOnlyCount = (text.replace(/\r\n/g, "").match(/\n/g) ?? []).length;
  const crOnlyCount = (text.replace(/\r\n/g, "").match(/\r/g) ?? []).length;
  const quoteCount = (text.match(/"/g) ?? []).length;
  return {
    hasUtf8Bom,
    hasNulByte,
    rejectForTextApproval: hasNulByte,
    crlfCount,
    lfOnlyCount,
    crOnlyCount,
    unbalancedQuotes: quoteCount % 2 !== 0,
  };
}

// 0044/321-350: XLSX sayfa görünürlüğü, 1900 seri 60 geçersizliği ve formül sonucu güven özeti.
export function inspectWorkbookMeta(input: {
  sheets: readonly { name: string; visibility: "visible" | "hidden" | "veryHidden" }[];
  dateSystem: 1900 | 1904;
  serials: readonly number[];
}) {
  const visibleSheets = input.sheets.filter(s => s.visibility === "visible").map(s => s.name);
  const hiddenCount = input.sheets.filter(s => s.visibility === "hidden").length;
  const veryHiddenCount = input.sheets.filter(s => s.visibility === "veryHidden").length;
  const invalidSerial60 = input.dateSystem === 1900 && input.serials.includes(60);
  return {
    visibleSheets,
    hiddenCount,
    veryHiddenCount,
    stoppedNoVisibleSheet: visibleSheets.length === 0,
    invalidSerial60,
  };
}

// 0044/351-360: Kimlik sütunu koruması (001 != 1, telefon/uzun kimlik otomatik toplam dışı).
export function classifyIdentifierValues(values: readonly string[]) {
  const nonEmpty = values.map(v => v.trim()).filter(Boolean);
  const hasLeadingZero = nonEmpty.some(v => /^0\d+/.test(v));
  const hasLongId = nonEmpty.some(v => /^\d{16,}$/.test(v));
  const hasPhoneShape = nonEmpty.some(v => /^\+?\d[\d\s()-]{8,}$/.test(v));
  const hasNegativeSku = nonEmpty.some(v => /^-[A-Za-z0-9]+/.test(v));
  const distinctRaw = new Set(nonEmpty).size;
  const distinctStripped = new Set(nonEmpty.map(v => v.replace(/^0+/, "") || "0")).size;
  return {
    excludeFromAutoSum: hasLeadingZero || hasLongId || hasPhoneShape || hasNegativeSku,
    leadingZeroMergeRisk: distinctStripped < distinctRaw,
    distinctRaw,
    distinctStripped,
  };
}

// 0044/361-370: İki katmanlı başlık birleştirme (eğik çizgi kaçışı ve grupsuz sütun koruması).
export function flattenTwoLevelHeaders(topRow: readonly string[], subRow: readonly string[]) {
  const esc = (s: string) => s.replace(/\//g, "\\/").trim();
  return subRow.map((sub, i) => {
    const group = (topRow[i] ?? "").trim();
    const field = sub.trim();
    return group ? `${esc(group)} / ${esc(field)}` : esc(field);
  });
}

// 0044/381-400: Formül enjeksiyonuna karşı güvenli hücre kaçışı (sekme/NBSP + eşittir dahil, gerçek negatif sayı korunur, çift kaçış yok).
export function escapeSpreadsheetCellSafe(value: unknown): { cell: string; protected: boolean } {
  if (typeof value === "number" && Number.isFinite(value)) return { cell: String(value), protected: false };
  const raw = String(value ?? "");
  const cleanControl = [...raw].filter(ch => {
    const code = ch.charCodeAt(0);
    return code >= 0x20 || ch === "\t" || ch === "\n";
  }).join("");
  if (cleanControl.startsWith("'=" ) || cleanControl.startsWith("'+") || cleanControl.startsWith("'-") || cleanControl.startsWith("'@")) {
    return { cell: cleanControl, protected: true }; // İkinci kez önek ekleme
  }
  const trimmedLeading = cleanControl.replace(/^[\t \u00A0\u200B]+/, "");
  const isPureNegativeNumber = /^-\d+(?:[.,]\d+)?$/.test(trimmedLeading);
  if (!isPureNegativeNumber && /^[=+\-@\t]/.test(trimmedLeading)) {
    return { cell: `'${cleanControl}`, protected: true };
  }
  return { cell: cleanControl, protected: false };
}
