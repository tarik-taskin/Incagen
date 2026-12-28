import { describe, expect, it } from "vitest";
import {
  classifyResilienceAction,
  evaluateStartupBundleBudget,
  pickFocusReturnTarget,
  resolveLocaleDirection,
} from "./task48-ux-resilience";

describe("task48-ux-resilience (0048/301-400)", () => {
  it("resolves RTL strictly for Arabic locales and LTR for others", () => {
    expect(resolveLocaleDirection("ar")).toBe("rtl");
    expect(resolveLocaleDirection("ar-SA")).toBe("rtl");
    expect(resolveLocaleDirection("tr")).toBe("ltr");
    expect(resolveLocaleDirection("en")).toBe("ltr");
  });

  it("classifies offline, transient 5xx/429, auth, and terminal failures while preserving local draft", () => {
    expect(classifyResilienceAction({ online: false, hasLocalDraft: true })).toEqual({
      retryable: true,
      preserveDraft: true,
      mode: "offline-hold",
    });
    expect(classifyResilienceAction({ online: true, statusCode: 503, hasLocalDraft: true }).mode).toBe("transient-backoff");
    expect(classifyResilienceAction({ online: true, statusCode: 403, hasLocalDraft: true })).toEqual({
      retryable: false,
      preserveDraft: true,
      mode: "reauth-required",
    });
  });

  it("checks startup JS gzip budget and picks safe focus return targets", () => {
    const budget = evaluateStartupBundleBudget(361_161);
    expect(budget.withinLimit).toBe(true);
    expect(budget.withinTarget).toBe(true);
    expect(budget.remainingBytes).toBe(48_439);

    const alive = { isConnected: true, disabled: false };
    const dead = { isConnected: false, disabled: false };
    expect(pickFocusReturnTarget(dead, alive)).toBe(alive);
    expect(pickFocusReturnTarget(alive, dead)).toBe(alive);
    expect(pickFocusReturnTarget(dead, dead)).toBeNull();
  });
});
