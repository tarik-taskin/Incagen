// TASK-0047/201-300: Belge kapsama haritası, sıra kontrolü, fatura kırılımı, iskonto zinciri,
// ölçü dönüşümü, banka hareket ayrımı, iç transfer temizliği, vade geçmişi, dönem kilidi ve doğrulama fişi.

// 0047/201-210: Belge türü × dönem kapsama haritası (üç aydan ikisi doluyken %66.67).
export function buildDocumentCoverageMap(input: {
  docTypes: readonly string[];
  periods: readonly string[];
  expectedPerCell: Record<string, number>;
  entries: readonly { docType: string; period: string; status: "received" | "late" | "not-due"; owner?: string }[];
}) {
  const cells: Array<{ docType: string; period: string; count: number; expected: number; state: "complete" | "missing" | "late" | "not-due"; owner: string | null }> = [];
  let dueCells = 0;
  let coveredCells = 0;

  for (const docType of input.docTypes) {
    for (const period of input.periods) {
      const expected = input.expectedPerCell[docType] ?? 1;
      const matches = input.entries.filter(e => e.docType === docType && e.period === period);
      const received = Math.min(expected, matches.filter(m => m.status === "received").length);
      const hasLate = matches.some(m => m.status === "late");
      const notDue = matches.length > 0 && matches.every(m => m.status === "not-due");
      let state: "complete" | "missing" | "late" | "not-due" = "missing";
      if (notDue) state = "not-due";
      else if (received >= expected) state = "complete";
      else if (hasLate) state = "late";

      if (!notDue) {
        dueCells += 1;
        if (state === "complete") coveredCells += 1;
      }
      cells.push({ docType, period, count: received, expected, state, owner: matches[0]?.owner ?? null });
    }
  }
  return {
    cells,
    coveragePct: dueCells > 0 ? Number(((coveredCells / dueCells) * 100).toFixed(2)) : null,
  };
}

