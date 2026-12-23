import { describe, expect, it } from "vitest";
import {
  assertPreviewParserParity,
  classifyTrailingShortVsEmptyCells,
  findExtraColumnRows,
  inspectEscapedQuotes,
  parseDelimitedPreviewRows,
  recomputeColumnDistribution,
  requiresManualDelimiterChoice,
  scoreDelimiterCandidates,
  visualizeTabDelimiter,
} from "./delimiter-inspector";

describe("delimiter-inspector (TASK-0041/041-050)", () => {
  it("041-043: scores delimiters, visualizes tabs, and requires manual choice on tie or zero score", () => {
    const semiScores = scoreDelimiterCandidates("ad;tutar;not\nCloud;100;ok\nOps;200;tam");
    expect(semiScores[0]).toMatchObject({ delimiter: ";", modeColumns: 3 });
    expect(requiresManualDelimiterChoice(semiScores)).toBe(false);

    expect(visualizeTabDelimiter("a\tb\tc")).toBe("a⇥b⇥c");

    const tied = [
      { delimiter: "," as const, score: 4, consistentRows: 2, modeColumns: 3 },
      { delimiter: ";" as const, score: 4, consistentRows: 2, modeColumns: 3 },
    ];
    expect(requiresManualDelimiterChoice(tied)).toBe(true);
    expect(requiresManualDelimiterChoice([{ delimiter: "," as const, score: 0, consistentRows: 0, modeColumns: 0 }])).toBe(true);
  });

  it("044-046: preserves quoted delimiters, handles escaped quotes, and locates unclosed quotes", () => {
    const quoted = parseDelimitedPreviewRows("ad,aciklama\nCloud,\"Istanbul, TR\"\nOps,\"Dediki \"\"tamam\"\"\"", ",");
    expect(quoted.unclosedQuote).toBeNull();
    expect(quoted.rows).toEqual([
      ["ad", "aciklama"],
      ["Cloud", "Istanbul, TR"],
      ["Ops", "Dediki \"tamam\""],
    ]);

    expect(inspectEscapedQuotes("Ops,\"Dediki \"\"tamam\"\"\"").count).toBe(2);

    const broken = parseDelimitedPreviewRows("ad,not\nCloud,\"acik kaldi", ",");
    expect(broken.unclosedQuote).toEqual({ line: 2, column: 7 });
  });

  it("047-050: lists up to 3 extra-column rows, distinguishes short vs empty, recomputes distribution, and enforces parity", () => {
    const extras = findExtraColumnRows([["a", "b"], ["1", "2", "3"], ["1", "2", "3"], ["1", "2", "3"], ["1", "2", "3"]], 2);
    expect(extras).toHaveLength(3);
    expect(extras.map(e => e.rowIndex)).toEqual([1, 2, 3]);

    expect(classifyTrailingShortVsEmptyCells(["Cloud", ""], 3)).toEqual({
      isShortRow: true,
      missingTrailingCount: 1,
      emptyCellIndices: [1],
    });
    expect(classifyTrailingShortVsEmptyCells(["Cloud", "", "ok"], 3)).toEqual({
      isShortRow: false,
      missingTrailingCount: 0,
      emptyCellIndices: [1],
    });

    expect(recomputeColumnDistribution("a;b\n1;2\n3;4;5", ";")).toEqual({ 2: 2, 3: 1 });
    expect(() => assertPreviewParserParity(3, 3)).not.toThrow();
    expect(() => assertPreviewParserParity(3, 4)).toThrow(/uyuşmuyor/);
  });
});
