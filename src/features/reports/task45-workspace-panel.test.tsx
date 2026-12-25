import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import Task45WorkspacePanel from "./task45-workspace-panel";

const sampleTable: AnalysisTable = {
  sourceId: "t45-1",
  fileName: "zincir.csv",
  sheet: "",
  columns: ["Belge", "Tutar", "Grup"],
  rows: 3,
  sampleRows: [
    { row: 2, values: ["SIP-1", 100, "A"] },
    { row: 3, values: ["SIP-2", 200, "B"] },
    { row: 4, values: ["SIP-3", 50, "C"] },
  ],
};

describe("Task45WorkspacePanel (001-400 UI integration)", () => {
  it("switches through chain, finance, report lens, and quality rules on real rows", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Task45WorkspacePanel table={sampleTable} />);

    // Chain: 100 cents across 3 rows = 34, 33, 33
    expect(screen.getByText("Docs: 3")).toBeInTheDocument();
    expect(screen.getByText("Split: R2=34, R3=33, R4=33")).toBeInTheDocument();

    // Finance: 250 payment on 100 + 200 + 50 leaves 0 credit and reconciles balance bridge
    const select = screen.getByLabelText("Chain and rules view");
    await user.selectOptions(select, "finance");
    expect(screen.getByText("Credit: 0")).toBeInTheDocument();
    expect(screen.getByText("Bridge: OK")).toBeInTheDocument();
    expect(screen.getByText("Jan31+1m: 2024-02-29")).toBeInTheDocument();

    // Report lens: row 3 ± 1 shows rows 2,3,4 and reading list dedup
    await user.selectOptions(select, "report");
    fireEvent.change(screen.getByLabelText("Target row"), { target: { value: "3" } });
    expect(screen.getByText("Rows: 2,3,4")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /\+List \(0\)/ }));
    await user.click(screen.getByRole("button", { name: /\+List \(1\)/ }));
    expect(screen.getByRole("button", { name: /\+List \(1\)/ })).toBeInTheDocument();

    // Quality rules: lowering max to 150 triggers 1 violation (row 3: 200)
    await user.selectOptions(select, "rules");
    fireEvent.change(screen.getByLabelText("Rule max"), { target: { value: "150" } });
    expect(screen.getByText("Violations: 1 (Rows: 1)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Export/Import" }));
    expect(screen.getByText("v1 OK (2)")).toBeInTheDocument();
  });
});
