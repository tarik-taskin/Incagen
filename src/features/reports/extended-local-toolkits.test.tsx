import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import ExtendedLocalToolkits from "./extended-local-toolkits";

const sampleTable: AnalysisTable = {
  sourceId: "ext-1",
  fileName: "satis.csv",
  sheet: "",
  columns: ["Grup", "Tutar"],
  rows: 5,
  sampleRows: [
    { row: 2, values: ["A", 10] },
    { row: 3, values: ["B", 11] },
    { row: 4, values: ["C", 12] },
    { row: 5, values: ["D", 13] },
    { row: 6, values: ["E", 100] },
  ],
};

describe("ExtendedLocalToolkits", () => {
  it("switches flat categories for outliers/concentration, documents/capacity, and workflow SLA examples", async () => {
    const user = userEvent.setup({ delay: null });
    render(<ExtendedLocalToolkits table={sampleTable} />);

    expect(screen.getByText(/IQR Out: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Ücretli iş: 0/)).toBeInTheDocument();

    const select = screen.getByLabelText("Ek araçlar");
    await user.selectOptions(select, "documents");
    expect(screen.getByText(/Overload: 30dk/)).toBeInTheDocument();
    expect(screen.getByText(/PDF: 2/)).toBeInTheDocument();

    await user.selectOptions(select, "workflows");
    expect(screen.getByText(/Dur: 2.25sa/)).toBeInTheDocument();
    expect(screen.getByText(/SLA P90: 45dk/)).toBeInTheDocument();
    expect(screen.getByText(/Check-in: 2/)).toBeInTheDocument();

    await user.selectOptions(select, "formats");
    expect(screen.getByText(/DiffQ: 0/)).toBeInTheDocument();
    expect(screen.getByText(/Ship: 125/)).toBeInTheDocument();
    expect(screen.getByText(/L\/100: 6/)).toBeInTheDocument();

    await user.selectOptions(select, "transforms");
    expect(screen.getByText(/Pivot: 10/)).toBeInTheDocument();
    expect(screen.getByText(/LFL: %20/)).toBeInTheDocument();
    expect(screen.getByText(/Close: Evet/)).toBeInTheDocument();

    await user.selectOptions(select, "controls");
    expect(screen.getByText(/DelOK: Evet/)).toBeInTheDocument();
    expect(screen.getByText(/Exp: 100/)).toBeInTheDocument();
    expect(screen.getByText(/Pay: 700/)).toBeInTheDocument();
    expect(screen.getByText(/Recipe: Evet/)).toBeInTheDocument();
    expect(screen.getByText(/Pick: 1/)).toBeInTheDocument();
  });
});
