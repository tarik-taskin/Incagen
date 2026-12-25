import { fireEvent, render, screen } from "@testing-library/react";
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

describe("ExtendedLocalToolkits (D1 & TASK-0044 real-input contract)", () => {
  it("computes real IQR outliers on actual sample rows and shows unavailable state for unmapped categories", async () => {
    const user = userEvent.setup({ delay: null });
    render(<ExtendedLocalToolkits table={sampleTable} />);

    expect(screen.getByText(/IQR Out: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Önizleme: 5\/5/)).toBeInTheDocument();
    expect(screen.getByText(/Satır: 2–6/)).toBeInTheDocument();
    expect(screen.getByText("Tam kaynak")).toBeInTheDocument();
    expect(screen.getByText(/Ücretli iş: 0/)).toBeInTheDocument();

    const select = screen.getByLabelText("Ek araçlar");
    for (const cat of ["documents", "workflows", "formats", "transforms", "controls"]) {
      await user.selectOptions(select, cat);
      expect(screen.getByText("Gerekli sütunlar bulunamadı")).toBeInTheDocument();
      expect(screen.queryByText(/Pay: 700/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Exp: 100/)).not.toBeInTheDocument();
      expect(screen.queryByText(/DelOK: Evet/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Overload: 30dk/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Dur: 2.25sa/)).not.toBeInTheDocument();
    }
  });

  it("D1 & 0044/001-060 regression: handles 100-row sample watermark, [0,'0',null,'',false], leading-zero ID risk, and formula escaping", async () => {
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

    await user.selectOptions(screen.getByLabelText("Ek araçlar"), "controls");
    expect(screen.getByText("001≠1")).toBeInTheDocument();
    expect(screen.getByText("Tarih sütunu yok")).toBeInTheDocument();

    const input = screen.getByLabelText("Formül");
    fireEvent.change(input, { target: { value: "\t=1+1" } });
    expect(screen.getByText(/ESCAPED: '\s*=1\+1/)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "-42.5" } });
    expect(screen.getByText("RAW: -42.5")).toBeInTheDocument();
  });
});
