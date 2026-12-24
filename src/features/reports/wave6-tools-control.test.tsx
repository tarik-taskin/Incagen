import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { Wave6ToolsControl } from "./wave6-tools-control";

const table: AnalysisTable = {
  sourceId: "w6-1",
  fileName: "ornek.csv",
  sheet: "",
  columns: ["Ad", "Oran"],
  rows: 1,
  sampleRows: [{ row: 2, values: [" Ali ", 0.25] }],
};

describe("Wave6ToolsControl", () => {
  it("tracks undo/redo cell patches and displays formatted Excel percentage without double multiplication", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Wave6ToolsControl table={table} />);

    await user.click(screen.getByText("Düzeltme alanı ve biçim kontrolü"));
    expect(screen.getByText(/Görünen: 25%/)).toBeInTheDocument();
    expect(screen.getByText(/Değişen hücre: 0/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Boşlukları kırp (örnek)" }));
    expect(screen.getByText(/Değişen hücre: 1/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Geri al" }));
    expect(screen.getByText(/Değişen hücre: 0/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Yeniden uygula" }));
    expect(screen.getByText(/Değişen hücre: 1/)).toBeInTheDocument();
  });
});
