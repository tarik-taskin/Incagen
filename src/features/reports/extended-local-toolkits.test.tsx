import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import ExtendedLocalToolkits from "./extended-local-toolkits";

const sampleTable: AnalysisTable = {
  sourceId: "ext-1",
  fileName: "satis.csv",
  sheet: "Q1",
  columns: ["Grup", "Tutar", "Adet", "Kur"],
  rows: 5,
  sampleRows: [
    { row: 2, values: ["A", 10, 1, "TRY"] },
    { row: 3, values: ["B", 11, 1, "TRY"] },
    { row: 4, values: ["C", 12, 1, "TRY"] },
    { row: 5, values: ["D", 13, 1, "TRY"] },
    { row: 6, values: ["E", 100, 1, "USD"] },
  ],
};

describe("ExtendedLocalToolkits (D1, A3 & TASK-0044 real-input contract)", () => {
  it("wires every live menu option to real computations without dead fallbacks or hardcoded constants", async () => {
    const user = userEvent.setup({ delay: null });
    render(<ExtendedLocalToolkits table={sampleTable} />);

    // outliers
    expect(screen.getByText(/IQR Out: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Önizleme: 5\/5/)).toBeInTheDocument();
    expect(screen.getByText(/Satır: 2–6/)).toBeInTheDocument();
    expect(screen.getByText("Tam kaynak")).toBeInTheDocument();
    expect(screen.getByText(/Ücretli iş: 0/)).toBeInTheDocument();

    const select = screen.getByLabelText("Ek araçlar") as HTMLSelectElement;
    expect(select.options.length).toBe(4);

    // documents: real sum, weighted average, H1->H2 diff, multi-currency totals
    await user.selectOptions(select, "documents");
    expect(screen.queryByText(/Gerekli sütunlar bulunamadı/)).not.toBeInTheDocument();
    expect(screen.getByText(/Tutar: 146\.00/)).toBeInTheDocument();
    expect(screen.getByText(/WAvg: 29\.2/)).toBeInTheDocument();
    expect(screen.getByText(/TRY:46/)).toBeInTheDocument();
    expect(screen.getByText(/USD:100/)).toBeInTheDocument();

    // formats: headers + date check + interactive formula escape
    await user.selectOptions(select, "formats");
    expect(screen.queryByText(/Gerekli sütunlar bulunamadı/)).not.toBeInTheDocument();
    expect(screen.getByText("Tarih sütunu yok")).toBeInTheDocument();
    expect(screen.getByText(/Headers: Q1 \/ Grup/)).toBeInTheDocument();
    const formulaInput = screen.getByLabelText("Formül");
    fireEvent.change(formulaInput, { target: { value: "\t=1+1" } });
    expect(screen.getByText(/ESCAPED: '\s*=1\+1/)).toBeInTheDocument();
    fireEvent.change(formulaInput, { target: { value: "-42.5" } });
    expect(screen.getByText("RAW: -42.5")).toBeInTheDocument();

    // controls: real session note, alias, tiered cost (including A4 incomplete tier), and trial snapshot
    await user.selectOptions(select, "controls");
    expect(screen.queryByText(/Gerekli sütunlar bulunamadı/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Note"), "Kontrol");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Note: 1 saved")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Alias"), "Kaynak-A");
    await user.click(screen.getByRole("button", { name: "Set" }));
    expect(screen.getByText("Alias: Kaynak-A")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Qty"), { target: { value: "12" } });
    expect(screen.getByText("incomplete-tiers (missing: 2)")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Snapshot \(0\)/ }));
    expect(screen.getByRole("button", { name: /Snapshot \(1\)/ })).toBeInTheDocument();
  });

  it("handles 100-row sample watermark, [0,'0',null,'',false], leading-zero ID risk, and explicit missing-column guidance", async () => {
    const user = userEvent.setup({ delay: null });
    const scopedTable: AnalysisTable = {
      sourceId: "t44",
      fileName: "kodlar.csv",
      sheet: "",
      columns: ["Kod", "Tutar"],
      rows: 100,
      sampleRows: [
        { row: 2, values: ["001", 0] },
        { row: 4, values: ["1", "0"] },
        { row: 6, values: ["002", null] },
        { row: 8, values: ["003", ""] },
        { row: 10, values: ["004", false] },
      ],
    };

    render(<ExtendedLocalToolkits table={scopedTable} />);
    expect(screen.getByText("Önizleme (5/100)")).toBeInTheDocument();
    expect(screen.getByText(/Geçerli: 2/)).toBeInTheDocument();
    expect(screen.getByText(/0: 2/)).toBeInTheDocument();
    expect(screen.getByText(/bool: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Boş: 2/)).toBeInTheDocument();
    expect(screen.getByText("Önizleme kapsamıdır; tam tablo toplamı değildir")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Ek araçlar"), "formats");
    expect(screen.getByText("001≠1")).toBeInTheDocument();
    expect(screen.getByText("Tarih sütunu yok")).toBeInTheDocument();

    const textOnly: AnalysisTable = {
      sourceId: "txt",
      fileName: "not.csv",
      sheet: "",
      columns: ["Ad"],
      rows: 1,
      sampleRows: [{ row: 2, values: ["Atlas"] }],
    };
    render(<ExtendedLocalToolkits table={textOnly} />);
    expect(screen.getByText(/Gerekli sütunlar bulunamadı \(numeric\)/)).toBeInTheDocument();
  });
});
