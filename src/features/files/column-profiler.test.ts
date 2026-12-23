import { describe, expect, it } from "vitest";
import {
  computeFillRatio,
  computeMixedTypeRatios,
  computeSampleCoverageRatio,
  countDistinctValues,
  countInvisibleWhitespaceCells,
  createProfileCache,
  findFirstTypeChangeCell,
  shouldKeepLeadingZeroCodeAsText,
  topFrequentValuesWithRareBucket,
} from "./column-profiler";

describe("column-profiler (TASK-0041/071-080)", () => {
  it("071-074: computes fill ratio, distinct count, top-5 values, and rare bucket", () => {
    expect(computeFillRatio(["a", "", null, "b"])).toEqual({
      total: 4, filled: 2, empty: 2, fillRatio: 0.5, emptyRatio: 0.5,
    });
    expect(countDistinctValues(["a", "a", "b", " "])).toBe(2);

    const freq = topFrequentValuesWithRareBucket(["a", "a", "a", "b", "b", "c", "d", "e", "f", "g"], 5);
    expect(freq.top).toHaveLength(5);
    expect(freq.top[0]).toEqual({ value: "a", count: 3 });
    expect(freq.rareGroup).toEqual({ distinctCount: 2, totalCount: 2 });
  });

  it("075-078: detects mixed types, locates first change cell, keeps leading zeros, and counts invisible spaces", () => {
    const mixed = computeMixedTypeRatios([10, 20, "hata", ""]);
    expect(mixed.isMixed).toBe(true);
    expect(mixed.ratios.number).toBeCloseTo(2 / 3);
    expect(findFirstTypeChangeCell([10, 20, "hata", 40], "C", 2)).toEqual({
      address: "C4",
      index: 2,
      expectedType: "number",
      actualType: "text",
    });

    expect(shouldKeepLeadingZeroCodeAsText("00125")).toBe(true);
    expect(shouldKeepLeadingZeroCodeAsText("0")).toBe(false);
    expect(shouldKeepLeadingZeroCodeAsText("125")).toBe(false);
    expect(countInvisibleWhitespaceCells(["ok", "a\u00A0b", "x\u200B", " lead"])).toBe(3);
  });

  it("079-080: invalidates profile cache on range change and reports sample coverage", () => {
    const cache = createProfileCache("A1:B10", { count: 10 });
    expect(cache.read("A1:B10")).toEqual({ count: 10 });
    expect(cache.read("A1:B20")).toBeNull();
    expect(computeSampleCoverageRatio(50, 200)).toEqual({
      sampledRows: 50, totalRows: 200, isSampled: true, coverageRatio: 0.25,
    });
    expect(computeSampleCoverageRatio(250, 200)).toMatchObject({ sampledRows: 200, isSampled: false, coverageRatio: 1 });
  });
});
