// TASK-0046/401-490: Doğruluk örnekleri, ters sıra değişmezliği, 5 dil uyumu ve üretim paketi deney izolasyonu.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { setLocale } from "../../i18n/runtime";
import { createMultiSourceDraft } from "../files/task46-multi-source";
import { localOcrSummaryEnabled } from "./local-summary-flag";
import LocalAnalysisToolkit from "./local-analysis-toolkit";
import Task46LocalWorkbench from "./task46-local-workbench";

const fxTable: AnalysisTable = {
  sourceId: "t46-acc",
  fileName: "acc.csv",
  sheet: "",
  columns: ["Kod", "Tutar"],
  rows: 2,
  sampleRows: [
    { row: 2, values: ["X1", 100] },
    { row: 3, values: ["X2", 200] },
  ],
};

afterEach(() => {
  cleanup();
  setLocale("tr");
});

describe("TASK-0046/401-490 acceptance checks", () => {
  it("401-410: keeps 3-source draft signature identical under reversed insertion order", () => {
    const a = createMultiSourceDraft("fx", [
      { role: "orders", expectedFiles: 1, fileIds: ["f1"] },
      { role: "shipments", expectedFiles: 1, fileIds: ["f2"] },
      { role: "invoices", expectedFiles: 1, fileIds: ["f3"] },
    ]);
    const b = createMultiSourceDraft("fx", [
      { role: "invoices", expectedFiles: 1, fileIds: ["f3"] },
      { role: "shipments", expectedFiles: 1, fileIds: ["f2"] },
      { role: "orders", expectedFiles: 1, fileIds: ["f1"] },
    ]);
    expect(a.normalizedSignature()).toBe(b.normalizedSignature());
  });

  it("421-430: renders Task46LocalWorkbench cleanly across all 5 supported locales", () => {
    for (const loc of ["tr", "en", "de", "es", "ar"] as const) {
      setLocale(loc);
      const { unmount } = render(<Task46LocalWorkbench table={fxTable} />);
      expect(screen.getByTestId("t46-tab")).toBeInTheDocument();
      unmount();
    }
  });

  it("471-480: keeps experimental Task45/Task46 panels hidden when localOcrSummaryEnabled is false", () => {
    render(<LocalAnalysisToolkit table={fxTable} />);
    if (!localOcrSummaryEnabled) {
      expect(screen.queryByTestId("panel-tab")).not.toBeInTheDocument();
      expect(screen.queryByTestId("t46-tab")).not.toBeInTheDocument();
    }
  });
});
