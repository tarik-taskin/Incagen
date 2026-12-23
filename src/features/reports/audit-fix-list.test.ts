import { describe, expect, it } from "vitest";
import { createAuditFixListCsv, diffAuditFixLists, groupAuditFixIssues } from "./audit-fix-list";

describe("audit-fix-list", () => {
  it("groups errors by type, filters blank-only, exports PII-free CSV, and diffs 6 -> 2 as 4 resolved and 2 open", () => {
    const previous = [
      { sheet: "Ocak", row: 2, code: "format" },
      { sheet: "Ocak", row: 3, code: "format" },
      { sheet: "Ocak", row: 4, code: "measure" },
      { sheet: "Ocak", row: 5, code: "measure" },
      { sheet: "Ocak", row: 6, code: "group" },
      { sheet: "Ocak", row: 7, code: "precision" },
    ];
    const next = [
      { sheet: "Ocak", row: 3, code: "format" },
      { sheet: "Ocak", row: 7, code: "precision" },
    ];

    expect(groupAuditFixIssues(previous).map(g => [g.code, g.count])).toEqual([
      ["format", 2],
      ["measure", 2],
      ["group", 1],
      ["precision", 1],
    ]);
    expect(groupAuditFixIssues(previous, true).map(g => [g.code, g.count])).toEqual([["measure", 2]]);
    expect(diffAuditFixLists(previous, next)).toEqual({
      mode: "keyed",
      resolvedCount: 4,
      openCount: 2,
      newCount: 0,
      deltaTotal: -4,
    });
    expect(createAuditFixListCsv(next)).toBe('sheet,row,code\n"Ocak",3,"format"\n"Ocak",7,"precision"');
  });

  it("uses count-only diff without false resolved/new counts when row ids are not stable", () => {
    const previous = [
      { sheet: "Ocak", row: 2, code: "format" },
      { sheet: "Ocak", row: 5, code: "measure" },
    ];
    const nextReordered = [
      { sheet: "Ocak", row: 3, code: "format" },
      { sheet: "Ocak", row: 6, code: "measure" },
    ];
    expect(diffAuditFixLists(previous, nextReordered, { hasStableRowIds: false })).toEqual({
      mode: "count-only",
      resolvedCount: 0,
      openCount: 2,
      newCount: 0,
      deltaTotal: 0,
    });
    expect(diffAuditFixLists(previous, [nextReordered[0]], { hasStableRowIds: false }).deltaTotal).toBe(-1);
  });
});
