import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { DuplicateAuditControl } from "./duplicate-audit-control";

const table: AnalysisTable = {
  sourceId: "dup-1",
  fileName: "faturalar.csv",
  sheet: "",
  columns: ["FaturaNo", "Tarih", "Tutar"],
  rows: 4,
  sampleRows: [
    { row: 2, values: ["F-1", "2026-01-01", 100] },
    { row: 3, values: ["F-1", "2026-01-02", 150] },
    { row: 4, values: ["F-2", "2026-01-03", 50] },
    { row: 5, values: ["", "2026-01-04", 20] },
  ],
};

describe("DuplicateAuditControl (0041/101-110)", () => {
  it("computes duplicate groups, empty keys, sum before/after, and restores original sum when toggled off", async () => {
    const user = userEvent.setup({ delay: null });
    render(<DuplicateAuditControl table={table} />);

    await user.selectOptions(screen.getByLabelText("Tutar sütunu"), "2");
    expect(screen.getByText(/Yinelenen grup: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Boş anahtar: 1/)).toBeInTheDocument();
    expect(screen.getByText(/Toplam \(önce \/ sonra\): 320 \/ 170/)).toBeInTheDocument();

    // Kural kapatılınca özgün toplam geri gelir.
    await user.click(screen.getByLabelText("Kayıt tekrarı kontrolü"));
    expect(screen.getByText(/Toplam \(önce \/ sonra\): 320 \/ 320/)).toBeInTheDocument();
  });
});
