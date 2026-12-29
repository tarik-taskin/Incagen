import { describe, expect, it } from "vitest";
import {
  aggregateExplicitColumn,
  auditLocalExperimentExport,
  reconcileRefreshedSource,
} from "./task49-local-workbench-ops";

describe("task49-local-workbench-ops (0049/0901-1200)", () => {
  it("E2: aggregates explicit measure column only (never ID column), yielding 25 with 1 missing", () => {
    const res = aggregateExplicitColumn(
      [{ row: 2, cells: [1001, null] }, { row: 3, cells: [1002, 25] }],
      1,
      ["Belge", "Tutar"],
    );
    expect(res).toEqual({ ok: true, reason: null, sum: 25, validCount: 1, missingCount: 1, zeroCount: 0 });
  });

  it("E3: auto-refreshes when clean and locks export when pending edits exist on changed source", () => {
    expect(reconcileRefreshedSource({ previousSignature: "v1", nextSignature: "v2", pendingEditCount: 0 })).toEqual({
      changed: true,
      action: "auto-refresh",
      exportAllowed: true,
    });
    expect(reconcileRefreshedSource({ previousSignature: "v1", nextSignature: "v2", pendingEditCount: 2 })).toEqual({
      changed: true,
      action: "require-review-or-reset",
      exportAllowed: false,
    });
  });

  it("blocks stale or filename-leaking local exports", () => {
    expect(auditLocalExperimentExport({ payload: "ok", forbiddenNames: ["secret.csv"], sourceStale: true }).ok).toBe(false);
    expect(auditLocalExperimentExport({ payload: "data from secret.csv", forbiddenNames: ["secret.csv"], sourceStale: false }).leakedNames).toEqual(["secret.csv"]);
    expect(auditLocalExperimentExport({ payload: "alias source-1", forbiddenNames: ["secret.csv"], sourceStale: false }).ok).toBe(true);
  });
});
