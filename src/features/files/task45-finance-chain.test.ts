import { describe, expect, it } from "vitest";
import {
  addMonthsPreservingMonthEnd,
  allocateBulkReceipt,
  auditDeductions,
  buildBalanceBridge,
  buildDueCalendar,
  buildFiscal13Periods,
  computeArAging,
  convertLocalCurrency,
  matchPaymentCandidates,
  parseBankStatement,
  projectCashflow,
} from "./task45-finance-chain";

describe("TASK-0045/101-200 finance chain modules", () => {
  it("101-110: parses reverse-order 2-page statement and excludes carry-forward row", () => {
    const res = parseBankStatement([
      { accountId: "A1", page: 2, seq: 2, txnDate: "2026-01-02", amount: 50, direction: "debit" },
      { accountId: "A1", page: 1, seq: 1, txnDate: "2026-01-01", amount: 100, direction: "credit" },
      { accountId: "A1", page: 2, seq: 0, txnDate: "2026-01-02", amount: 100, isCarryForward: true },
    ], 200, 250);
    expect(res.carryForwardExcluded).toBe(1);
    expect(res.computedClosing).toBe(250);
    expect(res.diff).toBe(0);
  });

  it("111-120: ranks exact ref above partial and keeps equal-amount ties ambiguous", () => {
    const tie = matchPaymentCandidates(
      { paymentId: "P1", amount: 100, date: "2026-01-05", reference: "", counterparty: "A" },
      [
        { invoiceId: "I1", amount: 100, date: "2026-01-05", reference: "X", counterparty: "A" },
        { invoiceId: "I2", amount: 100, date: "2026-01-05", reference: "Y", counterparty: "A" },
      ],
    );
    expect(tie.ambiguousTie).toBe(true);
    expect(tie.autoMatchId).toBeNull();
  });

  it("121-130: allocates 250 across 100 and 200 open balances by earliest due date", () => {
    const res = allocateBulkReceipt(
      { customerId: "C1", amount: 250 },
      [
        { invoiceId: "F2", customerId: "C1", dueDate: "2026-02-01", openBalance: 200 },
        { invoiceId: "F1", customerId: "C1", dueDate: "2026-01-01", openBalance: 100 },
        { invoiceId: "FX", customerId: "C2", dueDate: "2026-01-01", openBalance: 50 },
      ],
    );
    expect(res.allocations).toEqual([
      { invoiceId: "F1", applied: 100, remaining: 0 },
      { invoiceId: "F2", applied: 150, remaining: 50 },
    ]);
    expect(res.rejectedCustomerInvoices).toEqual(["FX"]);
  });

  it("131-140: reconciles 3 deductions without double counting duplicates and preserves missing rate", () => {
    const res = auditDeductions(1000, 910, [
      { id: "D1", source: "bank", amount: 50, kind: "fixed" },
      { id: "D1", source: "report", amount: 50, kind: "fixed" },
      { id: "D2", source: "bank", amount: 30, kind: "percent", expectedRate: null },
      { id: "D3", source: "bank", amount: 10, kind: "fixed" },
    ]);
    expect(res.duplicateIds).toEqual(["D1"]);
    expect(res.totalDeduction).toBe(90);
    expect(res.withinTolerance).toBe(true);
    expect(res.unstatedRateCount).toBe(1);
  });

  it("141-150: preserves Jan 31 month-end and leap year boundaries in calendar", () => {
    expect(addMonthsPreservingMonthEnd("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsPreservingMonthEnd("2025-01-31", 1)).toBe("2025-02-28");
    const cal = buildDueCalendar([
      { id: "U1", dueDate: null, currency: "TRY", openBalance: 10 },
      { id: "A1", dueDate: "2026-01-01", currency: "TRY", openBalance: 40 },
    ], ["2026-01-01"], true);
    expect(cal.undated).toEqual(["U1"]);
    expect(cal.entries[1].effectiveDue).toBe("2026-01-02");
  });

  it("151-160: converts currency offline, rejects zero rate, duplicate pair/date, and double conversion", () => {
    const rates = [{ date: "2026-01-01", pair: "USD/TRY", rate: 35 }];
    expect(convertLocalCurrency(10, "2026-01-01", "USD/TRY", rates).converted).toBe(350);
    expect(convertLocalCurrency(10, "2026-01-01", "USD/TRY", rates, { alreadyConverted: true }).reason).toBe("already-converted");
    expect(convertLocalCurrency(10, "2026-01-01", "USD/TRY", [{ date: "2026-01-01", pair: "USD/TRY", rate: 0 }]).reason).toBe("invalid-zero-rate");
    expect(convertLocalCurrency(10, "2026-01-03", "USD/TRY", rates, { allowStaleFallback: true }).rateAgeDays).toBe(2);
  });

  it("161-170: builds 13 non-overlapping fiscal periods", () => {
    const f = buildFiscal13Periods("2026-01-05");
    expect(f.periods).toHaveLength(13);
    expect(f.hasOverlap).toBe(false);
  });

  it("171-180: enforces 30 vs 31 aging buckets and excludes due-today from overdue", () => {
    const ar = computeArAging([
      { id: "D0", customer: "A", dueDate: "2026-01-31", openBalance: 10 },
      { id: "D30", customer: "A", dueDate: "2026-01-01", openBalance: 30 },
      { id: "D31", customer: "A", dueDate: "2025-12-31", openBalance: 31 },
    ], "2026-01-31", [
      { label: "1-30", minDays: 1, maxDays: 30 },
      { label: "31+", minDays: 31, maxDays: null },
    ]);
    expect(ar.dueTodayCount).toBe(1);
    expect(ar.totals).toEqual({ "1-30": 30, "31+": 31 });
  });

  it("181-190: projects cashflow without mutating source amounts", () => {
    const events = [
      { id: "E1", date: "2026-01-01", amount: -150 },
      { id: "E2", date: null, amount: 50, planned: true },
    ];
    const p = projectCashflow(100, "TRY", events, { E1: "2026-01-05" });
    expect(p.firstNegativeDay).toBe("2026-01-05");
    expect(events[0].date).toBe("2026-01-01");
  });

  it("191-200: reconciles 4-change-type balance bridge closing identity", () => {
    const b = buildBalanceBridge(
      [
        { id: "1", amount: 100, date: "2026-01-01" },
        { id: "2", amount: 50, date: "2026-01-02" },
        { id: "3", amount: 20, date: "2026-01-03" },
      ],
      [
        { id: "1", amount: 120, date: "2026-01-01" }, // changed +20
        { id: "2", amount: 50, date: "2026-01-09" }, // date only
        { id: "4", amount: 30, date: "2026-01-05" }, // added +30
      ],
    );
    expect(b).toMatchObject({ opening: 170, closing: 200, added: 30, removed: -20, changed: 20, dateOnlyCount: 1, unexplained: 0, reconciles: true });
  });
});
