import { describe, expect, it } from "vitest";
import {
  computeCoverageMatrix,
  createMultiSourceDraft,
  detectSchemaDrift,
  diffRefreshedSource,
  inspectKeyCharDiff,
  matchMappingProfile,
  planMonthlySheets,
  previewCompositeJoin,
  resolvePrioritizedValue,
  validateExecutionPlan,
} from "./task46-multi-source";

describe("TASK-0046/001-100 multi-source planning", () => {
  it("001-010: creates order-invariant 3-source draft, allows same file in two roles, swaps roles", () => {
    const d1 = createMultiSourceDraft("Plan A", [
      { role: "orders", expectedFiles: 1, fileIds: [] },
      { role: "shipments", expectedFiles: 1, fileIds: [] },
      { role: "invoices", expectedFiles: 1, fileIds: [] },
    ]);
    d1.assignFile("orders", "f1");
    d1.assignFile("shipments", "f2");
    d1.assignFile("invoices", "f3");

    const d2 = createMultiSourceDraft("Plan B", [
      { role: "invoices", expectedFiles: 1, fileIds: [] },
      { role: "orders", expectedFiles: 1, fileIds: [] },
      { role: "shipments", expectedFiles: 1, fileIds: [] },
    ]);
    d2.assignFile("invoices", "f3");
    d2.assignFile("shipments", "f2");
    d2.assignFile("orders", "f1");

    expect(d1.normalizedSignature()).toBe(d2.normalizedSignature());
    expect(d1.missingRoles()).toEqual([]);
    d1.assignFile("invoices", "f1");
    expect(d1.swapRoles("orders", "shipments")).toBe(true);
    expect(d1.requiresCloseWarning()).toBe(true);
  });

  it("011-040: diffs refreshed schema, matches reordered profiles, and flags schema drift", () => {
    const diff = diffRefreshedSource({ A: "num", B: "str" }, { A: "num", C: "num" }, 10, 12, { B: 3 });
    expect(diff).toMatchObject({ preservedCols: ["A"], lostCols: ["B"], addedCols: ["C"], autoIncludedAddedCols: [], impactedCalculations: 3, rowDelta: 2 });

    const prof = matchMappingProfile({ amount: ["Tutar", "Amount"], id: ["Kod"] }, ["Amount", "Kod"]);
    expect(prof.ready).toBe(true);
    expect(prof.resolved).toEqual({ amount: "Amount", id: "Kod" });

    const drift = detectSchemaDrift(
      { currencies: ["TRY", "USD"], uniqueKeyRatio: 1, columnFillRates: { note: 0.5 } },
      { currencies: ["TRY", "EUR"], uniqueKeyRatio: 0.8, columnFillRates: { note: 0 } },
    );
    expect(drift).toMatchObject({ lostCurrencies: ["USD"], addedCurrencies: ["EUR"], emptiedColumns: ["note"], hasDrift: true });
  });

  it("041-100: sorts month sheets, treats zero as valid priority value, previews 2x3=6 join, detects invisible diff, and rejects DAG cycles", () => {
    const plan = planMonthlySheets([
      { name: "Subat", monthKey: "2026-02", columns: ["A", "B"] },
      { name: "Ocak", monthKey: "2026-01", columns: ["A", "C"] },
      { name: "Ocak2", monthKey: "2026-01", columns: ["A"] },
    ]);
    expect(plan.duplicateMonths).toEqual(["2026-01"]);
    expect(plan.commonColumns).toEqual(["A"]);

    expect(resolvePrioritizedValue([{ sourceId: "s1", priority: 1, value: 0 }, { sourceId: "s2", priority: 2, value: 100 }]).value).toBe(0);
    expect(resolvePrioritizedValue([{ sourceId: "s1", priority: 1, value: 5 }, { sourceId: "s2", priority: 1, value: 6 }]).stopped).toBe(true);

    expect(previewCompositeJoin([["A", "1"], ["A", "1"]], [["A", "1"], ["A", "1"], ["A", "1"]]).projectedMatches).toBe(6);
    expect(inspectKeyCharDiff("A\u200BB", "AB").hasInvisible).toBe(true);

    const cov = computeCoverageMatrix(["A", "B", ""], ["A"]);
    expect(cov).toEqual({ leftToRightPct: 50, rightToLeftPct: 100, unmatchedLeft: 1, unmatchedRight: 0 });

    expect(validateExecutionPlan([{ id: "a", dependsOn: ["b"] }, { id: "b", dependsOn: ["a"] }]).hasCycle).toBe(true);
    expect(validateExecutionPlan([{ id: "a", dependsOn: [] }, { id: "b", dependsOn: ["a"] }]).order).toEqual(["a", "b"]);
  });
});
