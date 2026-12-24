// TASK-0041/161-180: Sipariş-ödeme iki tablo mutabakatı ve dönem takvimi (eksik ay, mali yıl, hafta/çeyrek, artık gün).
export interface OrderRow {
  orderId: string;
  amount: number;
  currency: string;
  dueDateMs: number;
}

export interface PaymentRow {
  paymentId: string;
  orderId: string;
  amount: number; // pozitif tahsilat, negatif iade
  currency: string;
  paidDateMs: number;
  isRefund?: boolean;
}

export interface OrderBalanceRow {
  orderId: string;
  orderAmount: number;
  netPaid: number;
  openBalance: number;
  status: "paid" | "underpaid" | "overpaid" | "open";
  agingBucket: "current" | "1-30" | "31-60" | "60+";
  steps: string[];
}

// 0041/161-170: Parçalı ödemeleri ve iadeleri sipariş bazında uzlaştırır; para birimi uyuşmayanları dışlar.
export function reconcileOrdersAndPayments(
  orders: readonly OrderRow[],
  payments: readonly PaymentRow[],
  cutoffMs: number,
) {
  const excludedCurrencyOrderIds: string[] = [];
  const excludedCurrencyPaymentIds: string[] = [];
  const orderMap = new Map(orders.map(o => [o.orderId, o]));
  const paymentsByOrder = new Map<string, PaymentRow[]>();

  for (const p of payments) {
    if (p.paidDateMs > cutoffMs) continue;
    const order = orderMap.get(p.orderId);
    if (!order) continue;
    if (order.currency !== p.currency) {
      excludedCurrencyPaymentIds.push(p.paymentId);
      if (!excludedCurrencyOrderIds.includes(order.orderId)) excludedCurrencyOrderIds.push(order.orderId);
      continue;
    }
    const list = paymentsByOrder.get(p.orderId) ?? [];
    list.push(p);
    paymentsByOrder.set(p.orderId, list);
  }

  const rows: OrderBalanceRow[] = [];
  let totalOrderAmount = 0;
  let totalNetPaid = 0;
  let totalOpenBalance = 0;

  for (const order of orders) {
    if (excludedCurrencyOrderIds.includes(order.orderId)) continue;
    const matched = paymentsByOrder.get(order.orderId) ?? [];
    const steps: string[] = [`Order ${order.amount} ${order.currency}`];
    let netPaid = 0;
    for (const p of matched) {
      const signed = p.isRefund ? -Math.abs(p.amount) : p.amount;
      netPaid = Number((netPaid + signed).toFixed(2));
      steps.push(`${p.isRefund ? "Refund" : "Payment"} ${p.paymentId}: ${signed >= 0 ? "+" : ""}${signed}`);
    }
    const openBalance = Number((order.amount - netPaid).toFixed(2));
    totalOrderAmount = Number((totalOrderAmount + order.amount).toFixed(2));
    totalNetPaid = Number((totalNetPaid + netPaid).toFixed(2));
    totalOpenBalance = Number((totalOpenBalance + openBalance).toFixed(2));

    let status: OrderBalanceRow["status"];
    if (openBalance === 0) status = "paid";
    else if (netPaid === 0) status = "open";
    else if (openBalance > 0) status = "underpaid";
    else status = "overpaid";

    const ageDays = Math.max(0, Math.floor((cutoffMs - order.dueDateMs) / 86_400_000));
    const agingBucket: OrderBalanceRow["agingBucket"] =
      openBalance <= 0 || ageDays === 0 ? "current" : ageDays <= 30 ? "1-30" : ageDays <= 60 ? "31-60" : "60+";

    rows.push({ orderId: order.orderId, orderAmount: order.amount, netPaid, openBalance, status, agingBucket, steps });
  }

  return {
    rows,
    excludedCurrencyOrderIds,
    excludedCurrencyPaymentIds,
    totalOrderAmount,
    totalNetPaid,
    totalOpenBalance,
    reconciles: Number((totalNetPaid + totalOpenBalance).toFixed(2)) === totalOrderAmount,
  };
}

export interface CalendarEntry {
  date: string; // YYYY-MM-DD
  value: number;
}

