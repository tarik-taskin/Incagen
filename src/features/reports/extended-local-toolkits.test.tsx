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

describe("ExtendedLocalToolkits (D1 real-input contract)", () => {
  it("computes real IQR outliers on actual sample rows and shows unavailable state for unmapped categories", async () => {
    const user = userEvent.setup({ delay: null });
    render(<ExtendedLocalToolkits table={sampleTable} />);

    expect(screen.getByText(/IQR Out: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Önizleme: 5\/5/)).toBeInTheDocument();
    expect(screen.getByText(/Satır: 2–6/)).toBeInTheDocument();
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

  it("D1 regression: handles 200-row table with physical rows 2, 6, 10 for positive, zero/null/empty, and negative inputs", async () => {
    const user = userEvent.setup({ delay: null });
    const makeTable = (vals: Array<string | number | boolean | null>): AnalysisTable => ({
      sourceId: "d1",
      fileName: "tutar.csv",
      sheet: "",
      columns: ["Tutar"],
      rows: 200,
      sampleRows: [
        { row: 2, values: [vals[0]] },
        { row: 6, values: [vals[1]] },
        { row: 10, values: [vals[2]] },
      ],
    });

    const { rerender } = render(<ExtendedLocalToolkits table={makeTable([10, 20, 30])} />);
    expect(screen.getByText(/Önizleme: 3\/200/)).toBeInTheDocument();
    expect(screen.getByText(/Satır: 2–10/)).toBeInTheDocument();
    expect(screen.getByText(/Geçerli: 3/)).toBeInTheDocument();
    expect(screen.getByText("Önizleme kapsamıdır; tam tablo toplamı değildir")).toBeInTheDocument();

    rerender(<ExtendedLocalToolkits table={makeTable([0, null, ""])} />);
    expect(screen.getByText(/Geçerli: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Boş: 2/)).toBeInTheDocument();
    expect(screen.getByText(/Top3: —/)).toBeInTheDocument();

    rerender(<ExtendedLocalToolkits table={makeTable([-60, -10, -5])} />);
    expect(screen.getByText(/Geçerli: 3/)).toBeInTheDocument();
    expect(screen.getByText(/Top3: —/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Ek araçlar"), "controls");
    expect(screen.queryByText(/Pay: 700/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Exp: 100/)).not.toBeInTheDocument();
    expect(screen.getByText("Gerekli sütunlar bulunamadı")).toBeInTheDocument();
  });
});
