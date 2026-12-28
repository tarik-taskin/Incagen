import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { setLocale } from "../../i18n/runtime";
import Task47LocalWorkbench from "./task47-local-workbench";

const contiguousTable: AnalysisTable = {
  sourceId: "t47-1",
  fileName: "denetim.csv",
  sheet: "Sayfa1",
  columns: ["Belge", "Tutar"],
  rows: 2,
  sampleRows: [
    { row: 2, values: ["F1", 10] },
    { row: 3, values: ["F2", 90] },
  ],
};

const gapTable: AnalysisTable = {
  sourceId: "t47-2",
  fileName: "farkli.csv",
  sheet: "Sayfa2",
  columns: ["Belge", "Tutar"],
  rows: 2,
  sampleRows: [
    { row: 2, values: ["A009", 1000] },
    { row: 3, values: ["A011", -500] },
  ],
};

const emptyTable: AnalysisTable = {
  sourceId: "t47-empty",
  fileName: "bos.csv",
  sheet: "",
  columns: ["Belge", "Tutar"],
  rows: 0,
  sampleRows: [],
};

describe("Task47LocalWorkbench (D1-D3 real data & reversible edits)", () => {
  it("applies edits to editedRows layer, drops F1 match count 1 -> 0, supports undo/redo, and does not mutate original sampleRows", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Task47LocalWorkbench table={contiguousTable} />);
    expect(screen.getByTestId("t47-prep")).toHaveTextContent("1");

    await user.selectOptions(screen.getByTestId("t47-tab"), "cleanup");
    fireEvent.change(screen.getByLabelText("t47-find"), { target: { value: "F1" } });
    fireEvent.change(screen.getByLabelText("t47-replace"), { target: { value: "Yeni" } });
    expect(screen.getByTestId("t47-find-count")).toHaveTextContent("1");

    await user.click(screen.getByTestId("t47-apply"));
    expect(screen.getByTestId("t47-find-count")).toHaveTextContent("0");
    expect(screen.getByTestId("t47-grid")).toHaveTextContent("0:0 · 1 · 0");
    // Özgün kaynak satırları değişmemiş olmalı.
    expect(contiguousTable.sampleRows?.[0].values[0]).toBe("F1");

    await user.click(screen.getByTestId("t47-undo"));
    expect(screen.getByTestId("t47-find-count")).toHaveTextContent("1");
    expect(screen.getByTestId("t47-grid")).toHaveTextContent("0:0 · 0 · 1");

    await user.click(screen.getByTestId("t47-redo"));
    expect(screen.getByTestId("t47-find-count")).toHaveTextContent("0");

    setLocale("ar");
    fireEvent.keyDown(screen.getByTestId("t47-grid"), { key: "ArrowRight" });
    fireEvent.keyDown(screen.getByTestId("t47-grid"), { key: "Escape" });
    setLocale("tr");
  });

  it("produces no fabricated A010/81/20 values and refuses to increment history on empty tables", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Task47LocalWorkbench table={emptyTable} />);

    await user.selectOptions(screen.getByTestId("t47-tab"), "cleanup");
    fireEvent.change(screen.getByLabelText("t47-find"), { target: { value: "F1" } });
    fireEvent.change(screen.getByLabelText("t47-replace"), { target: { value: "Yeni" } });
    expect(screen.getByTestId("t47-find-count")).toHaveTextContent("0");
    await user.click(screen.getByTestId("t47-apply"));
    expect(screen.getByTestId("t47-edit-notice")).toHaveTextContent("no-match");
    expect(screen.getByTestId("t47-grid")).toHaveTextContent("0:0 · 0 · 0");

    await user.selectOptions(screen.getByTestId("t47-tab"), "audit");
    expect(screen.getByTestId("t47-seq-missing")).toHaveTextContent("—");
    expect(screen.getByTestId("t47-audit")).not.toHaveTextContent("A010");
    expect(screen.getByTestId("t47-disc-final")).toHaveTextContent("—");
    expect(screen.getByTestId("t47-audit")).not.toHaveTextContent("81");

    await user.selectOptions(screen.getByTestId("t47-tab"), "review");
    expect(screen.getByTestId("t47-review")).toHaveTextContent("—");
    expect(screen.getByTestId("t47-review")).not.toHaveTextContent("20");
  });

  it("derives real audit sequence, discount chain, and variance totals from each table independently", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = render(<Task47LocalWorkbench table={contiguousTable} />);

    await user.selectOptions(screen.getByTestId("t47-tab"), "audit");
    expect(screen.getByTestId("t47-seq-missing")).toHaveTextContent("—");
    expect(screen.getByTestId("t47-disc-final")).toHaveTextContent("100");
    fireEvent.change(screen.getByLabelText("t47-discount-steps"), { target: { value: "10,10" } });
    expect(screen.getByTestId("t47-disc-final")).toHaveTextContent("81");

    await user.selectOptions(screen.getByTestId("t47-tab"), "review");
    expect(screen.getByTestId("t47-review")).toHaveTextContent("100");

    rerender(<Task47LocalWorkbench table={gapTable} />);
    await user.selectOptions(screen.getByTestId("t47-tab"), "audit");
    expect(screen.getByTestId("t47-seq-missing")).toHaveTextContent("A010");
    expect(screen.getByTestId("t47-disc-final")).toHaveTextContent("500");

    await user.selectOptions(screen.getByTestId("t47-tab"), "review");
    expect(screen.getByTestId("t47-review")).toHaveTextContent("500");
  });

  it("resets edit history when sheet changes on the same sourceId and separates recipe backup from table export", async () => {
    const user = userEvent.setup({ delay: null });
    const { rerender } = render(<Task47LocalWorkbench table={contiguousTable} />);

    await user.selectOptions(screen.getByTestId("t47-tab"), "cleanup");
    fireEvent.change(screen.getByLabelText("t47-find"), { target: { value: "F1" } });
    fireEvent.change(screen.getByLabelText("t47-replace"), { target: { value: "Yeni" } });
    await user.click(screen.getByTestId("t47-apply"));
    expect(screen.getByTestId("t47-grid")).toHaveTextContent("0:0 · 1 · 0");

    // Aynı sourceId fakat farklı sayfa geldiğinde geçmiş sıfırlanmalı.
    rerender(<Task47LocalWorkbench table={{ ...contiguousTable, sheet: "Sayfa2" }} />);
    await user.selectOptions(screen.getByTestId("t47-tab"), "cleanup");
    expect(screen.getByTestId("t47-grid")).toHaveTextContent("0:0 · 0 · 0");

    await user.selectOptions(screen.getByTestId("t47-tab"), "backup");
    expect(screen.getByTestId("t47-audit-ok")).toHaveTextContent("Geçerli");
    expect(screen.getByTestId("t47-download-recipe")).toBeInTheDocument();
    expect(screen.getByTestId("t47-download-csv")).toBeInTheDocument();
    expect(screen.getByTestId("t47-download-json")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("t47-recipe-paste"), {
      target: { value: JSON.stringify({ kind: "incagen-recipe", version: 1, mappings: { "source-1": "Belge" }, requiredSources: ["source-1"] }) },
    });
    await user.click(screen.getByTestId("t47-restore-recipe"));
    expect(screen.getByTestId("t47-recipe-status")).toHaveTextContent("restored");
  });
});