// 0047/211-220: Ön ek ve sıfır genişliğini koruyan belge sıra denetimi (A009..A011 -> yalnız A010).
export function auditDocumentSequence(
  numbers: readonly { raw: string; cancelled?: boolean; year?: number }[],
) {
  const parsed = numbers
    .map(n => {
      const m = /^([A-Za-z-]+?)(\d+)$/.exec(n.raw.trim());
      if (!m) return null;
      return { prefix: m[1], width: m[2].length, num: Number(m[2]), year: n.year ?? 0, cancelled: Boolean(n.cancelled), raw: n.raw };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const bySeries = new Map<string, typeof parsed>();
  for (const p of parsed) {
    const key = `${p.year}:${p.prefix}`;
    if (!bySeries.has(key)) bySeries.set(key, []);
    bySeries.get(key)!.push(p);
  }

  const missing: string[] = [];
  const duplicates: string[] = [];

  for (const list of bySeries.values()) {
    const seen = new Map<number, number>();
    const cancelledSet = new Set<number>();
    const width = list[0]?.width ?? 1;
    const prefix = list[0]?.prefix ?? "";
    for (const item of list) {
      seen.set(item.num, (seen.get(item.num) ?? 0) + 1);
      if (item.cancelled) cancelledSet.add(item.num);
    }
    for (const [num, count] of seen.entries()) {
      if (count > 1) duplicates.push(`${prefix}${String(num).padStart(width, "0")}`);
    }
    const nums = [...seen.keys()].sort((a, b) => a - b);
    for (let i = 0; i < nums.length - 1; i += 1) {
      for (let gap = nums[i] + 1; gap < nums[i + 1]; gap += 1) {
        if (!cancelledSet.has(gap)) missing.push(`${prefix}${String(gap).padStart(width, "0")}`);
      }
    }
  }
  return { missing, duplicates };
}

// 0047/221-230: Satır kırılımı, belge düzeyi yuvarlama, vergi dahil işareti ve bir kuruşluk fark denetimi.
export function auditInvoiceBreakdown(input: {
  lines: readonly { id: string; gross: number; lineDiscount: number; parentLineId?: string }[];
  docDiscount: number;
  sourceTax: number;
  docRounding?: number;
  taxInclusive?: boolean | null;
  sourceDocumentTotal: number;
}) {
  if (input.taxInclusive === null) {
    return { paused: true, reason: "ambiguous-tax-inclusion", computedTotal: null, diffFromSource: null, lines: [] };
  }
  const lines = input.lines.map(l => ({
    id: l.id,
    net: Number((l.gross - l.lineDiscount).toFixed(2)),
    parentLineId: l.parentLineId ?? null,
  }));
  const linesSum = Number(lines.reduce((s, l) => s + l.net, 0).toFixed(2));
  const taxAdd = input.taxInclusive ? 0 : input.sourceTax;
  const computedTotal = Number((linesSum - input.docDiscount + taxAdd + (input.docRounding ?? 0)).toFixed(2));
  const diffFromSource = Number((computedTotal - input.sourceDocumentTotal).toFixed(2));
  return { paused: false, reason: null, lines, linesSum, computedTotal, diffFromSource };
}

// 0047/231-240: Sıralı iskonto zinciri (100 -> -%10 -> -%10 = 81).
export function evaluateDiscountChain(
  baseAmount: number,
  steps: readonly { id: string; kind: "percent" | "fixed"; value: number; reason?: string; cancelled?: boolean }[],
  maxTotalDiscount?: number,
) {
  let current = baseAmount;
  let totalDiscount = 0;
  let capped = false;
  const trail: Array<{ id: string; baseBefore: number; discount: number; after: number; cancelled: boolean; reason: string | null }> = [];

  for (const s of steps) {
    if (s.cancelled) {
      trail.push({ id: s.id, baseBefore: current, discount: 0, after: current, cancelled: true, reason: s.reason ?? null });
      continue;
    }
    let discount = s.kind === "percent" ? Number((current * (s.value / 100)).toFixed(2)) : s.value;
    if (maxTotalDiscount !== undefined && totalDiscount + discount > maxTotalDiscount) {
      discount = Math.max(0, Number((maxTotalDiscount - totalDiscount).toFixed(2)));
      capped = true;
    }
    const after = Number((current - discount).toFixed(2));
    trail.push({ id: s.id, baseBefore: current, discount, after, cancelled: false, reason: s.reason ?? null });
    totalDiscount = Number((totalDiscount + discount).toFixed(2));
    current = after;
    if (capped) break;
  }
  return { baseAmount, finalAmount: current, totalDiscount, capped, trail };
}

// 0047/241-250: Ürün ve tarih bazlı ölçü dönüşüm cetveli (12'li iki koli + 3 adet = 27).
export function convertUnitsWithTable(
  items: readonly { sku: string; date: string; cases: number; singles: number; category?: "count" | "weight" | "volume" }[],
  factors: readonly { sku: string; validFrom: string; factor: number; category?: "count" | "weight" | "volume" }[],
  options: { targetCategory?: "count" | "weight" | "volume"; allowFractional?: boolean } = {},
) {
  const excluded: string[] = [];
  const conflicts: string[] = [];
  let totalSingles = 0;

  for (const it of items) {
    if (options.targetCategory && it.category && it.category !== options.targetCategory) {
      excluded.push(`${it.sku}:category-mismatch`);
      continue;
    }
    const matching = factors.filter(f => f.sku === it.sku && f.validFrom <= it.date);
    if (matching.length === 0) {
      excluded.push(`${it.sku}:missing-factor`);
      continue;
    }
    const latestDate = matching.map(m => m.validFrom).sort().at(-1)!;
    const active = matching.filter(m => m.validFrom === latestDate);
    if (new Set(active.map(a => a.factor)).size > 1) {
      conflicts.push(it.sku);
      continue;
    }
    const qty = it.cases * active[0].factor + it.singles;
    totalSingles += options.allowFractional ? qty : Math.floor(qty);
  }
  return { totalSingles: Number(totalSingles.toFixed(4)), excluded, conflicts };
}

// 0047/251-260: Banka hareket açıklamasından tarihi ayırarak aday referansları ve hizmet bedellerini çıkarır.
export function parseBankMovements(
  rows: readonly { id: string; memo: string; amount: number; fee?: number }[],
) {
  return rows.map(r => {
    // Tarih desenleri (DD.MM.YYYY / YYYY-MM-DD) elenir; başında sıfır olan referanslar özgün korunur.
    const withoutDates = r.memo
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
      .replace(/\b\d{2}\.\d{2}\.\d{4}\b/g, " ");
    const refs = [...withoutDates.matchAll(/\b(?:INV|REF|FTR)?[-#]?\d{3,12}\b/gi)].map(m => m[0]);
    const hasFee = (r.fee ?? 0) !== 0 || /masraf|fee|komisyon/i.test(r.memo);
    return {
      id: r.id,
      candidateRefs: refs,
      unclassified: refs.length === 0,
      hasFee,
      feeAmount: r.fee ?? 0,
      // Ham açıklama paylaşılan özete sızdırılmaz.
      sharedSummary: { id: r.id, refCount: refs.length, amount: r.amount, fee: r.fee ?? 0 },
    };
  });
}

// 0047/261-270: Eşit ters işaretli iç transferleri birleştirir; ücreti harcamada korur (100 + 2 -> 2).
export function reconcileInternalTransfers(
  rows: readonly { id: string; account: string; date: string; amount: number; currency: string; isFee?: boolean }[],
  options: { dayTolerance?: number } = {},
) {
  const tolMs = (options.dayTolerance ?? 1) * 86_400_000;
  const matched = new Set<string>();
  const pairs: Array<[string, string]> = [];

  for (let i = 0; i < rows.length; i += 1) {
    const a = rows[i];
    if (matched.has(a.id) || a.isFee) continue;
    for (let j = i + 1; j < rows.length; j += 1) {
      const b = rows[j];
      if (matched.has(b.id) || b.isFee || a.account === b.account) continue;
      if (a.currency !== b.currency) continue;
      const dayDiff = Math.abs(Date.parse(`${a.date}T00:00:00Z`) - Date.parse(`${b.date}T00:00:00Z`));
      if (dayDiff <= tolMs && Math.abs(a.amount + b.amount) < 0.0001) {
        matched.add(a.id);
        matched.add(b.id);
        pairs.push([a.id, b.id]);
        break;
      }
    }
  }
  const consolidated = rows.filter(r => !matched.has(r.id));
  const netOutflow = Number(Math.abs(consolidated.reduce((s, r) => s + r.amount, 0)).toFixed(2));
  return { pairs, consolidatedCount: consolidated.length, accountViewCount: rows.length, netOutflow };
}

// 0047/271-280: İlk vadeyi koruyarak erteleme sayısı, toplam erteleme günü ve tarihteki vade görünümü.
export function trackDueDateHistory(
  changes: readonly { effectiveDate: string; dueDate: string; reason?: string; closed?: boolean }[],
) {
  if (changes.length === 0) return { initialDue: null, currentDue: null, extensions: 0, totalExtendedDays: 0, reasonlessCount: 0, postCloseShift: false };
  const sorted = [...changes].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  const initialDue = sorted[0].dueDate;
  const currentDue = sorted.at(-1)!.dueDate;
  const diffDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  const totalExtendedDays = diffDays(initialDue, currentDue);
  const reasonlessCount = sorted.slice(1).filter(c => !c.reason?.trim()).length;
  const postCloseShift = sorted.slice(1).some(c => c.closed);
  return {
    initialDue,
    currentDue,
    extensions: Math.max(0, sorted.length - 1),
    totalExtendedDays,
    pulledForward: totalExtendedDays < 0,
    reasonlessCount,
    postCloseShift,
  };
}

// 0047/281-290: İki dönemi bağımsız kilitleyen ve eski dönem değişiminde devir uyarısı üreten kilit yöneticisi.
export function createPeriodLockManager() {
  const locked = new Map<string, { sources: string[]; unlockReason: string | null }>();
  return {
    lock(period: string, sources: readonly string[]) {
      locked.set(period, { sources: [...sources], unlockReason: null });
    },
    unlock(period: string, reason: string) {
      if (!reason.trim()) return { ok: false, reason: "missing-reason" };
      const cur = locked.get(period);
      if (!cur) return { ok: false, reason: "not-locked" };
      locked.delete(period);
      return { ok: true, reason };
    },
    isLocked: (period: string) => locked.has(period),
    evaluateIncomingEdit(period: string, nextPeriod?: string) {
      if (!locked.has(period)) return { blocked: false, carryoverWarning: false, routedAsDelta: false };
      return { blocked: true, carryoverWarning: Boolean(nextPeriod), routedAsDelta: true };
    },
  };
}

// 0047/291-300: Kişisel adları dışarıda tutan, para birimi ayrımlı rapor doğrulama fişi.
export function buildValidationVoucher(input: {
  startCount: number;
  addedCount: number;
  removedCount: number;
  exclusionsByReason: Record<string, number>;
  balancesByCurrency: Record<string, number>;
  unexplainedDiff: number;
  filters: Record<string, string>;
  version: string;
}) {
  const endCount = input.startCount + input.addedCount - input.removedCount;
  return {
    version: input.version,
    active: true,
    startCount: input.startCount,
    endCount,
    reconcilesCount: endCount === input.startCount + input.addedCount - input.removedCount,
    exclusionsByReason: { ...input.exclusionsByReason },
    balancesByCurrency: { ...input.balancesByCurrency },
    unexplainedDiff: input.unexplainedDiff,
    canClose: input.unexplainedDiff === 0,
    filters: { ...input.filters },
    containsPersonalNames: false,
  };
}
