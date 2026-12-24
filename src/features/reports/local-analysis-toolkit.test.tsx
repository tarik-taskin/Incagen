import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import LocalAnalysisToolkit from "./local-analysis-toolkit";

const table: AnalysisTable = {
  sourceId: "w8-1",
  fileName: "iliski.csv",
  sheet: "",
  columns: ["X", "Y"],
  rows: 4,
  sampleRows: [
    { row: 2, values: [1, 10] },
    { row: 3, values: [2, 20] },
    { row: 4, values: [3, 30] },
    { row: 5, values: [4, 40] },
  ],
};

describe("LocalAnalysisToolkit", () => {
  it("renders cohort retention, structure diff compatibility, and Pearson/Spearman without implying causation", async () => {
    const user = userEvent.setup({ delay: null });
    render(<LocalAnalysisToolkit table={table} />);

    await user.click(screen.getByText("Kohort, yapı farkı ve ilişki inceleme"));
    expect(screen.getByText(/M1 elde tutma: %50/)).toBeInTheDocument();
    expect(screen.getByText(/Yapı uyumlu: Evet/)).toBeInTheDocument();
    expect(screen.getByText(/Pearson: 1 · Spearman: 1/)).toBeInTheDocument();
    expect(screen.getByText("Az gözlem (nedensellik değildir)")).toBeInTheDocument();
  });
});
