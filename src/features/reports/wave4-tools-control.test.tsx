import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { Wave4ToolsControl } from "./wave4-tools-control";

const table: AnalysisTable = {
  sourceId: "w4-1",
  fileName: "satis.csv",
  sheet: "",
  columns: ["Kategori", "Tutar"],
  rows: 4,
  sampleRows: [
    { row: 2, values: ["Elektronik", 0] },
    { row: 3, values: ["elektronik ", "N/A"] },
    { row: 4, values: ["Gıda", 100] },
    { row: 5, values: ["", "   "] },
  ],
};

describe("Wave4ToolsControl", () => {
  it("renders category variants, missing-value zero separation, discount 3x100@10%=270, and return rate 20%", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Wave4ToolsControl table={table} />);

    await user.click(screen.getByText("Kategori, eksik değer ve sütun önerileri"));
    expect(screen.getByText(/Kategori varyantı: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Gerçek sıfır: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Net: 270/)).toBeInTheDocument();
    expect(screen.getByText(/İade oranı: %20/)).toBeInTheDocument();
  });
});
