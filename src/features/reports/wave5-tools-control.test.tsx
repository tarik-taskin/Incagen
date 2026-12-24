import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { Wave5ToolsControl } from "./wave5-tools-control";

const table: AnalysisTable = {
  sourceId: "w5-1",
  fileName: "satis.csv",
  sheet: "",
  columns: ["Tutar (USD)", "Adet"],
  rows: 2,
  sampleRows: [
    { row: 2, values: [-10, 2] },
    { row: 3, values: [50, 5] },
  ],
};

describe("Wave5ToolsControl", () => {
  it("evaluates lower-bound rule, maps multilingual headers with units, and measures char vs byte length", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Wave5ToolsControl table={table} />);

    await user.click(screen.getByText("Kural kontrolü ve başlık eşleme"));
    expect(screen.getByText(/İhlal sayısı: 1/)).toBeInTheDocument();
    expect(screen.getByText(/revenue \(USD\)/)).toBeInTheDocument();
    expect(screen.getByText(/Karakter \/ bayt: 12 \/ 13/)).toBeInTheDocument();

    // Kural kapatılınca ihlal sıfırlanır.
    await user.click(screen.getByLabelText("Alt sınır kuralı"));
    expect(screen.getByText(/İhlal sayısı: 0/)).toBeInTheDocument();
  });
});
