import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getIstanbulQuotaDay, useDailyQuota } from "./use-daily-quota";

const mocks = vi.hoisted(() => ({
  user: null as { uid: string } | null,
  db: {} as Record<string, unknown> | null,
  onSnapshot: vi.fn(),
  doc: vi.fn((...parts: unknown[]) => ({ path: parts.slice(1).join("/") })),
}));

vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: mocks.user, loading: false, error: "" }),
}));
vi.mock("../lib/firebase", () => ({
  getServices: () => ({ db: mocks.db }),
}));
vi.mock("../lib/deployment-mode", () => ({ authOnlyPreview: false }));
vi.mock("firebase/firestore", () => ({
  doc: mocks.doc,
  onSnapshot: mocks.onSnapshot,
}));

describe("useDailyQuota", () => {
  beforeEach(() => {
    mocks.user = null;
    mocks.db = {};
    mocks.doc.mockClear();
    mocks.onSnapshot.mockReset();
  });

  it("Europe/Istanbul takvim gününü YYYY-MM-DD biçiminde üretir", () => {
    // 2026-12-02 22:30 UTC -> İstanbul (+03:00) 2026-12-03 01:30
    expect(getIstanbulQuotaDay(new Date("2026-12-02T22:30:00Z"))).toBe("2026-12-03");
  });

  it("oturum veya db yoksa dinleyici açmaz ve ready=false döner", () => {
    const { result } = renderHook(() => useDailyQuota());
    expect(result.current.ready).toBe(false);
    expect(result.current.limit).toBe(2);
    expect(mocks.onSnapshot).not.toHaveBeenCalled();
  });

  it("kullanıcı kotasını canlı okur, üst sınıra kırpar ve hata durumunda ready=false döner", () => {
    mocks.user = { uid: "u-1" };
    let onNext: ((snap: { exists: () => boolean; data: () => { used?: number } }) => void) | null = null;
    let onError: (() => void) | null = null;
    const unsubscribe = vi.fn();
    mocks.onSnapshot.mockImplementation((_ref, next, err) => {
      onNext = next;
      onError = err;
      return unsubscribe;
    });

    const { result, unmount } = renderHook(() => useDailyQuota());
    expect(mocks.doc).toHaveBeenCalledWith(mocks.db, "users", "u-1", "quotas", getIstanbulQuotaDay());

    act(() => {
      onNext?.({ exists: () => true, data: () => ({ used: 1 }) });
    });
    expect(result.current).toMatchObject({ ready: true, used: 1, limit: 2, remaining: 1 });

    act(() => {
      onNext?.({ exists: () => true, data: () => ({ used: 99 }) });
    });
    expect(result.current).toMatchObject({ ready: true, used: 2, limit: 2, remaining: 0 });

    act(() => {
      onError?.();
    });
    expect(result.current.ready).toBe(false);

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
