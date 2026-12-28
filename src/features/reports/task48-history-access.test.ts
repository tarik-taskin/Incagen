import { describe, expect, it } from "vitest";
import {
  buildReopenSearchQuery,
  evaluateRetentionCountdown,
  scopeRecordsToOwner,
  summarizeHistoryQuickFilters,
} from "./task48-history-access";

describe("task48-history-access (0048/201-300)", () => {
  const items = [
    { id: "1", ownerUid: "u1", title: "Satış", status: "completed" as const, createdAt: 100 },
    { id: "2", ownerUid: "u1", title: "Stok", status: "failed" as const, createdAt: 200 },
    { id: "3", ownerUid: "u2", title: "Gizli", status: "completed" as const, createdAt: 300 },
  ];

  it("isolates records strictly by active owner uid", () => {
    expect(scopeRecordsToOwner(items, "u1").map(i => i.id)).toEqual(["1", "2"]);
    expect(scopeRecordsToOwner(items, null)).toEqual([]);
  });

  it("counts active filters and quick-filter chip totals accurately", () => {
    const owned = scopeRecordsToOwner(items, "u1");
    const summary = summarizeHistoryQuickFilters(owned, { query: "sat", status: "completed", period: "7d", sort: "newest" });
    expect(summary.activeFilterCount).toBe(3);
    expect(summary.counts).toEqual({ all: 2, completed: 1, active: 0, failed: 1 });
  });

  it("preserves non-default filter state for reopen links and computes 7-day retention warning", () => {
    expect(buildReopenSearchQuery({ status: "all", sort: "newest" })).toBe("");
    expect(buildReopenSearchQuery({ query: "satış", status: "completed", period: "30d" })).toBe("?q=sat%C4%B1%C5%9F&status=completed&period=30d");

    const now = 1_000_000;
    expect(evaluateRetentionCountdown(now + 5 * 86_400_000, now)).toEqual({ tracked: true, daysLeft: 5, expiringSoon: true, expired: false });
    expect(evaluateRetentionCountdown(now + 20 * 86_400_000, now)).toEqual({ tracked: true, daysLeft: 20, expiringSoon: false, expired: false });
    expect(evaluateRetentionCountdown(now - 1000, now)).toEqual({ tracked: true, daysLeft: 0, expiringSoon: true, expired: true });
    expect(evaluateRetentionCountdown(null, now)).toEqual({ tracked: false, daysLeft: null, expiringSoon: false, expired: false });
  });
});
