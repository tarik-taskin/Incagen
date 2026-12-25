// TASK-0045/101-200: Hesap ekstresi içe alma, ödeme eşleştirme, toplu tahsilat dağılımı, kesinti incelemesi,
// vade takvimi, yerel döviz karşılaştırması, dönem kesimi, yaşlandırma, nakit akışı taslağı ve bakiye köprüsü.

export interface BankStatementRow {
  accountId: string;
  page: number;
  seq: number | null;
  txnDate: string;
  valueDate?: string;
  amount: number;
  direction?: "debit" | "credit";
  isCarryForward?: boolean;
  reference?: string;
  counterparty?: string;
}

// 0045/101-110: Çok sayfalı/ters sıralı hesap ekstresini açılış bakiyesinden kontrol eder, devir satırını çift saymaz.
export function parseBankStatement(rows: readonly BankStatementRow[], openingBalance: number, statedClosing: number) {
  const byAccount: Record<string, { closing: number; count: number; missingSeq: number[]; firstMismatchRow: number | null }> = {};
  let carryForwardExcluded = 0;

  const sorted = [...rows].sort((a, b) => a.page - b.page || (a.seq ?? 0) - (b.seq ?? 0));
  for (const r of sorted) {
    if (r.isCarryForward) {
      carryForwardExcluded += 1;
      continue;
    }
    if (!byAccount[r.accountId]) {
      byAccount[r.accountId] = { closing: openingBalance, count: 0, missingSeq: [], firstMismatchRow: null };
    }
    const acct = byAccount[r.accountId];
    if (r.seq === null) acct.missingSeq.push(r.page);
    const delta = r.direction === "debit" ? -Math.abs(r.amount) : r.direction === "credit" ? Math.abs(r.amount) : r.amount;
    acct.closing = Number((acct.closing + delta).toFixed(2));
    acct.count += 1;
  }

  const allClosing = Number(Object.values(byAccount).reduce((s, a) => s + a.closing, 0).toFixed(2));
  const diff = Number((allClosing - statedClosing).toFixed(2));
  let firstMismatchPage: number | null = null;
  if (Math.abs(diff) > 0.009) {
    firstMismatchPage = sorted.find(r => !r.isCarryForward)?.page ?? null;
  }

  return { byAccount, carryForwardExcluded, computedClosing: allClosing, statedClosing, diff, firstMismatchPage };
}

export interface PaymentCandidate {
  invoiceId: string;
  amount: number;
  date: string;
  reference: string;
  counterparty: string;
  locked?: boolean;
}

// 0045/111-120: Tam/kısaltılmış referans, tarih yakınlığı, kuruş toleransı, karşı taraf ve kilitli aday eşleştirmesi.
export function matchPaymentCandidates(
  payment: { paymentId: string; amount: number; date: string; reference: string; counterparty: string },
  candidates: readonly PaymentCandidate[],
  toleranceCents = 0,
  rejectedIds: readonly string[] = [],
) {
  const rejected = new Set(rejectedIds);
  const scored = candidates
    .filter(c => !c.locked && !rejected.has(c.invoiceId))
    .map(c => {
      const exactRef = Boolean(payment.reference) && c.reference.toLowerCase() === payment.reference.toLowerCase();
      const partialRef = !exactRef && Boolean(payment.reference) && c.reference.toLowerCase().includes(payment.reference.toLowerCase());
      const diffCents = Math.round(Math.abs(c.amount - payment.amount) * 100);
      const amountMatch = diffCents <= toleranceCents;
      const counterpartyMismatch = Boolean(payment.counterparty) && payment.counterparty.toLowerCase() !== c.counterparty.toLowerCase();
      const dayGap = Math.abs(Math.round((Date.parse(`${c.date}T00:00:00Z`) - Date.parse(`${payment.date}T00:00:00Z`)) / 86_400_000));
      const score = (exactRef ? 100 : partialRef ? 40 : 0) + (amountMatch ? 50 : 0) - (counterpartyMismatch ? 30 : 0) - Math.min(20, dayGap);
      return {
        invoiceId: c.invoiceId,
        exactRef,
        partialRef,
        amountMatch,
        counterpartyMismatch,
        dayGap,
        score,
        requiresManualSelection: (!exactRef && partialRef) || counterpartyMismatch,
      };
    })
    .sort((a, b) => b.score - a.score || a.dayGap - b.dayGap || a.invoiceId.localeCompare(b.invoiceId));

  const topExact = scored.filter(s => s.exactRef && s.amountMatch);
  const topEqualAmount = scored.filter(s => s.amountMatch && s.score === scored[0]?.score);
  return {
    candidates: scored,
    autoMatchId: topExact.length === 1 && !topExact[0].counterpartyMismatch ? topExact[0].invoiceId : null,
    ambiguousTie: topEqualAmount.length > 1,
  };
}

