import { describe, expect, it } from "vitest";
import {
  assembleCalendarField,
  buildPreparationSummary,
  classifyReportRows,
  compareTableFingerprints,
  createHeaderDictionary,
  createWorkspaceSessionStore,
  evaluateReplacementCandidate,
  parseRegionalNumber,
  previewColumnTypeConversion,
  scanSourceBasket,
} from "./task47-prep";

describe("TASK-0047/001-100 intake and preparation engines", () => {
  it("001-030: isolates accounts, filters temp files across duplicate folder names, and guards replacement by headers", () => {
    const store = createWorkspaceSessionStore("u1");
    store.addUnstartedDraft("draft-0", "single");
    store.discardUnstarted();
    expect(store.listForAccount()).toEqual([]);
    store.start("ws-1", "bundle", ["orders"], true);
    expect(store.getLastMode()).toBe("bundle");
    store.switchAccount("u2");
    expect(store.listForAccount()).toEqual([]);

    const basket = scanSourceBasket([
      { relativePath: "a/report.csv", sizeBytes: 100 },
      { relativePath: "b/report.csv", sizeBytes: 200 },
      { relativePath: "a/~$temp.xlsx", sizeBytes: 50 },
    ], { supportsFolderPicker: false });
    expect(basket.tempSkipped).toBe(1);
    expect(basket.fallbackMultiSelect).toBe(true);
    expect(basket.items.map(i => i.label)).toEqual(["report.csv (#1)", "report.csv (#2)"]);
    expect(basket.totalSelectedBytes).toBe(300);

    const repl = evaluateReplacementCandidate({
      expectedHeaders: ["Tarih", "Tutar"],
      candidateHeaders: ["Kod", "Adet"],
      prevRowCount: 10,
      nextRowCount: 12,
      oldAlias: "Kaynak 1",
      newName: "same-name.csv",
      firstDependentStep: "match",
    });
    expect(repl.autoBoundByNameOnly).toBe(false);
    expect(repl.targetKeptOpen).toBe(true);
  });

  it("031-060: separates qty/amount headers, detects 1 missing row, and keeps 0008 distinct as code vs number", () => {
    const dict = createHeaderDictionary();
    dict.registerAlias("amount", "Tutar");
    dict.registerAlias("qty", "Adet");
    expect(dict.suggest("Adet").map(s => s.role)).toEqual(["qty"]);
    dict.rejectSuggestion("qty", "Adet");
    expect(dict.suggest("Adet")).toEqual([]);

    const fp = compareTableFingerprints(
      { name: "a.csv", headers: ["X"], rows: [["1"], ["2"]] },
      { name: "a.csv", headers: ["X"], rows: [["1"]] },
    );
    expect(fp.contentEqual).toBe(false);
    expect(fp.storedOnDisk).toBe(false);

    expect(previewColumnTypeConversion(["0008", "bad"], "number").lossCount).toBe(1);
    expect(previewColumnTypeConversion(["0008"], "code").preview[0].formatted).toBe("0008");
  });

  it("061-100: reads 4 regional formats, ISO week 53, prevents subtotal double-count, and reports zero-network prep", () => {
    expect(parseRegionalNumber("1.234,56", { locale: "tr" }).value).toBe(1234.56);
    expect(parseRegionalNumber("1,234.56", { locale: "en" }).value).toBe(1234.56);
    expect(parseRegionalNumber("1'234.56", { locale: "ch" }).value).toBe(1234.56);
    expect(parseRegionalNumber("1\u2009234,56", { locale: "de" }).value).toBe(1234.56);
    expect(parseRegionalNumber("100-", { confirmTrailingMinus: false }).ok).toBe(false);
    expect(parseRegionalNumber("100-", { confirmTrailingMinus: true }).value).toBe(-100);
    expect(parseRegionalNumber("−50", { locale: "tr" }).value).toBe(-50);

    const w53 = assembleCalendarField({ isoWeek: 53, isoWeekYear: 2020 });
    expect(w53).toMatchObject({ ok: true, kind: "iso-week", startIso: "2020-12-28", endIso: "2021-01-03" });
    expect(assembleCalendarField({ year: 2026, month: "Oca" })).toMatchObject({ ok: true, kind: "month-only", iso: "2026-01", addedFakeDay: false });

    const cls = classifyReportRows([
      { id: "1", text: "Bölüm A", amount: null },
      { id: "2", text: "Satış 1", amount: 100 },
      { id: "3", text: "Ara toplam", amount: 100 },
      { id: "4", text: "Genel toplam", amount: 100 },
      { id: "5", text: "Sayfa 1", amount: null },
    ]);
    expect(cls.validTotal).toBe(100);
    expect(cls.dataRowCount).toBe(4);

    const summary = buildPreparationSummary({
      steps: [{ id: "s1", role: "orders", ready: false, severity: 3, affectsTotal: true, calcName: "3-way" }],
      recentChanges: ["mapped orders"],
    });
    expect(summary.networkRequestsMade).toBe(0);
    expect(summary.firstBlockerId).toBe("s1");
  });
});
