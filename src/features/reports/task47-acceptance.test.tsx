// TASK-0047/481-490: Beş dilde yerel çalışma alanı, üretim izolasyonu ve uçtan uca yerel akış doğrulaması.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { setLocale } from "../../i18n/runtime";
import { localOcrSummaryEnabled } from "./local-summary-flag";
import LocalAnalysisToolkit from "./local-analysis-toolkit";
import Task47LocalWorkbench from "./task47-local-workbench";

const fx: AnalysisTable = {
  sourceId: "t47-acc",
  fileName: "acc47.csv",
  sheet: "",
  columns: ["Aciklama", "Tutar"],
  rows: 2,
  sampleRows: [
    { row: 2, values: ["Satış", 100] },
    { row: 3, values: ["Ara toplam", 100] },
  ],
};

afterEach(() => {
  cleanup();
  setLocale("tr");
});

describe("TASK-0047 acceptance & isolation checks", () => {
  it("renders Task47LocalWorkbench cleanly across all 5 supported locales", () => {
    for (const loc of ["tr", "en", "de", "es", "ar"] as const) {
      setLocale(loc);
      const { unmount } = render(<Task47LocalWorkbench table={fx} />);
      expect(screen.getByTestId("t47-workbench")).toBeInTheDocument();
      unmount();
    }
  });

  it("keeps Task45/Task46/Task47 experimental panels absent when localOcrSummaryEnabled is false", () => {
    render(<LocalAnalysisToolkit table={fx} />);
    if (!localOcrSummaryEnabled) {
      expect(screen.queryByTestId("panel-tab")).not.toBeInTheDocument();
      expect(screen.queryByTestId("t46-tab")).not.toBeInTheDocument();
      expect(screen.queryByTestId("t47-tab")).not.toBeInTheDocument();
    }
  });
});