// 0045/121-130: Tek tahsilatı çoklu faturaya (en yakın vade öncelikli) dağıtır; müşteri uyuşmazlığını ve fazla ödemeyi ayırır.
export function allocateBulkReceipt(
  payment: { customerId: string; amount: number; cancelled?: boolean },
  invoices: readonly { invoiceId: string; customerId: string; dueDate: string; openBalance: number; excluded?: boolean }[],
) {
  if (payment.cancelled) {
    return { reversed: true, allocations: [] as Array<{ invoiceId: string; applied: number; remaining: number }>, unappliedCredit: 0, rejectedCustomerInvoices: [] as string[] };
  }
  const rejectedCustomerInvoices = invoices.filter(i => i.customerId !== payment.customerId).map(i => i.invoiceId);
  const eligible = invoices
    .filter(i => i.customerId === payment.customerId && !i.excluded && i.openBalance > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.invoiceId.localeCompare(b.invoiceId));

  let remainingPayment = Math.max(0, payment.amount);
  const allocations = eligible.map(inv => {
    const applied = Number(Math.min(remainingPayment, inv.openBalance).toFixed(2));
    remainingPayment = Number((remainingPayment - applied).toFixed(2));
    return {
      invoiceId: inv.invoiceId,
      applied,
      remaining: Number((inv.openBalance - applied).toFixed(2)),
    };
  });

  return {
    reversed: false,
    allocations,
    unappliedCredit: remainingPayment,
    rejectedCustomerInvoices,
  };
}

// 0045/131-140: Brüt-net kesinti dengesi; sabit/oransal ayrımı, çift kaynak tekilleştirme ve boş oranda sıfır varsayımı engeli.
export function auditDeductions(
  grossAmount: number,
  netReceived: number,
  deductions: readonly { id: string; source: string; amount: number; kind: "fixed" | "percent"; expectedRate?: number | null; isRefundReversal?: boolean }[],
  tolerance = 0.01,
) {
  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  let totalDeduction = 0;
  let fixedTotal = 0;
  let percentTotal = 0;
  const unstatedRateCount = deductions.filter(d => d.kind === "percent" && (d.expectedRate === null || d.expectedRate === undefined)).length;

  for (const d of deductions) {
    if (seen.has(d.id)) {
      duplicateIds.push(d.id);
      continue;
    }
    seen.add(d.id);
    const signed = d.isRefundReversal ? -Math.abs(d.amount) : Math.abs(d.amount);
    totalDeduction = Number((totalDeduction + signed).toFixed(2));
    if (d.kind === "fixed") fixedTotal = Number((fixedTotal + signed).toFixed(2));
    else percentTotal = Number((percentTotal + signed).toFixed(2));
  }

  const netDiff = Number((grossAmount - totalDeduction - netReceived).toFixed(2));
  const sortedByAbs = [...deductions].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

  return {
    totalDeduction,
    fixedTotal,
    percentTotal,
    netDiff,
    withinTolerance: Math.abs(netDiff) <= tolerance,
    duplicateIds,
    unstatedRateCount,
    sortedByAbs,
  };
}

