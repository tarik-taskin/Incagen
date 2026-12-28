import { describe, expect, it } from "vitest";
import {
  auditDocumentSequence,
  auditInvoiceBreakdown,
  buildDocumentCoverageMap,
  buildValidationVoucher,
  convertUnitsWithTable,
  createPeriodLockManager,
  evaluateDiscountChain,
  parseBankMovements,
  reconcileInternalTransfers,
  trackDueDateHistory,
} from "./task47-doc-audit";

describe("TASK-0047/201-300 document audit engines", () => {
  it("201-240: computes 2/3 coverage, A009..A011 -> A010, 0.01 kuruş diff, and 100 -> -10% -> -10% = 81", () => {
    const cov = buildDocumentCoverageMap({
      docTypes: ["invoice"],
      periods: ["2026-01", "2026-02", "2026-03"],
      expectedPerCell: { invoice: 1 },
      entries: [
        { docType: "invoice", period: "2026-01", status: "received" },
        { docType: "invoice", period: "2026-02", status: "received" },
      ],
    });
    expect(cov.coveragePct).toBe(66.67);

    expect(auditDocumentSequence([{ raw: "A009" }, { raw: "A011" }]).missing).toEqual(["A010"]);
    expect(auditInvoiceBreakdown({
      lines: [{ id: "1", gross: 100, lineDiscount: 0 }],
      docDiscount: 0,
      sourceTax: 0,
      taxInclusive: false,
      sourceDocumentTotal: 99.99,
    }).diffFromSource).toBe(0.01);

    expect(evaluateDiscountChain(100, [
      { id: "d1", kind: "percent", value: 10 },
      { id: "d2", kind: "percent", value: 10 },
    ]).finalAmount).toBe(81);
  });

  it("241-300: converts 2x12+3=27, extracts bank refs without dates, nets 100 transfer + 2 fee -> 2, tracks due dates, locks, and builds voucher", () => {
    const conv = convertUnitsWithTable(
      [{ sku: "P1", date: "2026-01-15", cases: 2, singles: 3, category: "count" }],
      [{ sku: "P1", validFrom: "2026-01-01", factor: 12, category: "count" }],
    );
    expect(conv.totalSingles).toBe(27);

    const bank = parseBankMovements([{ id: "m1", memo: "2026-01-10 ödeme INV-00456", amount: -100, fee: 2 }]);
    expect(bank[0].candidateRefs).toEqual(["INV-00456"]);
    expect(bank[0].hasFee).toBe(true);
    expect("memo" in bank[0].sharedSummary).toBe(false);

    const tr = reconcileInternalTransfers([
      { id: "t1", account: "A", date: "2026-01-10", amount: -100, currency: "TRY" },
      { id: "t2", account: "B", date: "2026-01-10", amount: 100, currency: "TRY" },
      { id: "f1", account: "A", date: "2026-01-10", amount: -2, currency: "TRY", isFee: true },
    ]);
    expect(tr.pairs).toEqual([["t1", "t2"]]);
    expect(tr.netOutflow).toBe(2);

    const due = trackDueDateHistory([
      { effectiveDate: "2026-01-01", dueDate: "2026-01-10" },
      { effectiveDate: "2026-01-05", dueDate: "2026-01-20", reason: "ext 1" },
      { effectiveDate: "2026-01-12", dueDate: "2026-01-25", reason: "ext 2" },
    ]);
    expect(due.initialDue).toBe("2026-01-10");
    expect(due.extensions).toBe(2);
    expect(due.totalExtendedDays).toBe(15);

    const lock = createPeriodLockManager();
    lock.lock("2026-01", ["s1"]);
    expect(lock.evaluateIncomingEdit("2026-01", "2026-02").carryoverWarning).toBe(true);

    const v = buildValidationVoucher({
      startCount: 10, addedCount: 2, removedCount: 1, exclusionsByReason: {}, balancesByCurrency: { TRY: 50 }, unexplainedDiff: 0, filters: {}, version: "v1",
    });
    expect(v).toMatchObject({ endCount: 11, canClose: true, containsPersonalNames: false });
  });
});
