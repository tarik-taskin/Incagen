import { describe, expect, it } from "vitest";
import { getQuotaDay } from "../contracts";
import { geminiQuotaDay, legacyProviderQuotaDays, nextQuotaReset } from "./provider-calendar";

describe("provider-calendar & Istanbul/Pacific quota day boundaries", () => {
  it("resolves exact Istanbul and Pacific quota days across midnight boundaries", () => {
    // 2026-12-13 00:00:00+03:00 (Istanbul) === 2026-12-12 21:00:00Z === 2026-12-12 13:00:00 PST
    const istanbulMidnight = Date.parse("2026-12-12T21:00:00.000Z");
    expect(getQuotaDay(new Date(istanbulMidnight - 1))).toBe("2026-12-12");
    expect(getQuotaDay(new Date(istanbulMidnight))).toBe("2026-12-13");
    expect(geminiQuotaDay(istanbulMidnight)).toBe("2026-12-12");

    // 2026-12-13 00:00:00 PST (UTC-8) === 2026-12-13 08:00:00Z === 2026-12-13 11:00:00 TSİ
    const pacificMidnight = Date.parse("2026-12-13T08:00:00.000Z");
    expect(geminiQuotaDay(pacificMidnight - 1)).toBe("2026-12-12");
    expect(geminiQuotaDay(pacificMidnight)).toBe("2026-12-13");
  });

  it("handles Pacific spring-forward (23h) and fall-back (25h) DST transitions accurately", () => {
    // 2026-03-08 Pacific DST spring-forward: 00:00 PST = 08:00Z -> next midnight 00:00 PDT = 07:00Z (23 hours)
    const springStart = Date.parse("2026-03-08T08:00:00.000Z");
    const springReset = nextQuotaReset(springStart, geminiQuotaDay);
    expect(springReset - springStart).toBe(23 * 60 * 60_000);
    expect(geminiQuotaDay(springReset - 1)).toBe("2026-03-08");
    expect(geminiQuotaDay(springReset)).toBe("2026-03-09");

    // 2026-11-01 Pacific DST fall-back: 00:00 PDT = 07:00Z -> next midnight 00:00 PST = 08:00Z (25 hours)
    const fallStart = Date.parse("2026-11-01T07:00:00.000Z");
    const fallReset = nextQuotaReset(fallStart, geminiQuotaDay);
    expect(fallReset - fallStart).toBe(25 * 60 * 60_000);
    expect(geminiQuotaDay(fallReset - 1)).toBe("2026-11-01");
    expect(geminiQuotaDay(fallReset)).toBe("2026-11-02");
  });

  it("maps legacy provider quota days to the two overlapping UTC/Istanbul calendar dates without duplicates", () => {
    expect(legacyProviderQuotaDays("2026-12-12")).toEqual(["2026-12-12", "2026-12-13"]);
    expect(legacyProviderQuotaDays("2026-12-31")).toEqual(["2026-12-31", "2027-01-01"]);
  });
});
