import { describe, expect, it } from "vitest";
import {
  buildFindingRelationMap,
  buildPlainTextExcerpt,
  chunkColumnsForPrint,
  createBookmarkStore,
  createGlossaryStore,
  createReadingHistoryStore,
  createReadingListStore,
  sliceSourceRowLens,
  summarizeDecisions,
} from "./task45-report-tools";

describe("TASK-0045/201-300 report tools", () => {
  it("201-210: deduplicates reading list, reorders without drag, hides private notes, and undoes clear", () => {
    const list = createReadingListStore();
    list.setTitle("Yönetim Özeti");
    expect(list.add({ findingId: "f1", section: "s1", privateNote: "Gizli" }).added).toBe(true);
    expect(list.add({ findingId: "f1", section: "s1" }).added).toBe(false);
    list.add({ findingId: "f2", section: "s2" });
    expect(list.move(1, -1)).toBe(true);
    expect(list.list(false)[0].findingId).toBe("f2");
    expect(list.list(false)[1].privateNote).toBeUndefined();
    list.clear();
    expect(list.undoClear()).toBe(true);
    expect(list.list()).toHaveLength(2);
  });

  it("221-240: slices neighbor rows cleanly and separates shared-row from equal-value-only findings", () => {
    const lens = sliceSourceRowLens([{ row: 2 }, { row: 5 }, { row: 6 }], 2, 1, new Set([2, 6]));
    expect(lens.found).toBe(true);
    expect(lens.rows.map(r => r.row)).toEqual([2, 5]);
    expect(lens.rows[1].filteredOut).toBe(true);
    expect(lens.skippedRows).toBe(2);

    const map = buildFindingRelationMap([
      { id: "A", metric: "sum", rows: [2, 3], columns: ["Tutar"], value: 100 },
      { id: "B", metric: "sum", rows: [3, 4], columns: ["Tutar"], value: 99 },
      { id: "C", metric: "avg", rows: [9], columns: ["Not"], value: 100 },
    ], "A", 2);
    expect(map.edges).toEqual([{ from: "A", to: "B", sharedRows: 1, kind: "shared-rows" }]);
  });

  it("241-270: enforces non-empty glossary, single footnote excerpts, and A4/Letter key-column chunking", () => {
    const g = createGlossaryStore();
    expect(g.upsert("w1", "GMV", "   ").ok).toBe(false);
    expect(g.upsert("w1", "GMV", "Brüt satış").ok).toBe(true);
    expect(g.listUnused("w1")).toHaveLength(1);

    const ex = buildPlainTextExcerpt([
      { title: "T1", body: "B1", sourceAlias: "S1", locator: "R2" },
      { title: "T2", body: "B2", sourceAlias: "S1", locator: "R2" },
    ]);
    expect(ex.autoSent).toBe(false);
    expect(ex.footnoteCount).toBe(1);

    const a4 = chunkColumnsForPrint(["ID", "A", "B", "C", "D", "E", "F"], "ID", "A4", false);
    expect(a4.overflow).toBe(true);
    expect(a4.groups.every(grp => grp[0] === "ID")).toBe(true);
  });

  it("271-300: isolates bookmarks/history per user, flags missing reject reasons, and clears on logout", () => {
    const bm = createBookmarkStore();
    bm.bindUser("u1");
    bm.add("r1", "sec-1", "Gelir");
    bm.bindUser("u2");
    expect(bm.search("r1", "Gelir")).toEqual([]);

    expect(summarizeDecisions([
      { findingId: "f1", contextKey: "c1", verdict: "reject", reason: "" },
      { findingId: "f2", contextKey: "c1", verdict: "approve", reason: "ok" },
      { findingId: "f2", contextKey: "c1", verdict: "reject", reason: "fark" },
    ])).toEqual({ missingRejectReason: ["f1"], pendingCount: 0, conflicts: ["f2::c1"] });

    const hist = createReadingHistoryStore();
    hist.bindUser("u1");
    hist.push("r1", "sec-2");
    hist.logout();
    expect(hist.list()).toEqual([]);
  });
});