// 0045/141-150: Ay sonu ve artık yıl uyumlu aylık vade ekleme (31 Ocak -> 28/29 Şubat).
export function addMonthsPreservingMonthEnd(isoDate: string, monthsToAdd: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const totalMonths = y * 12 + (m - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetDay = Math.min(d, lastDay);
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`;
}

// 0045/141-150: Ödenmemiş/yaklaşan/vadesiz belgeleri haftalık para birimi toplamlarıyla ve en yoğun günle özetler.
export function buildDueCalendar(
  items: readonly { id: string; dueDate: string | null; currency: string; openBalance: number; paid?: boolean }[],
  holidays: readonly string[] = [],
  shiftHoliday = false,
) {
  const holidaySet = new Set(holidays);
  const undated: string[] = [];
  const totalsByCurrency: Record<string, number> = {};
  const countByDay: Record<string, number> = {};

  const entries = items.map(it => {
    if (!it.dueDate) {
      undated.push(it.id);
      return { ...it, effectiveDue: null };
    }
    let effectiveDue = it.dueDate;
    if (shiftHoliday && holidaySet.has(effectiveDue)) {
      const dt = new Date(`${effectiveDue}T00:00:00Z`);
      while (holidaySet.has(dt.toISOString().slice(0, 10)) || dt.getUTCDay() === 0 || dt.getUTCDay() === 6) {
        dt.setUTCDate(dt.getUTCDate() + 1);
      }
      effectiveDue = dt.toISOString().slice(0, 10);
    }
    if (!it.paid && it.openBalance > 0) {
      totalsByCurrency[it.currency] = Number(((totalsByCurrency[it.currency] ?? 0) + it.openBalance).toFixed(2));
      countByDay[effectiveDue] = (countByDay[effectiveDue] ?? 0) + 1;
    }
    return { ...it, effectiveDue };
  });

  const busiestDay = Object.entries(countByDay).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  return { entries, undated, totalsByCurrency, busiestDay };
}

// 0045/151-160: Ağsız yerel döviz çevrimi; sıfır ters kur reddi, çift çakışma kontrolü, kur yaşı ve çift çevrim engeli.
export function convertLocalCurrency(
  amount: number,
  targetDate: string,
  pair: string,
  rates: readonly { date: string; pair: string; rate: number }[],
  options: { alreadyConverted?: boolean; allowStaleFallback?: boolean } = {},
) {
  if (options.alreadyConverted) return { stopped: true, reason: "already-converted", converted: null, rateAgeDays: null };
  const keyCount = new Map<string, number>();
  for (const r of rates) {
    const k = `${r.date}|${r.pair.toUpperCase()}`;
    keyCount.set(k, (keyCount.get(k) ?? 0) + 1);
  }
  if ([...keyCount.values()].some(c => c > 1)) {
    return { stopped: true, reason: "duplicate-rate", converted: null, rateAgeDays: null };
  }
  const exact = rates.find(r => r.pair.toUpperCase() === pair.toUpperCase() && r.date === targetDate);
  const chosen = exact ?? (options.allowStaleFallback
    ? [...rates].filter(r => r.pair.toUpperCase() === pair.toUpperCase() && r.date <= targetDate).sort((a, b) => b.date.localeCompare(a.date))[0]
    : undefined);
  if (!chosen) return { stopped: true, reason: "missing-rate", converted: null, rateAgeDays: null };
  if (chosen.rate <= 0 || !Number.isFinite(chosen.rate)) return { stopped: true, reason: "invalid-zero-rate", converted: null, rateAgeDays: null };
  const rateAgeDays = Math.round((Date.parse(`${targetDate}T00:00:00Z`) - Date.parse(`${chosen.date}T00:00:00Z`)) / 86_400_000);
  return {
    stopped: false,
    reason: null,
    pair: chosen.pair.toUpperCase(),
    sourceAmount: amount,
    converted: Number((amount * chosen.rate).toFixed(4)),
    rateUsed: chosen.rate,
    rateDate: chosen.date,
    rateAgeDays,
  };
}

// 0045/161-170: Özel mali yıl başlangıcıyla çakışmayan 13 dönem (4 hafta / 28 gün) oluşturur ve gece yarısını tek döneme koyar.
export function buildFiscal13Periods(startIso: string) {
  const start = new Date(`${startIso}T00:00:00Z`);
  const periods: Array<{ period: number; start: string; end: string }> = [];
  for (let i = 0; i < 13; i += 1) {
    const pStart = new Date(start);
    pStart.setUTCDate(pStart.getUTCDate() + i * 28);
    const pEnd = new Date(pStart);
    pEnd.setUTCDate(pEnd.getUTCDate() + 27);
    periods.push({ period: i + 1, start: pStart.toISOString().slice(0, 10), end: pEnd.toISOString().slice(0, 10) });
  }
  const hasOverlap = periods.some((p, i) => i > 0 && p.start <= periods[i - 1].end);
  return { periods, hasOverlap };
}

// 0045/171-180: Yaşlandırma kovaları (çakışma reddi, sınırsız son kova, bugün vadesi geleni gecikmeden ayırır, 30/31 sınırı).
export function computeArAging(
  items: readonly { id: string; customer: string; dueDate: string; openBalance: number; disputed?: boolean }[],
  cutoffIso: string,
  buckets: readonly { label: string; minDays: number; maxDays: number | null }[],
  excludeDisputed = false,
) {
  const sorted = [...buckets].sort((a, b) => a.minDays - b.minDays);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i - 1].maxDays === null || sorted[i].minDays <= sorted[i - 1].maxDays!) {
      return { stopped: true, reason: "overlapping-buckets", totals: {} as Record<string, number>, dueTodayCount: 0, negativeBalanceTotal: 0 };
    }
  }
  const cutoffMs = Date.parse(`${cutoffIso}T00:00:00Z`);
  const totals: Record<string, number> = {};
  let dueTodayCount = 0;
  let negativeBalanceTotal = 0;
  for (const it of items) {
    if (excludeDisputed && it.disputed) continue;
    if (it.openBalance < 0) negativeBalanceTotal = Number((negativeBalanceTotal + it.openBalance).toFixed(2));
    const daysPastDue = Math.round((cutoffMs - Date.parse(`${it.dueDate}T00:00:00Z`)) / 86_400_000);
    if (daysPastDue === 0) {
      dueTodayCount += 1;
      continue;
    }
    const bucket = sorted.find(b => daysPastDue >= b.minDays && (b.maxDays === null || daysPastDue <= b.maxDays));
    const label = bucket?.label ?? "not-due";
    totals[label] = Number(((totals[label] ?? 0) + it.openBalance).toFixed(2));
  }
  return { stopped: false, reason: null, totals, dueTodayCount, negativeBalanceTotal };
}

// 0045/181-190: Kaynak tutarları değiştirmeden günlük nakit akışı taslağı, ilk açık veren ve en düşük bakiye günü.
export function projectCashflow(
  openingCash: number,
  currency: string,
  events: readonly { id: string; date: string | null; amount: number; planned?: boolean }[],
  deferralOverrides: Record<string, string> = {},
) {
  const undated: string[] = [];
  const daily = new Map<string, number>();
  for (const ev of events) {
    const d = deferralOverrides[ev.id] ?? ev.date;
    if (!d) {
      undated.push(ev.id);
      continue;
    }
    daily.set(d, Number(((daily.get(d) ?? 0) + ev.amount).toFixed(2)));
  }
  let balance = openingCash;
  let firstNegativeDay: string | null = null;
  let lowestBalance = openingCash;
  let lowestDay: string | null = null;
  const timeline = [...daily.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, delta]) => {
    balance = Number((balance + delta).toFixed(2));
    if (balance < 0 && !firstNegativeDay) firstNegativeDay = date;
    if (balance < lowestBalance) {
      lowestBalance = balance;
      lowestDay = date;
    }
    return { date, delta, balance };
  });
  return { currency, openingCash, closingCash: balance, firstNegativeDay, lowestDay, lowestBalance, undated, timeline };
}

// 0045/191-200: İki rapor arasındaki bakiye köprüsü (eklenen, kaldırılan, değişen, yalnız tarihi değişen ve yuvarlama).
export function buildBalanceBridge(
  startRows: readonly { id: string; amount: number; date: string }[],
  endRows: readonly { id: string; amount: number; date: string }[],
) {
  const startMap = new Map(startRows.map(r => [r.id, r]));
  const endMap = new Map(endRows.map(r => [r.id, r]));
  let added = 0;
  let removed = 0;
  let changed = 0;
  let dateOnlyCount = 0;

  for (const [id, endRow] of endMap.entries()) {
    if (!startMap.has(id)) {
      added += endRow.amount;
      continue;
    }
    const startRow = startMap.get(id)!;
    if (startRow.amount !== endRow.amount) changed += endRow.amount - startRow.amount;
    else if (startRow.date !== endRow.date) dateOnlyCount += 1;
  }
  for (const [id, startRow] of startMap.entries()) {
    if (!endMap.has(id)) removed -= startRow.amount;
  }

  const opening = Number(startRows.reduce((s, r) => s + r.amount, 0).toFixed(2));
  const closing = Number(endRows.reduce((s, r) => s + r.amount, 0).toFixed(2));
  const explained = Number((opening + added + removed + changed).toFixed(2));
  const unexplained = Number((closing - explained).toFixed(2));
  return {
    opening,
    closing,
    added: Number(added.toFixed(2)),
    removed: Number(removed.toFixed(2)),
    changed: Number(changed.toFixed(2)),
    dateOnlyCount,
    unexplained,
    reconciles: unexplained === 0,
  };
}
