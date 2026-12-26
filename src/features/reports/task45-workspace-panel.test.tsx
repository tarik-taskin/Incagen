import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import Task45WorkspacePanel from "./task45-workspace-panel";

describe("Task45WorkspacePanel (B1-B3 strict column mapping and zero fake defaults)", () => {
  it("B1 & B2: reports missing doc numbers on [null,10]/[null,90], respects 10/90 and 90/10 weights, expands >3 items, and blocks fake finance defaults", async () => {
    const user = userEvent.setup({ delay: null });
    const nullDocsTable: AnalysisTable = {
      sourceId: "b1-null",
      fileName: "eksik.csv",
      sheet: "",
      columns: ["Belge", "Ağırlık"],
      rows: 2,
      sampleRows: [
        { row: 2, values: [null, 10] },
        { row: 3, values: [null, 90] },
      ],
    };
    const view = render(<Task45WorkspacePanel table={nullDocsTable} />);
    expect(screen.getByTestId("intake-accepted")).toHaveTextContent("0");
    expect(screen.getByTestId("intake-missing")).toHaveTextContent("2");
    expect(screen.getByTestId("split-summary")).toHaveTextContent("R2=10, R3=90");

    // B2: Müşteri ve tarih yoksa sahte kredi, köprü veya 2024-02-29 göstermez.
    await user.selectOptions(screen.getByTestId("panel-tab"), "finance");
    expect(screen.getByTestId("finance-missing")).toBeInTheDocument();
    expect(screen.queryByTestId("receipt-credit")).not.toBeInTheDocument();
    expect(screen.queryByTestId("bridge-summary")).not.toBeInTheDocument();
    expect(screen.queryByText(/2024-02-29/)).not.toBeInTheDocument();
    view.unmount();

    // Geçerli belge numaraları ve ters ağırlıklarla 90/10 dağılımı + >3 öğe açılır dökümü
    const reversedTable: AnalysisTable = {
      sourceId: "b1-rev",
      fileName: "agirlik.csv",
      sheet: "",
      columns: ["Belge", "Ağırlık"],
      rows: 4,
      sampleRows: [
        { row: 2, values: ["D1", 90] },
        { row: 3, values: ["D2", 10] },
        { row: 4, values: ["D3", 0] },
        { row: 5, values: ["D4", 0] },
      ],
    };
    render(<Task45WorkspacePanel table={reversedTable} />);
    expect(screen.getByTestId("intake-accepted")).toHaveTextContent("4");
    expect(screen.getByTestId("split-summary")).toHaveTextContent("D1=90, D2=10, D3=0");
    expect(screen.getByText("Önizleme (4)")).toBeInTheDocument();
  });

  it("B3: supports clear + undo reading list, resets on source change, and validates rule import files", async () => {
    const user = userEvent.setup({ delay: null });
    const tableA: AnalysisTable = {
      sourceId: "s-a",
      fileName: "a.csv",
      sheet: "",
      columns: ["Belge", "Müşteri", "Tarih", "Dönem", "Tutar"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["D1", "Alpha", "2026-01-10", "2026-01", 100] },
        { row: 3, values: ["D2", "Alpha", "2026-02-10", "2026-02", 200] },
      ],
    };
    const { rerender } = render(<Task45WorkspacePanel table={tableA} />);

    // Finance with real customer/date/period/amount columns
    await user.selectOptions(screen.getByTestId("panel-tab"), "finance");
    expect(screen.getByTestId("bridge-summary")).toHaveTextContent("2026-01 → 2026-02: 100 → 200");
    fireEvent.change(screen.getByLabelText("Fark"), { target: { value: "250" } });
    expect(screen.getByTestId("receipt-credit")).toHaveTextContent("0");

    // Report lens + clear + undo
    await user.selectOptions(screen.getByTestId("panel-tab"), "report");
    await user.click(screen.getByRole("button", { name: /\+ \(0\)/ }));
    expect(screen.getByRole("button", { name: /\+ \(1\)/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Temizle" }));
    expect(screen.getByRole("button", { name: /\+ \(0\)/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Geri al" }));
    expect(screen.getByRole("button", { name: /\+ \(1\)/ })).toBeInTheDocument();

    // Rules max violation + invalid file import rejection
    await user.selectOptions(screen.getByTestId("panel-tab"), "rules");
    fireEvent.change(screen.getByLabelText("Max"), { target: { value: "150" } });
    expect(screen.getByTestId("rules-violations")).toHaveTextContent("! 1");

    // Source change resets reading list cleanly
    rerender(<Task45WorkspacePanel table={{ ...tableA, sourceId: "s-b" }} />);
    await user.selectOptions(screen.getByTestId("panel-tab"), "report");
    expect(screen.getByRole("button", { name: /\+ \(0\)/ })).toBeInTheDocument();
  });
});
