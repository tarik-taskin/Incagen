import { describe, expect, it } from "vitest";
import { createAuditFixListCsv, diffAuditFixLists, diffFullTableAudits, groupAuditFixIssues, mergeServerAuditGroups } from "./audit-fix-list";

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

  it("0040/101-120: diffs full server totals (501 -> 51 = -450), blocks incomplete scans, and surfaces off-sample codes", () => {
    const sample50 = Array.from({ length: 50 }, (_, idx) => ({ sheet: "Ocak", row: idx + 2, code: "invalid-measure" }));
    const prev = { unscannedRows: 0, countsByCode: { "invalid-measure": 500, "blank-group": 1 }, issues: sample50 };
    const next = { unscannedRows: 0, countsByCode: { "invalid-measure": 51 }, issues: sample50 };
    const diff = diffFullTableAudits(prev, next);
    expect(diff).toEqual({
      mode: "server-totals",
      previousTotal: 501,
      nextTotal: 51,
      deltaTotal: -450,
      byCode: { "invalid-measure": -449, "blank-group": -1 },
    });

    // Eksik taramada kesin fark üretilmez.
    expect(diffFullTableAudits({ ...prev, unscannedRows: 10 }, next)).toMatchObject({
      mode: "incomplete-scan",
      deltaTotal: null,
    });

    // İlk 50 örneğe girmeyen blank-group türü yine de sunucu adediyle görünür.
    expect(mergeServerAuditGroups(prev.countsByCode, sample50)).toEqual([
      { code: "invalid-measure", count: 500, sampleRows: [2, 3, 4, 5, 6] },
      { code: "blank-group", count: 1, sampleRows: [] },
    ]);
  });
});
