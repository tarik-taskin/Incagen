import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import Task46LocalWorkbench from "./task46-local-workbench";

const table: AnalysisTable = {
  sourceId: "t46-1",
  fileName: "zincir.csv",
  sheet: "",
  columns: ["Kod", "Tutar"],
  rows: 3,
  sampleRows: [
    { row: 2, values: ["A", 10] },
    { row: 3, values: ["B", 20] },
    { row: 4, values: ["C", 30] },
  ],
};

describe("Task46LocalWorkbench (local-only interactive UI)", () => {
  it("switches through multi-source, 3-way match (10/8/9 -> 1), rolling window, and offline package export", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Task46LocalWorkbench table={table} />);

    expect(screen.getByTestId("t46-multi")).toHaveTextContent("2");

    await user.selectOptions(screen.getByTestId("t46-tab"), "match");
    expect(screen.getByTestId("t46-match")).toHaveTextContent("1");
    fireEvent.change(screen.getByLabelText("invoiced"), { target: { value: "8" } });
    expect(screen.getByTestId("t46-match")).toHaveTextContent("0");

    await user.selectOptions(screen.getByTestId("t46-tab"), "time");
    expect(screen.getByTestId("t46-time")).toHaveTextContent("3");

    await user.selectOptions(screen.getByTestId("t46-tab"), "export");
    expect(screen.getByRole("button", { name: "İndir" })).toBeInTheDocument();
  });
});
