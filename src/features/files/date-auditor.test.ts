import { describe, expect, it } from "vitest";
import {
  classifyIsoVsRegionalDate,
  classifyTimestampTimezone,
  convertExcelSerialDate,
  detectAmbiguousDayMonth,
  findMinMaxDatedRows,
  isValidCalendarDate,
  listMissingCalendarDays,
  previewTimezoneDateShift,
} from "./date-auditor";

describe("date-auditor (TASK-0041/091-100)", () => {
  it("091-094: detects ambiguous day/month, classifies ISO vs regional, and validates leap years/month ends", () => {
    expect(detectAmbiguousDayMonth("03/04/2025")).toBe(true);
    expect(detectAmbiguousDayMonth("15/04/2025")).toBe(false);
    expect(detectAmbiguousDayMonth("04/04/2025")).toBe(false);

    expect(classifyIsoVsRegionalDate("2025-03-04")).toBe("iso");
    expect(classifyIsoVsRegionalDate("04.03.2025")).toBe("regional");
    expect(classifyIsoVsRegionalDate("not-a-date")).toBe("invalid");

    expect(isValidCalendarDate(2024, 2, 29)).toBe(true);
    expect(isValidCalendarDate(2025, 2, 29)).toBe(false);
    expect(isValidCalendarDate(2025, 4, 31)).toBe(false);
  });

  it("095-096: converts Excel 1900/1904 serials and flags phantom Lotus 1900 leap day", () => {
    expect(convertExcelSerialDate(60, "1900")).toEqual({
      valid: false,
      reason: "phantom-1900-leap-day",
      phantomLeapDay: true,
    });
    expect(convertExcelSerialDate(45658, "1900")).toMatchObject({ valid: true, isoDate: "2025-01-01" });
    expect(convertExcelSerialDate(0, "1904")).toMatchObject({ valid: true, isoDate: "1904-01-01" });
    expect(convertExcelSerialDate(1e12, "1900")).toEqual({ valid: false, reason: "invalid-serial", phantomLeapDay: false });
    expect(convertExcelSerialDate(-1, "1900")).toEqual({ valid: false, reason: "invalid-serial", phantomLeapDay: false });
  });

  it("097-100: labels naive timestamps local, previews UTC date shift, binds min/max rows, and lists missing calendar days", () => {
    expect(classifyTimestampTimezone("2025-01-01T23:30:00Z")).toBe("utc-or-offset");
    expect(classifyTimestampTimezone("2025-01-01 23:30")).toBe("local");
    expect(previewTimezoneDateShift("2025-01-01T23:30:00Z", 180)).toEqual({
      utcDate: "2025-01-01",
      shiftedDate: "2025-01-02",
      dateShifted: true,
    });

    expect(findMinMaxDatedRows([
      { physicalRow: 5, isoDate: "2025-03-10" },
      { physicalRow: 2, isoDate: "2025-01-02" },
      { physicalRow: 9, isoDate: "2025-06-30" },
    ])).toEqual({
      earliest: { physicalRow: 2, isoDate: "2025-01-02" },
      latest: { physicalRow: 9, isoDate: "2025-06-30" },
    });

    expect(listMissingCalendarDays(["2025-01-01", "2025-01-04"])).toEqual(["2025-01-02", "2025-01-03"]);
  });
});