export interface PeriodCalendarOptions {
  weekStartsOn?: 0 | 1; // 0 Pazar, 1 Pazartesi
  fiscalYearStartMonth?: number; // 1..12
  todayIso?: string;
}

// 0041/171-180: Kapsanan ayları, eksik ayları (sıfırdan ayrı), çeyrek/mali yıl toplamlarını ve 29 Şubat notunu üretir.
export function buildPeriodCalendar(entries: readonly CalendarEntry[], options: PeriodCalendarOptions = {}) {
  const weekStartsOn = options.weekStartsOn ?? 1;
  const fyStart = Math.min(12, Math.max(1, options.fiscalYearStartMonth ?? 1));
  const todayIso = options.todayIso ?? "2026-12-24";

  const monthTotals = new Map<string, number>();
  const quarterTotals = new Map<string, number>();
  const weekTotals = new Map<string, number>();
  let hasLeapDay = false;

  const parsedDates: Array<{ iso: string; d: Date; value: number }> = [];
  for (const e of entries) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e.date);
    if (!match) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month === 2 && day === 29) hasLeapDay = true;
    const d = new Date(Date.UTC(year, month - 1, day));
    parsedDates.push({ iso: e.date, d, value: e.value });

    const ym = `${match[1]}-${match[2]}`;
    monthTotals.set(ym, Number(((monthTotals.get(ym) ?? 0) + e.value).toFixed(2)));

    const fiscalMonthIndex = (month - fyStart + 12) % 12;
    const fyYear = month >= fyStart ? year : year - 1;
    const q = Math.floor(fiscalMonthIndex / 3) + 1;
    const qKey = `FY${fyYear}-Q${q}`;
    quarterTotals.set(qKey, Number(((quarterTotals.get(qKey) ?? 0) + e.value).toFixed(2)));

    // Hafta başlangıcına göre yıl sınırı aşan haftayı açık etiketle.
    const dow = d.getUTCDay();
    const diff = (dow - weekStartsOn + 7) % 7;
    const weekStartDate = new Date(Date.UTC(year, month - 1, day - diff));
    const weekEndDate = new Date(Date.UTC(weekStartDate.getUTCFullYear(), weekStartDate.getUTCMonth(), weekStartDate.getUTCDate() + 6));
    const wsIso = weekStartDate.toISOString().slice(0, 10);
    const weIso = weekEndDate.toISOString().slice(0, 10);
    const wKey = weekStartDate.getUTCFullYear() !== weekEndDate.getUTCFullYear()
      ? `${wsIso}..${weIso} (yıl-geçişi)`
      : `${wsIso}..${weIso}`;
    weekTotals.set(wKey, Number(((weekTotals.get(wKey) ?? 0) + e.value).toFixed(2)));
  }

  const coveredMonths = [...monthTotals.keys()].sort();
  const missingMonths: string[] = [];
  if (coveredMonths.length >= 2) {
    const [sy, sm] = coveredMonths[0].split("-").map(Number);
    const [ey, em] = coveredMonths[coveredMonths.length - 1].split("-").map(Number);
    let y = sy;
    let m = sm;
    while (y < ey || (y === ey && m <= em)) {
      const key = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
      if (!monthTotals.has(key)) missingMonths.push(key);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  const currentMonth = todayIso.slice(0, 7);
  const incompleteMonths = coveredMonths.filter(m => m === currentMonth);

  return {
    coveredMonths,
    missingMonths, // Gerçek sıfırdan ayrı olarak hiç kaydı bulunmayan aylar
    incompleteMonths,
    monthTotals: Object.fromEntries([...monthTotals.entries()].sort()),
    quarterTotals: Object.fromEntries([...quarterTotals.entries()].sort()),
    weekTotals: Object.fromEntries([...weekTotals.entries()].sort()),
    hasLeapDay,
    leapDayNote: hasLeapDay ? "29 Şubat gözlemi içeriyor; eşit gün karşılaştırması önerilir." : null,
    equalDayWindowDays: hasLeapDay ? 28 : 30,
    calendarMetadata: { weekStartsOn, fiscalYearStartMonth: fyStart },
  };
}
