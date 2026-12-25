import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import {
  buildRowProvenanceIndex,
  convertUnitValues,
  describeResultScope,
  formatCleanSummaryCard,
  inspectDateProvenance,
  reconcileProcessingScope,
  summarizeStrictValues,
  validateToolFieldRoles,
} from "./task44-provenance";
import { findRealDateColumn, isValidIsoCalendarDate } from "./strict-table-values";
import {
  auditMultiCurrencyAmounts,
  createFilenameAliasMap,
  createReviewDecisionStore,
  createSessionNotesStore,
  createTrialSnapshotStore,
  explainRunDifference,
} from "./task44-workspace";

describe("TASK-0044 core modules (001-220)", () => {
  it("001-060: enforces scope watermark, role validation, processing scope balance, physical rows, and strict zero/null/false", () => {
    expect(describeResultScope({ mode: "sample", visibleRowCount: 5, totalTableRows: 100 })).toMatchObject({
      allowExactTotalLabel: false,
      watermark: "Önizleme (5/100)",
    });
    expect(describeResultScope({ mode: "full", visibleRowCount: 100, totalTableRows: 100 }).allowExactTotalLabel).toBe(true);

    expect(validateToolFieldRoles(["metric", "date"], { metric: 0, quantity: 1, currency: 1 }, ["numeric", "quantity"]).ready).toBe(false);
    expect(reconcileProcessingScope({ rawRows: 10, headerRows: 1, blankRows: 2, invalidRows: 1, duplicateRows: 1, filteredOutRows: 2, keptRows: 3 }).reconciles).toBe(true);
    expect(reconcileProcessingScope({ rawRows: 10, headerRows: 1, blankRows: 0, invalidRows: 0, duplicateRows: 0, filteredOutRows: 0, keptRows: 3 }).stoppedForMismatch).toBe(true);

    const table: AnalysisTable = {
      sourceId: "s1",
      fileName: "t.csv",
      sheet: "",
      columns: ["Tutar"],
      rows: 200,
      sampleRows: [{ row: 2, values: [0] }, { row: 6, values: [null] }, { row: 10, values: [""] }],
    };
    const idx = buildRowProvenanceIndex(table);
    expect(idx.lookupByRow(6)?.immutableId).toBe("s1::R6");
    expect(idx.lookupByRow(99)).toBeNull();

    expect(summarizeStrictValues([0, "0", null, "", "  ", false])).toMatchObject({
      validCount: 2,
      zeroCount: 2,
      emptyCount: 3,
      booleanCount: 1,
      total: 0,
      median: 0,
    });
    expect(summarizeStrictValues([null, ""]).total).toBeNull();
  });

  it("061-100: guards unit conversion, date provenance, and clean copyable summary cards", () => {
    expect(convertUnitValues([1000], 0.001, { unitLabel: "kg" }).converted).toEqual([1]);
    expect(convertUnitValues([1000], 0, {}).stopped).toBe(true);
    expect(convertUnitValues([1], 0.001, { alreadyConverted: true }).reason).toBe("double-conversion");

    const noDate: AnalysisTable = { sourceId: "n", fileName: "a.csv", sheet: "", columns: ["V"], rows: 1, sampleRows: [{ row: 2, values: [5] }] };
    expect(inspectDateProvenance(noDate, "2026-12-25T00:00:00Z").allowYtd).toBe(false);
    expect(isValidIsoCalendarDate("2025-02-29")).toBe(false);
    expect(isValidIsoCalendarDate("2025-04-31")).toBe(false);
    expect(isValidIsoCalendarDate("2024-02-29")).toBe(true);
    expect(findRealDateColumn({
      sourceId: "d-bad",
      fileName: "d.csv",
      sheet: "",
      columns: ["Tarih"],
      rows: 1,
      sampleRows: [{ row: 2, values: ["2025-02-29"] }],
    })).toBe(-1);
    expect(findRealDateColumn({
      sourceId: "d-leap",
      fileName: "d.csv",
      sheet: "",
      columns: ["Tarih"],
      rows: 1,
      sampleRows: [{ row: 2, values: ["2024-02-29"] }],
    })).toBe(0);

    const card = formatCleanSummaryCard({
      operationLabel: "Toplam",
      sourceDisplayName: "/Users/secret/path/rapor.csv",
      versionTag: "v1",
      stepCount: 3,
      computedAtIso: "2026-12-25T00:00:00Z",
    });
    expect(card).toContain("rapor.csv");
    expect(card).not.toContain("/Users/secret/path");
  });

  it("101-210: handles session notes, review decisions, diff explainer, trial snapshots, alias privacy, and multi-currency audit", () => {
    const notes = createSessionNotesStore();
    expect(notes.save("s1", "v1", "   ").saved).toBe(false);
    expect(notes.save("s1", "v1", "Kontrol edildi").saved).toBe(true);
    notes.markSourceChanged("v2");
    expect(notes.list()[0].stale).toBe(true);
    expect(notes.listForPrint()).toEqual([]);

    const dec = createReviewDecisionStore();
    dec.set("f1", "dispute", "h1", "Fark var");
    dec.invalidateChanged({ f1: "h2" });
    expect(dec.openDisputeCount()).toBe(0);

    expect(explainRunDifference({ baseUnit: "TRY", nextUnit: "USD", addedRowDelta: 0, removedRowDelta: 0, valueDelta: 0, filterDelta: 0, totalDelta: 10 }).stoppedForUnitChange).toBe(true);
    expect(explainRunDifference({ baseUnit: "TRY", nextUnit: "TRY", addedRowDelta: 10, removedRowDelta: -2, valueDelta: 5, filterDelta: -3, totalDelta: 10 }).reconciles).toBe(true);

    const trial = createTrialSnapshotStore({ filter: "all" });
    expect(trial.fork("try1", { filter: "ege" }).serverWrites).toBe(0);
    expect(trial.base().filter).toBe("all");

    const aliases = createFilenameAliasMap();
    expect(aliases.assign("secret.csv", "Kaynak A").ok).toBe(true);
    expect(aliases.assign("other.csv", "Kaynak A").ok).toBe(false);
    expect(aliases.supportSafeName()).toBe("[redacted-source]");

    const mc = auditMultiCurrencyAmounts([
      { amount: 100, codes: ["TRY"] },
      { amount: 50, codes: ["USD"] },
      { amount: 25, codes: ["TRY", "USD"] },
    ]);
    expect(mc.canSumCombinedWithoutFx).toBe(false);
    expect(mc.doubleCodeEntries).toEqual([2]);
  });
});
