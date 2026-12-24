// TASK-0042/071-080: Müşteri kohortları (ilk alım ayı, M+k elde tutma, gelecek dönem null ayrımı, küçük grup bastırma).
export interface CohortPurchaseEvent {
  customerId: string;
  month: string; // YYYY-MM
}

export interface CohortRow {
  cohortMonth: string;
  initialSize: number;
  offsets: Array<number | null>; // null = henüz gözlenmeyen gelecek dönem (0 değil)
  m1RetentionRate: number | null;
  suppressed: boolean;
}

// YYYY-MM iki ay arasındaki farkı tam sayı ay olarak hesaplar.
function monthDiff(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

// 071-080: Aynı ay tekrarını tek aktif müşteri sayarak kohort matrisi ve geri dönen müşteri sayısını üretir.
export function computeCustomerCohorts(
  events: readonly CohortPurchaseEvent[],
  options?: { maxObservedMonth?: string; minCohortSize?: number; priorWindowIncomplete?: boolean },
) {
  const minCohortSize = Math.max(1, options?.minCohortSize ?? 1);
  const monthsByCustomer = new Map<string, Set<string>>();
  let maxMonth = options?.maxObservedMonth ?? "";

  for (const ev of events) {
    if (!/^\d{4}-\d{2}$/.test(ev.month)) continue;
    const set = monthsByCustomer.get(ev.customerId) ?? new Set<string>();
    set.add(ev.month);
    monthsByCustomer.set(ev.customerId, set);
    if (ev.month > maxMonth) maxMonth = ev.month;
  }

  const cohorts = new Map<string, Set<string>>();
  const activeByOffset = new Map<string, Map<number, Set<string>>>();
  let reactivatedCustomerCount = 0;

  for (const [customerId, monthSet] of monthsByCustomer.entries()) {
    const sorted = Array.from(monthSet).sort();
    const first = sorted[0];
    const group = cohorts.get(first) ?? new Set<string>();
    group.add(customerId);
    cohorts.set(first, group);

    const offsetMap = activeByOffset.get(first) ?? new Map<number, Set<string>>();
    for (let i = 0; i < sorted.length; i += 1) {
      const m = sorted[i];
      const off = monthDiff(first, m);
      const users = offsetMap.get(off) ?? new Set<string>();
      users.add(customerId);
      offsetMap.set(off, users);
      if (i > 0 && monthDiff(sorted[i - 1], m) > 1) reactivatedCustomerCount += 1;
    }
    activeByOffset.set(first, offsetMap);
  }

  const cohortMonths = Array.from(cohorts.keys()).sort();
  const maxOffset = cohortMonths.length > 0 && maxMonth
    ? Math.max(0, ...cohortMonths.map(cm => monthDiff(cm, maxMonth)))
    : 0;

  const rows: CohortRow[] = cohortMonths.map(cm => {
    const initialSize = cohorts.get(cm)!.size;
    const suppressed = initialSize < minCohortSize;
    const offsetMap = activeByOffset.get(cm)!;
    const offsets: Array<number | null> = [];
    for (let k = 0; k <= maxOffset; k += 1) {
      const allowedMax = maxMonth ? monthDiff(cm, maxMonth) : 0;
      if (k > allowedMax) offsets.push(null); // henüz gözlenmedi
      else if (suppressed) offsets.push(null);
      else offsets.push(offsetMap.get(k)?.size ?? 0);
    }
    const m1 = offsets[1];
    return {
      cohortMonth: cm,
      initialSize,
      offsets,
      m1RetentionRate: !suppressed && typeof m1 === "number" && initialSize > 0 ? Number((m1 / initialSize).toFixed(4)) : null,
      suppressed,
    };
  });

  // 080: Kişisel müşteri kimliği olmadan CSV çıktısı üretir.
  const toCsv = () => {
    const header = ["cohortMonth", "initialSize", ...Array.from({ length: maxOffset + 1 }, (_, k) => `M${k}`)];
    const body = rows.map(r => [
      r.cohortMonth,
      r.suppressed ? `<${minCohortSize}` : String(r.initialSize),
      ...r.offsets.map(v => (v === null ? "" : String(v))),
    ]);
    return [header.join(","), ...body.map(line => line.join(","))].join("\n");
  };

  return {
    rows,
    maxOffset,
    reactivatedCustomerCount,
    priorWindowIncomplete: options?.priorWindowIncomplete === true,
    toCsv,
  };
}
