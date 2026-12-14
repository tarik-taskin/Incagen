import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAnalyses, useAnalysis } from "./use-analyses";

const mocks = vi.hoisted(() => ({
  user: { uid: "user-a" } as { uid: string } | null,
  onDocSnap: null as null | ((snap: { exists: () => boolean; id: string; data: () => Record<string, unknown> }) => void),
  onListSnap: null as null | ((snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void),
}));

vi.mock("../lib/auth-context", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("../lib/firebase", () => ({ getServices: () => ({ db: {} }) }));
vi.mock("../lib/deployment-mode", () => ({ authOnlyPreview: false }));
vi.mock("firebase/firestore", () => ({
  collection: () => ({ kind: "collection" }),
  doc: (_db: unknown, _u: string, uid: string, _a: string, id: string) => ({ kind: "doc", uid, id }),
  orderBy: () => ({}),
  query: () => ({ kind: "query" }),
  onSnapshot: (target: { kind?: string }, onNext: (snap: unknown) => void) => {
    if (target.kind === "doc") mocks.onDocSnap = onNext as typeof mocks.onDocSnap;
    else mocks.onListSnap = onNext as typeof mocks.onListSnap;
    return () => {};
  },
}));

afterEach(() => {
  mocks.user = { uid: "user-a" };
  mocks.onDocSnap = null;
  mocks.onListSnap = null;
});

describe("useAnalysis & useAnalyses isolation", () => {
  it("clears previous report immediately on record switch or account switch", () => {
    const idA = "11111111-1111-4111-8111-111111111111";
    const idB = "22222222-2222-4222-8222-222222222222";
    const { result, rerender } = renderHook(({ id }) => useAnalysis(id), { initialProps: { id: idA } });

    expect(result.current.loading).toBe(true);
    expect(result.current.analysis).toBeNull();

    act(() => {
      mocks.onDocSnap?.({
        exists: () => true,
        id: idA,
        data: () => ({ title: "Private Report A", status: "completed" }),
      });
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.analysis?.title).toBe("Private Report A");

    // Rapor A'dan B'ye geçişte B'nin snapshot'ı gelmeden A'nın verisi görünmemeli.
    rerender({ id: idB });
    expect(result.current.loading).toBe(true);
    expect(result.current.analysis).toBeNull();

    act(() => {
      mocks.onDocSnap?.({
        exists: () => true,
        id: idB,
        data: () => ({ title: "Report B", status: "completed" }),
      });
    });
    expect(result.current.analysis?.title).toBe("Report B");

    // Çıkış ve başka hesapta önceki kullanıcının verisi kısa süreli dahi görünmemeli.
    mocks.user = null;
    rerender({ id: idB });
    expect(result.current.analysis).toBeNull();
    expect(result.current.loading).toBe(true);

    mocks.user = { uid: "user-b" };
    rerender({ id: idB });
    expect(result.current.analysis).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it("clears previous user history rows immediately on account switch", () => {
    const { result, rerender } = renderHook(() => useAnalyses());
    act(() => {
      mocks.onListSnap?.({ docs: [{ id: "1", data: () => ({ title: "User A Row" }) }] });
    });
    expect(result.current.rows).toHaveLength(1);

    mocks.user = { uid: "user-b" };
    rerender();
    expect(result.current.loading).toBe(true);
    expect(result.current.rows).toEqual([]);
  });

  it("ignores late snapshot callbacks fired after subscription cleanup", () => {
    const idA = "11111111-1111-4111-8111-111111111111";
    const idB = "22222222-2222-4222-8222-222222222222";
    const { result, rerender } = renderHook(({ id }) => useAnalysis(id), { initialProps: { id: idA } });
    const closedDocCallback = mocks.onDocSnap;

    rerender({ id: idB });
    act(() => {
      closedDocCallback?.({
        exists: () => true,
        id: idA,
        data: () => ({ title: "Stale Closed Callback", status: "completed" }),
      });
    });
    expect(result.current.analysis).toBeNull();
    expect(result.current.loading).toBe(true);

    const listHook = renderHook(() => useAnalyses());
    const closedListCallback = mocks.onListSnap;
    listHook.unmount();
    act(() => {
      closedListCallback?.({ docs: [{ id: "late", data: () => ({ title: "Late Row" }) }] });
    });
    expect(listHook.result.current.rows).toEqual([]);
  });
});
