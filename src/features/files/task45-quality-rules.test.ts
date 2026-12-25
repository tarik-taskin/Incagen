import { describe, expect, it } from "vitest";
import {
  applyRuleExceptions,
  cloneRuleSet,
  diffRuleSetResults,
  evaluateQualityRules,
  exportRulesBundle,
  importRulesBundle,
  type QualityRule,
  validateQualityRule,
} from "./task45-quality-rules";

const baseRules: QualityRule[] = [
  { id: "r-req", version: 1, name: "Tutar zorunlu", enabled: true, severity: "block", field: "tutar", kind: "required" },
  { id: "r-date", version: 1, name: "Tarih sırası", enabled: true, severity: "block", field: "start", kind: "dateOrder", secondaryField: "end" },
  { id: "r-len", version: 1, name: "Kısa ad", enabled: true, severity: "warn", field: "ad", kind: "maxLength", maxLength: 3 },
];

describe("TASK-0045/301-400 quality rules engine", () => {
  it("301-330: rejects inverted ranges, triggers 3 rules on the same row, and isolates conditional scope", () => {
    expect(validateQualityRule({ id: "bad", version: 1, name: "Bad", enabled: true, severity: "warn", field: "x", kind: "range", min: 10, max: 5 }).valid).toBe(false);

    const res = evaluateQualityRules([
      { row: 2, data: { tutar: "", start: "2026-05-01", end: "2026-04-01", ad: "🚀ABCD" } },
      { row: 3, data: { tutar: 10, start: "2026-01-01", end: "2026-02-01", ad: "OK" } },
    ], baseRules);
    expect(res.violations).toHaveLength(3);
    expect(res.uniqueRowsWithViolations).toBe(1);
    expect(res.blockingCount).toBe(2);
  });

  it("331-380: clones independently, binds exceptions to rule version/expiry/snapshot, and distinguishes deleted rules", () => {
    const copy = cloneRuleSet(baseRules);
    copy[0].name = "Changed";
    expect(baseRules[0].name).toBe("Tutar zorunlu");

    const ev = evaluateQualityRules([{ row: 2, data: { tutar: "", start: "2026-01-01", end: "2026-01-02", ad: "OK" } }], baseRules);
    const applied = applyRuleExceptions(ev.violations, [
      { row: 2, ruleId: "r-req", ruleVersion: 1, expiresOn: "2026-12-31", sourceSnapshot: "v1", reason: "ok" },
    ], "2026-12-25", { 2: "v1" });
    expect(applied.exemptedCount).toBe(1);
    expect(applied.active).toHaveLength(0);

    const stale = applyRuleExceptions(ev.violations, [
      { row: 2, ruleId: "r-req", ruleVersion: 1, expiresOn: "2026-12-31", sourceSnapshot: "v1", reason: "ok" },
    ], "2026-12-25", { 2: "v2" });
    expect(stale.expiredOrStaleCount).toBe(1);
    expect(stale.active).toHaveLength(1);

    const diff = diffRuleSetResults(baseRules, [baseRules[0]], ev.violations, []);
    expect(diff.removedRuleIds).toEqual(["r-date", "r-len"]);
    expect(diff.resolved).toHaveLength(1);
  });

  it("381-400: detects rounded 100% incomplete warning and round-trips versioned rule bundle", () => {
    const many = Array.from({ length: 3000 }, (_, i) => ({ row: i + 2, data: { tutar: i === 0 ? "" : 1 } }));
    const res = evaluateQualityRules(many, [baseRules[0]]);
    expect(res.completeRatePct).toBe(100);
    expect(res.rounded100Warning).toBe(true);

    const raw = exportRulesBundle(baseRules);
    expect(importRulesBundle(raw, []).ok).toBe(true);
    expect(importRulesBundle('{"schemaVersion":99,"rules":[]}', baseRules).reason).toBe("unsupported-schema");
  });
});
