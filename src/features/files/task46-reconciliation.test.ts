import { describe, expect, it } from "vitest";
import {
  analyzeQuoteToInvoiceVariance,
  applyInvoiceAdjustmentChain,
  applyPaymentReversals,
  buildChainClosingSummary,
  buildInstallmentPlan,
  closeShortShipment,
  compareSupplierOffers,
  computeWeightedCollectionDays,
  draftPartyNetting,
  reconcileThreeWayMatch,
} from "./task46-reconciliation";

describe("TASK-0046/101-200 reconciliation modules", () => {
  it("101-130: isolates price vs qty variance, reconciles 10/8/9 match, and closes 4-3=1 short shipment", () => {
    expect(analyzeQuoteToInvoiceVariance(10, 5, 10, 8)).toMatchObject({ priceVariance: 0, qtyVariance: 30, totalVariance: 30 });
    expect(reconcileThreeWayMatch({ orderedQty: 10, deliveredQty: 8, invoicedQty: 9 })).toMatchObject({
      invoicedOverDelivered: 1,
      unbilledDelivered: 0,
      qtyBreach: true,
    });
    expect(closeShortShipment(4, 3, "discontinued")).toMatchObject({ ok: true, closedQty: 3, remainingOpen: 1 });
    expect(closeShortShipment(1, 3, "revert", true).remainingOpen).toBe(4);
  });

  it("131-160: applies 100-30+5=75 chain with dedup, puts remainder cent on last installment, and blocks excess reversal", () => {
    const chain = applyInvoiceAdjustmentChain(100, [
      { id: "a1", date: "2026-01-01", amount: -30, invoiceRef: "I1" },
      { id: "a1", date: "2026-01-01", amount: -30, invoiceRef: "I1" },
      { id: "a2", date: "2026-01-02", amount: 5, invoiceRef: "I1" },
      { id: "a3", date: "2026-01-03", amount: 9, invoiceRef: null },
    ]);
    expect(chain).toMatchObject({ netAmount: 75, duplicates: ["a1"], missingRef: ["a3"] });

    const plan = buildInstallmentPlan(100, 3, "2026-01-31");
    expect(plan.installments.map(i => i.amount)).toEqual([33.33, 33.33, 33.34]);
    expect(plan.sumAmount).toBe(100);

    expect(applyPaymentReversals(100, [{ id: "r1", amount: 120, matched: true }]).stopped).toBe(true);
    expect(applyPaymentReversals(100, [{ id: "r1", amount: 40, matched: true }, { id: "r2", amount: 60, matched: true }]).remainingPayment).toBe(0);
  });

  it("161-200: nets 80-50=30 in matching currency, weights 10&20 days to 15, and protects supplier currency isolation", () => {
    expect(draftPartyNetting(80, 50, "TRY", "TRY")).toMatchObject({ applied: 50, remainingReceivable: 30, remainingPayable: 0 });
    expect(draftPartyNetting(80, 50, "TRY", "USD").stopped).toBe(true);

    expect(computeWeightedCollectionDays([{ amount: 100, days: 10 }, { amount: 100, days: 20 }, { amount: 50, days: null }])).toMatchObject({
      weightedDays: 15,
      missingDateCount: 1,
    });

    const offers = compareSupplierOffers([
      { supplier: "Single", currency: "TRY", unitPrice: 1, samples: 1 },
      { supplier: "Proven", currency: "TRY", unitPrice: 5, samples: 4 },
      { supplier: "Euro", currency: "EUR", unitPrice: 2, samples: 3 },
    ]);
    expect(offers.TRY[0].supplier).toBe("Proven");
    expect(offers.EUR[0].supplier).toBe("Euro");

    expect(buildChainClosingSummary([
      { id: "c1", unlinkedAmount: 0, badDateOrder: false, reasons: [] },
      { id: "c2", unlinkedAmount: 25, badDateOrder: true, reasons: ["late", "dup"] },
    ])).toEqual({ unlinkedTotal: 25, badDateIds: ["c2"], cleanIds: ["c1"], uniqueOpenCount: 1 });
  });
});
