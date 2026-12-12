import { describe, expect, it, vi } from "vitest";
import {
  betaAnalysisExpiry,
  deleteExpiredBetaAnalyses,
  retentionFailureCode,
} from "./analysis-deletion";

function fakeDoc(uid: string, id: string) {
  return {
    id,
    ref: {
      parent: {
        parent: {
          id: uid,
          parent: { path: "users" },
        },
      },
    },
  };
}

describe("analysis-deletion retention pagination and PII-free diagnostics", () => {
  it("computes exact 30-day server-side expiry timestamp", () => {
    const start = Date.UTC(2026, 11, 13, 0, 0, 0);
    const expiry = betaAnalysisExpiry(start);
    expect(expiry.toMillis() - start).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("advances past active-lease or skipped records so records beyond the first 25 are not starved", async () => {
    const page1 = Array.from({ length: 25 }, (_, i) => fakeDoc("user-locked", `locked-${i}`));
    const page2 = [fakeDoc("user-ready", "ready-26"), fakeDoc("user-ready", "ready-27")];
    const pages = [page1, page2];
    const cursors: unknown[] = [];

    const deletedIds: string[] = [];
    const result = await deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 25,
      maxPages: 4,
      fetchPage: async (_deadline, _limit, cursor) => {
        cursors.push(cursor);
        const next = pages.shift() ?? [];
        return { docs: next };
      },
      deleteOne: async (_uid, id) => {
        if (id.startsWith("locked-")) return false;
        deletedIds.push(id);
        return true;
      },
    });

    expect(cursors).toEqual([null, page1[24]]);
    expect(deletedIds).toEqual(["ready-26", "ready-27"]);
    expect(result).toEqual({ expired: 27, deleted: 2 });
  });

  it("bounds total pages and logs PII-free failure codes without leaking user ids or storage paths", async () => {
    const logs: Array<{ event: string; payload: Record<string, unknown> }> = [];
    const page1 = [fakeDoc("secret-uid-123", "analysis-secret-999"), fakeDoc("user-ok", "ok-2")];
    const deleteOne = vi.fn(async (uid: string, id: string) => {
      if (uid === "secret-uid-123") {
        throw Object.assign(new Error("storage failure for users/secret-uid-123/analyses/analysis-secret-999"), { code: "storage/unknown" });
      }
      return id === "ok-2";
    });

    await expect(deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 2,
      maxPages: 1,
      fetchPage: async () => ({ docs: page1 }),
      deleteOne,
      logWarn: (event, payload) => logs.push({ event, payload }),
    })).rejects.toThrow("Beta cleanup needs a retry for 1 analyses.");

    expect(logs).toEqual([{ event: "beta-retention-cleanup-failed", payload: { reason: "storage-error" } }]);
    expect(JSON.stringify(logs)).not.toContain("secret-uid-123");
    expect(JSON.stringify(logs)).not.toContain("analysis-secret-999");
    expect(retentionFailureCode({ code: "firestore/unavailable" })).toBe("firestore-error");
    expect(retentionFailureCode(new Error("unexpected"))).toBe("unknown-error");
  });
});
