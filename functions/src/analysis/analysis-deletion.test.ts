import { Timestamp } from "firebase-admin/firestore";
import { describe, expect, it, vi } from "vitest";
import {
  betaAnalysisExpiry,
  compareRetentionCursor,
  deleteExpiredBetaAnalyses,
  parseRetentionCursor,
  retentionFailureCode,
  type RetentionCursor,
} from "./analysis-deletion";

function fakeDoc(uid: string, id: string, expiresAtMs = Date.UTC(2026, 11, 1)) {
  const path = `users/${uid}/analyses/${id}`;
  return {
    id,
    data: () => ({ betaExpiresAt: Timestamp.fromMillis(expiresAtMs) }),
    ref: {
      path,
      parent: {
        parent: {
          id: uid,
          parent: { path: "users" },
        },
      },
    },
  };
}

describe("analysis-deletion retention cursor pagination and PII-free diagnostics", () => {
  it("computes exact 30-day server-side expiry timestamp", () => {
    const start = Date.UTC(2026, 11, 13, 0, 0, 0);
    const expiry = betaAnalysisExpiry(start);
    expect(expiry.toMillis() - start).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("persists cursor across 100 blocked/leased docs so doc 101 deletes on the next run and then wraps cleanly", async () => {
    const allDocs = [
      ...Array.from({ length: 100 }, (_, i) => fakeDoc("user-locked", `locked-${String(i).padStart(3, "0")}`, Date.UTC(2026, 11, 1) + i)),
      fakeDoc("user-ready", "ready-101", Date.UTC(2026, 11, 1) + 100),
    ];

    let storedCursor: RetentionCursor | null = null;
    const cursorStore = {
      read: async () => storedCursor,
      write: async (next: RetentionCursor | null) => { storedCursor = next; },
    };

    const deletedIds: string[] = [];
    const fetchPage = async (_deadline: Timestamp, limit: number, afterDoc: unknown, minExpiresAt?: Timestamp) => {
      let filtered = allDocs;
      if (minExpiresAt) {
        filtered = filtered.filter(d => d.data().betaExpiresAt.toMillis() >= minExpiresAt.toMillis());
      }
      if (afterDoc) {
        const afterPath = (afterDoc as { ref: { path: string } }).ref.path;
        const idx = filtered.findIndex(d => d.ref.path === afterPath);
        filtered = idx >= 0 ? filtered.slice(idx + 1) : filtered;
      }
      return { docs: filtered.slice(0, limit) };
    };

    const deleteOne = async (_uid: string, id: string) => {
      if (id.startsWith("locked-")) return false;
      deletedIds.push(id);
      return true;
    };

    // 1. Koşu: maxPages=4 x pageSize=25 -> ilk 100 kilitli kaydı tarar, bütçe dolunca imleci kaydeder.
    const infos: Array<{ event: string; payload: Record<string, unknown> }> = [];
    const run1 = await deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 25,
      maxPages: 4,
      cursorStore,
      fetchPage,
      deleteOne,
      logInfo: (event, payload) => infos.push({ event, payload }),
    });
    expect(run1).toEqual({ expired: 100, deleted: 0 });
    expect(storedCursor).not.toBeNull();
    expect(storedCursor?.lastDocPath).toBe("users/user-locked/analyses/locked-099");
    expect(infos[0].payload).toMatchObject({ scanned: 100, deleted: 0, skippedLease: 100, budgetExhausted: true, wrapped: false });

    // 2. Koşu: Kaldığı yerden devam edip 101. kaydı siler, sona ulaşınca imleci sıfırlar (wrap).
    const run2 = await deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 25,
      maxPages: 4,
      cursorStore,
      fetchPage,
      deleteOne,
      logInfo: (event, payload) => infos.push({ event, payload }),
    });
    expect(deletedIds).toEqual(["ready-101"]);
    expect(run2).toEqual({ expired: 1, deleted: 1 });
    expect(storedCursor).toBeNull();
    expect(infos[1].payload).toMatchObject({ deleted: 1, wrapped: true, budgetExhausted: false });
  });

  it("handles equal betaExpiresAt boundaries safely across runs without infinite loop or missing records", async () => {
    const sameExpiry = Date.UTC(2026, 11, 1);
    const docs = [
      fakeDoc("u-a", "a-doc", sameExpiry),
      fakeDoc("u-b", "b-doc", sameExpiry),
      fakeDoc("u-c", "c-doc", sameExpiry),
    ];
    let storedCursor: RetentionCursor | null = null;
    const deleted: string[] = [];

    const run = (maxPages: number) => deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 1,
      maxPages,
      cursorStore: { read: async () => storedCursor, write: async c => { storedCursor = c; } },
      fetchPage: async (_d, limit, afterDoc, minExp, startAfterCursor) => {
        let slice = docs.filter(d => !minExp || d.data().betaExpiresAt.toMillis() >= minExp.toMillis());
        if (startAfterCursor) {
          slice = slice.filter(d => compareRetentionCursor(
            { lastExpiresAtMs: d.data().betaExpiresAt.toMillis(), lastExpiresAtNanos: d.data().betaExpiresAt.nanoseconds, lastDocPath: d.ref.path, updatedAt: 0 },
            startAfterCursor,
          ) > 0);
        }
        if (afterDoc) {
          const path = (afterDoc as { ref: { path: string } }).ref.path;
          const idx = slice.findIndex(d => d.ref.path === path);
          slice = idx >= 0 ? slice.slice(idx + 1) : slice;
        }
        return { docs: slice.slice(0, limit) };
      },
      deleteOne: async (_uid, id) => {
        if (id === "a-doc") return false;
        deleted.push(id);
        return true;
      },
    });

    await run(1); // a-doc (skipped) -> cursor = a-doc
    expect(storedCursor?.lastDocPath).toBe("users/u-a/analyses/a-doc");
    await run(1); // skips a-doc at equal timestamp, deletes b-doc!
    await run(1); // deletes c-doc!
    await run(1); // wraps cleanly
    expect(deleted).toEqual(["b-doc", "c-doc"]);
    expect(storedCursor).toBeNull();
  });

  it("bounds pages and logs PII-free storage/firestore failure counts without leaking user ids or paths", async () => {
    const warns: Array<{ event: string; payload: Record<string, unknown> }> = [];
    const infos: Array<{ event: string; payload: Record<string, unknown> }> = [];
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
      cursorStore: { read: async () => null, write: async () => {} },
      fetchPage: async () => ({ docs: page1 }),
      deleteOne,
      logWarn: (event, payload) => warns.push({ event, payload }),
      logInfo: (event, payload) => infos.push({ event, payload }),
    })).rejects.toThrow("Beta cleanup needs a retry for 1 analyses.");

    expect(warns).toEqual([{ event: "beta-retention-cleanup-failed", payload: { reason: "storage-error" } }]);
    expect(infos[0].payload).toMatchObject({ scanned: 2, deleted: 1, skippedLease: 0, storageFailures: 1, firestoreFailures: 0 });
    expect(JSON.stringify(warns) + JSON.stringify(infos)).not.toContain("secret-uid-123");
    expect(JSON.stringify(warns) + JSON.stringify(infos)).not.toContain("analysis-secret-999");
    expect(retentionFailureCode({ code: "firestore/unavailable" })).toBe("firestore-error");
    expect(retentionFailureCode(new Error("unexpected"))).toBe("unknown-error");
  });

  it("never skips the first unprocessed doc when deletion budget exhausts (r1,r2 then r3,r4) and resumes past deleted cursor docs", async () => {
    const baseExpiry = Date.UTC(2026, 11, 1);
    let docs = [1, 2, 3, 4].map(n => fakeDoc("u1", `r${n}`, baseExpiry + n));
    let storedCursor: RetentionCursor | null = null;
    const deleted: string[] = [];

    const fetchPage = async (_d: Timestamp, limit: number, afterDoc: unknown, minExp?: Timestamp) => {
      let slice = docs.filter(d => !minExp || d.data().betaExpiresAt.toMillis() >= minExp.toMillis());
      if (afterDoc) {
        const afterPath = (afterDoc as { ref: { path: string } }).ref.path;
        const idx = slice.findIndex(d => d.ref.path === afterPath);
        slice = idx >= 0 ? slice.slice(idx + 1) : slice;
      }
      return { docs: slice.slice(0, limit) };
    };

    const runOnce = () => deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 2,
      maxPages: 4,
      cursorStore: { read: async () => storedCursor, write: async c => { storedCursor = c; } },
      fetchPage,
      deleteOne: async (_uid, id) => {
        deleted.push(id);
        docs = docs.filter(d => d.id !== id);
        return true;
      },
    });

    const pass1 = await runOnce();
    expect(pass1).toEqual({ expired: 2, deleted: 2 });
    expect(deleted).toEqual(["r1", "r2"]);
    expect(storedCursor?.lastDocPath).toBe("users/u1/analyses/r2");

    // Eski imleç belgesi r2 silinmiş olsa bile r3 kaldığı yerden açılır ve atlanmaz.
    const pass2 = await runOnce();
    expect(pass2).toEqual({ expired: 2, deleted: 2 });
    expect(deleted).toEqual(["r1", "r2", "r3", "r4"]);
    expect(storedCursor?.lastDocPath).toBe("users/u1/analyses/r4");

    const pass3 = await runOnce();
    expect(pass3).toEqual({ expired: 0, deleted: 0 });
    expect(storedCursor).toBeNull();
  });

  it("handles corrupt/legacy cursor fallback, cursor write failures, large equal-expiry batches, concurrent leases, and mixed records", async () => {
    const now = Date.UTC(2026, 11, 13);
    const sameExpiry = Date.UTC(2026, 11, 1);

    // 1. Bozuk imleç -> fallback: true, baştan tarar ve imleç yazma hatasını PII-siz raporlar.
    const warns: Array<{ event: string; payload: Record<string, unknown> }> = [];
    const infos: Array<{ event: string; payload: Record<string, unknown> }> = [];
    await deleteExpiredBetaAnalyses(now, {
      pageSize: 1,
      maxPages: 1,
      cursorStore: {
        read: async () => ({ lastExpiresAtMs: Number.NaN, lastDocPath: "invalid/path", updatedAt: 0 }),
        write: async () => { throw Object.assign(new Error("firestore unavailable"), { code: "firestore/unavailable" }); },
      },
      fetchPage: async () => ({ docs: [fakeDoc("u1", "a1", sameExpiry), fakeDoc("u1", "a2", sameExpiry)] }),
      deleteOne: async () => true,
      logWarn: (event, payload) => warns.push({ event, payload }),
      logInfo: (event, payload) => infos.push({ event, payload }),
    });
    expect(warns).toEqual([{ event: "beta-retention-cursor-write-failed", payload: { reason: "firestore-error" } }]);
    expect(infos[0].payload).toMatchObject({ cursorFallback: true, cursorWriteFailed: true, deleted: 1 });

    // 2. Eşit vadeli büyük küme + aktif/süresi dolmuş/işaretsiz karışık kayıtlar + eşzamanlı lease koruması.
    const expiredDocs = Array.from({ length: 7 }, (_, i) => fakeDoc(`u-${i}`, `exp-${i}`, sameExpiry));
    const leased = new Set<string>();
    const activeDeleted: string[] = [];
    let cursor: RetentionCursor | null = null;
    const fetchExpired = async (_d: Timestamp, limit: number, afterDoc: unknown, minExp?: Timestamp) => {
      let slice = expiredDocs.filter(d => !activeDeleted.includes(d.id) && (!minExp || d.data().betaExpiresAt.toMillis() >= minExp.toMillis()));
      if (afterDoc) {
        const afterPath = (afterDoc as { ref: { path: string } }).ref.path;
        const idx = slice.findIndex(d => d.ref.path === afterPath);
        slice = idx >= 0 ? slice.slice(idx + 1) : slice;
      }
      return { docs: slice.slice(0, limit) };
    };
    const deleteWithLease = async (_uid: string, id: string) => {
      if (leased.has(id)) return false;
      leased.add(id);
      activeDeleted.push(id);
      return true;
    };

    // İki eşzamanlı çalışma aynı belgeyi çift silmez.
    const [r1, r2] = await Promise.all([
      deleteExpiredBetaAnalyses(now, { pageSize: 3, maxPages: 2, cursorStore: { read: async () => cursor, write: async c => { cursor = c; } }, fetchPage: fetchExpired, deleteOne: deleteWithLease }),
      deleteExpiredBetaAnalyses(now, { pageSize: 3, maxPages: 2, cursorStore: { read: async () => cursor, write: async c => { cursor = c; } }, fetchPage: fetchExpired, deleteOne: deleteWithLease }),
    ]);
    expect(r1.deleted + r2.deleted).toBeLessThanOrEqual(7);
    while (cursor !== null) {
      await deleteExpiredBetaAnalyses(now, { pageSize: 3, maxPages: 2, cursorStore: { read: async () => cursor, write: async c => { cursor = c; } }, fetchPage: fetchExpired, deleteOne: deleteWithLease });
    }
    expect(new Set(activeDeleted).size).toBe(7);
    expect(activeDeleted).toHaveLength(7);
  });

  it("reaches doc 0351 when 350 earlier equal-expiry docs are locked (no starvation under 25x4 budget)", async () => {
    const sameExpiry = Date.UTC(2026, 11, 1);
    const docs = Array.from({ length: 351 }, (_, i) =>
      fakeDoc("u-starve", `doc-${String(i + 1).padStart(4, "0")}`, sameExpiry),
    );
    let storedCursor: RetentionCursor | null = null;
    const cursorPaths: Array<string | null> = [];
    const deleted: string[] = [];

    const fetchPage = async (_d: Timestamp, limit: number, afterDoc: unknown, minExp?: Timestamp, startAfterCursor?: RetentionCursor | null) => {
      let slice = docs.filter(d => !minExp || d.data().betaExpiresAt.toMillis() >= minExp.toMillis());
      if (startAfterCursor) {
        slice = slice.filter(d => {
          const ms = d.data().betaExpiresAt.toMillis();
          return ms > startAfterCursor.lastExpiresAtMs || (ms === startAfterCursor.lastExpiresAtMs && d.ref.path > startAfterCursor.lastDocPath);
        });
      }
      if (afterDoc) {
        const afterPath = (afterDoc as { ref: { path: string } }).ref.path;
        const idx = slice.findIndex(d => d.ref.path === afterPath);
        slice = idx >= 0 ? slice.slice(idx + 1) : slice;
      }
      return { docs: slice.slice(0, limit) };
    };

    for (let turn = 0; turn < 4; turn++) {
      await deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
        pageSize: 25,
        maxPages: 4,
        cursorStore: {
          read: async () => storedCursor,
          write: async c => {
            storedCursor = c;
            cursorPaths.push(c?.lastDocPath ?? null);
          },
        },
        fetchPage,
        deleteOne: async (_uid, id) => {
          if (id !== "doc-0351") return false;
          deleted.push(id);
          return true;
        },
      });
    }

    expect(deleted).toEqual(["doc-0351"]);
    expect(storedCursor).toBeNull();
    expect(cursorPaths.slice(0, 3)).toEqual([
      "users/u-starve/analyses/doc-0100",
      "users/u-starve/analyses/doc-0200",
      "users/u-starve/analyses/doc-0300",
    ]);
  });

  it("handles same analysis ID across two users, legacy ms-only cursor sub-ms precision, wrap cleanup of unlocked docs, and monotonic cursor comparison", async () => {
    const baseMs = Date.UTC(2026, 11, 1);
    const sameIdA = fakeDoc("user-a", "shared-id", baseMs);
    const sameIdB = fakeDoc("user-b", "shared-id", baseMs);
    const deletedPaths: string[] = [];
    let locked = new Set(["users/user-a/analyses/shared-id"]);
    let cursor: RetentionCursor | null = null;

    const fetchPage = async (_d: Timestamp, limit: number, afterDoc: unknown, _minExp?: Timestamp, startAfterCursor?: RetentionCursor | null, isLegacy?: boolean) => {
      let slice = [sameIdA, sameIdB].filter(d => !deletedPaths.includes(d.ref.path));
      if (startAfterCursor) {
        slice = slice.filter(d => {
          const ts = d.data().betaExpiresAt;
          if (isLegacy) return ts.toMillis() >= startAfterCursor.lastExpiresAtMs;
          return compareRetentionCursor(
            { lastExpiresAtMs: ts.toMillis(), lastExpiresAtNanos: ts.nanoseconds, lastDocPath: d.ref.path, updatedAt: 0 },
            startAfterCursor,
          ) > 0;
        });
      }
      if (afterDoc) {
        const afterPath = (afterDoc as { ref: { path: string } }).ref.path;
        const idx = slice.findIndex(d => d.ref.path === afterPath);
        slice = idx >= 0 ? slice.slice(idx + 1) : slice;
      }
      return { docs: slice.slice(0, limit) };
    };

    const deleteOne = async (uid: string, id: string) => {
      const path = `users/${uid}/analyses/${id}`;
      if (locked.has(path)) return false;
      deletedPaths.push(path);
      return true;
    };

    // 003: Aynı analiz ID farklı kullanıcılarda ayrı işlenir; user-a kilitliyken user-b silinir.
    await deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 1, maxPages: 1, cursorStore: { read: async () => cursor, write: async c => { cursor = c; } }, fetchPage, deleteOne,
    });
    expect(cursor?.lastDocPath).toBe("users/user-a/analyses/shared-id");
    await deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 1, maxPages: 1, cursorStore: { read: async () => cursor, write: async c => { cursor = c; } }, fetchPage, deleteOne,
    });
    expect(deletedPaths).toEqual(["users/user-b/analyses/shared-id"]);

    // 007: Kilit kalkıp başa dönüldüğünde (wrap) ertelenen user-a kaydı temizlenir.
    locked = new Set();
    cursor = null;
    await deleteExpiredBetaAnalyses(Date.UTC(2026, 11, 13), {
      pageSize: 2, maxPages: 1, cursorStore: { read: async () => cursor, write: async c => { cursor = c; } }, fetchPage, deleteOne,
    });
    expect(deletedPaths).toEqual(["users/user-b/analyses/shared-id", "users/user-a/analyses/shared-id"]);

    // 005: Nanosaniyesiz eski ms imleci legacy=true olarak tanınır ve alt-ms komşusunu atlamaz.
    const legacyParsed = parseRetentionCursor({ lastExpiresAtMs: baseMs, lastDocPath: "users/user-a/analyses/doc-1", updatedAt: baseMs }, Date.UTC(2026, 11, 13));
    expect(legacyParsed.legacy).toBe(true);
    expect(legacyParsed.fallback).toBe(false);
    const subMsNext = { lastExpiresAtMs: baseMs, lastExpiresAtNanos: 500_000, lastDocPath: "users/user-a/analyses/doc-0", updatedAt: baseMs };
    expect(compareRetentionCursor(subMsNext, legacyParsed.cursor!)).toBeGreaterThan(0);

    // 005: Float ms (1234.567) ve tam nanosaniye (234567000) kayıpsız korunur.
    const floatParsed = parseRetentionCursor({ lastExpiresAtMs: 1234.567, lastDocPath: "users/user-a/analyses/doc-f", updatedAt: 1234 }, Date.UTC(2026, 11, 13));
    expect(floatParsed.fallback).toBe(false);
    expect(floatParsed.cursor?.lastExpiresAtSeconds).toBe(1);
    expect(floatParsed.cursor?.lastExpiresAtNanos).toBe(234_567_000);

    // 008: Daha ileri imleç, eski bir çalışmanın konumuyla geriye alınmaz.
    const newer: RetentionCursor = { lastExpiresAtMs: baseMs, lastExpiresAtNanos: 0, lastDocPath: "users/u/analyses/doc-0300", version: 2, updatedAt: 2 };
    const older: RetentionCursor = { lastExpiresAtMs: baseMs, lastExpiresAtNanos: 0, lastDocPath: "users/u/analyses/doc-0100", version: 2, updatedAt: 1 };
    expect(compareRetentionCursor(older, newer)).toBeLessThan(0);
  });
});
