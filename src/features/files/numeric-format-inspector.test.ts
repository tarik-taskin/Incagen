import { describe, expect, it } from "vitest";
import {
  buildConversionBeforeAfterCsv,
  explainPercentageFactor,
  extractCurrencyCodeAndAmount,
  isScientificNotationIdentifier,
  listMixedCurrencies,
  normalizeArabicIndicDigits,
  parseAccountingNegative,
  parseNbspThousands,
  parseTrailingMinus,
  previewDecimalPrecisionLoss,
} from "./numeric-format-inspector";

describe("numeric-format-inspector (TASK-0041/081-090)", () => {
  it("081-084: parses accounting negatives, trailing minus, NBSP thousands, and Arabic-Indic digits", () => {
    expect(parseAccountingNegative("(1,250.50)")).toBe(-1250.5);
    expect(parseAccountingNegative("(1,2,3.45)")).toBeNull();
    expect(parseAccountingNegative("1,250.50")).toBeNull();
    expect(parseTrailingMinus("1250-")).toEqual({ value: -1250, format: "trailing-minus" });
    expect(parseNbspThousands("1\u00A0250,50")).toBe(1250.5);
    expect(parseNbspThousands("12\u00A034")).toBeNull();
    expect(normalizeArabicIndicDigits("١٬٢٥٠٫٥٠")).toBe("1,250.50");
  });

  it("085-087: explains percentages and splits/lists mixed currencies", () => {
    expect(explainPercentageFactor("12%")).toMatchObject({ factor: 0.12, displayPercent: 12 });
    expect(extractCurrencyCodeAndAmount("1.250,50 TRY")).toEqual({ currency: "TRY", amountRaw: "1.250,50" });
    expect(extractCurrencyCodeAndAmount("€40")).toEqual({ currency: "EUR", amountRaw: "40" });
    expect(listMixedCurrencies(["100 USD", "200 EUR", "50 USD"])).toEqual({ currencies: ["EUR", "USD"], isMixed: true });
  });

  it("088-090: separates scientific IDs, flags precision loss, and exports safe before/after CSV", () => {
    expect(isScientificNotationIdentifier("1.23E+15")).toBe(true);
    expect(isScientificNotationIdentifier("1.23E+2")).toBe(false);
    expect(previewDecimalPrecisionLoss("1234567890123456.78")).toMatchObject({ significantDigits: 18, losesPrecision: true });
    expect(previewDecimalPrecisionLoss("123.45")).toMatchObject({ significantDigits: 5, losesPrecision: false });

    const csv = buildConversionBeforeAfterCsv([{ row: 2, before: "=1+1", after: "2" }]);
    expect(csv).toBe("row,before,after\n2,\"'=1+1\",\"2\"");
  });
});
