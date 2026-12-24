import { describe, expect, it } from "vitest";
import { computeSalesBridge } from "./sales-bridge";

describe("computeSalesBridge (0042/001-010)", () => {
  it("reconciles 10x20 -> 12x25 as base 200, end 300, volume +40, price +60, total delta 100", () => {
    const result = computeSalesBridge([
      { product: "A", baseQty: 10, baseUnitPrice: 20, endQty: 12, endUnitPrice: 25 },
    ]);
    expect(result.methodOrder).toBe("volume-at-old-price-then-price-at-new-qty");
    expect(result.baseRevenue).toBe(200);
    expect(result.endRevenue).toBe(300);
    expect(result.volumeEffect).toBe(40);
    expect(result.priceEffect).toBe(60);
    expect(result.totalDelta).toBe(100);
    expect(result.reconciledDelta).toBe(100);
    expect(result.reconciles).toBe(true);
  });

  it("separates new and discontinued products without double counting", () => {
    const result = computeSalesBridge([
      { product: "Core", baseQty: 10, baseUnitPrice: 20, endQty: 12, endUnitPrice: 25 },
      { product: "NewSKU", baseQty: 0, baseUnitPrice: 0, endQty: 5, endUnitPrice: 10 },
      { product: "OldSKU", baseQty: 4, baseUnitPrice: 15, endQty: 0, endUnitPrice: 0 },
    ]);
    expect(result.baseRevenue).toBe(260);
    expect(result.endRevenue).toBe(350);
    expect(result.totalDelta).toBe(90);
    expect(result.volumeEffect).toBe(40);
    expect(result.priceEffect).toBe(60);
    expect(result.newProductContribution).toBe(50);
    expect(result.discontinuedContribution).toBe(-60);
    expect(result.reconciledDelta).toBe(90);
    expect(result.reconciles).toBe(true);
  });
});
