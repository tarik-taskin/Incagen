import { describe, expect, it } from "vitest";
import { detectRuleConflicts, evaluateValidationRules } from "./rule-checks";
import { computeBasketAnalytics } from "./basket-analytics";
import { computeProductAffinity } from "./product-affinity";
import { mapSalesHeader } from "./multilingual-headers";
import { groupLinesByLength, inspectFixedWidthLine, parseFixedWidthFields } from "./fixed-width-parser";

describe("Wave 5 modules (0041/131-140, 0042/031-050, 0043/021-040)", () => {
  it("0041/131-140: evaluates min/max/allowed/conditional/date/qty×price rules and detects conflicts", () => {
    expect(detectRuleConflicts([{ id: "r1", kind: "min", column: 0, value: 10 }, { id: "r2", kind: "max", column: 0, value: 5 }])).toEqual(["r1↔r2"]);
    const res = evaluateValidationRules(
      [
        ["İade", 2, 10, 25, "2026-02-01", "2026-01-01", ""],
        ["Satış", 3, 10, 30, "2026-01-01", "2026-01-02", "ok"],
      ],
      [
        { id: "math", kind: "qty-times-price", qtyColumn: 1, priceColumn: 2, totalColumn: 3, tolerance: 0.01 },
        { id: "dates", kind: "date-order", startColumn: 4, endColumn: 5 },
        { id: "req", kind: "required-if", whenColumn: 0, whenEquals: "İade", targetColumn: 6 },
        { id: "off", kind: "min", column: 1, value: 100, enabled: false },
      ],
    );
    expect(res.uniqueAffectedRowCount).toBe(1);
    expect(res.affectedRowsByRule.math).toBe(1);
    expect(res.affectedRowsByRule.dates).toBe(1);
    expect(res.affectedRowsByRule.req).toBe(1);
    expect(res.affectedRowsByRule.off).toBeUndefined();
  });

  it("0042/031-050: computes basket analytics and non-causal product affinity", () => {
    const basket = computeBasketAnalytics([
      { store: "A", receiptId: "1", sku: "X", quantity: 2, netAmount: 100, hour: 10 },
      { store: "A", receiptId: "1", sku: "Y", quantity: 1, netAmount: 50, hour: 10 },
      { store: "A", receiptId: "2", sku: "X", quantity: 1, netAmount: -20, hour: 11 },
      { store: "A", receiptId: "3", sku: "Z", quantity: 1, netAmount: 500, cancelled: true },
    ]);
    expect(basket.validBasketCount).toBe(2);
    expect(basket.cancelledBasketCount).toBe(1);
    expect(basket.averageBasketRevenue).toBe(65);
    expect(basket.negativeNetBasketIds).toEqual(["A::2"]);

    const pairs = computeProductAffinity([
      { receiptId: "r1", items: ["Elma", "Elma", "Süt"] },
      { receiptId: "r2", items: ["Elma", "Süt", "Ekmek"] },
      { receiptId: "r3", items: ["Elma"] },
    ], { minReceipts: 2 });
    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.pair).toEqual(["Elma", "Süt"]);
    expect(pairs[0]?.coOccurrenceCount).toBe(2);
    expect(pairs[0]?.caveat).toBe("association-not-causation");
  });

  it("0043/021-040: maps multilingual headers preserving units/bidi and parses Turkish fixed-width fields", () => {
    expect(mapSalesHeader("Tutar (USD)").columnKey).toBe("revenue::USD");
    expect(mapSalesHeader("Tutar (EUR)").columnKey).toBe("revenue::EUR");
    expect(mapSalesHeader("\u200Fالمبلغ\u200F", { locale: "ar" }).canonicalField).toBe("revenue");
    expect(mapSalesHeader("Özel Alan", { sessionOverrides: { "Özel Alan": "customer" } }).canonicalField).toBe("customer");

    const line = "Şeker  00125";
    const info = inspectFixedWidthLine(line);
    expect(info.hasMultibyteChars).toBe(true);
    expect(groupLinesByLength([line, "abc"])[line.length]).toEqual([line]);
    const parsed = parseFixedWidthFields(line, [
      { name: "urun", startChar: 0, endChar: 7 },
      { name: "kod", startChar: 7, endChar: 12 },
    ]);
    expect(parsed).toEqual({ urun: "Şeker", kod: "00125" });
  });
});
