import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import LocalAnalysisToolkit from "./local-analysis-toolkit";

const table: AnalysisTable = {
  sourceId: "w8-1",
  fileName: "iliski.csv",
  sheet: "",
  columns: ["X", "Y"],
  rows: 4,
  sampleRows: [
    { row: 2, values: [1, 10] },
    { row: 3, values: [2, 20] },
    { row: 4, values: [3, 30] },
    { row: 5, values: [4, 40] },
  ],
};

describe("LocalAnalysisToolkit (D1-D2 strict provenance)", () => {
  it("renders real preview scope and correlation without hardcoded cohort or schema demos", async () => {
    const user = userEvent.setup({ delay: null });
    render(<LocalAnalysisToolkit table={table} />);

    await user.click(screen.getByText("Kohort, yapı farkı ve ilişki inceleme"));
    expect(screen.getByText(/Önizleme: 4\/4/)).toBeInTheDocument();
    expect(screen.getByText(/Pearson: 1 · Spearman: 1/)).toBeInTheDocument();
    expect(screen.getByText("Az gözlem (nedensellik değildir)")).toBeInTheDocument();
    expect(screen.getByText(/Sessiz kırpılma yok/)).toBeInTheDocument();
    expect(screen.queryByText(/M1 elde tutma/)).not.toBeInTheDocument();
  });

  it("simulates record limits and flags leading-zero/precision losses without synthetic OTIF/MRR outputs", async () => {
    const user = userEvent.setup({ delay: null });
    const lossyTable: AnalysisTable = {
      sourceId: "w9-1",
      fileName: "kodlar.csv",
      sheet: "",
      columns: ["Kod", "Oran"],
      rows: 20,
      sampleRows: [
        { row: 2, values: ["00123", "1.234"] },
        { row: 3, values: ["00456", "2.567"] },
      ],
    };
    render(<LocalAnalysisToolkit table={lossyTable} />);

    await user.click(screen.getByText("Kohort, yapı farkı ve ilişki inceleme"));
    expect(screen.getByText(/Baş sıfır kaybı: 2/)).toBeInTheDocument();
    expect(screen.getByText(/Kesir kaybı: 2/)).toBeInTheDocument();
    expect(screen.getByText("Ayrı onay gerekir")).toBeInTheDocument();

    const limitInput = screen.getByLabelText("Kayıt sınırı");
    await user.clear(limitInput);
    await user.type(limitInput, "10");
    expect(screen.getByText(/Kapsam dışı: 10 \(%50\)/)).toBeInTheDocument();
    expect(screen.getByText(/Aralık: R2–R11/)).toBeInTheDocument();
    expect(screen.queryByText(/OTIF/)).not.toBeInTheDocument();
  });

  it("D2 regression: treats [0, null, ''] as 1 valid row, preserves physical rows 2/6/10, and never fabricates dates or 1000 base", async () => {
    const user = userEvent.setup({ delay: null });
    const sparseTable: AnalysisTable = {
      sourceId: "d2-1",
      fileName: "seyrek.csv",
      sheet: "",
      columns: ["Tutar"],
      rows: 200,
      sampleRows: [
        { row: 2, values: [0] },
        { row: 6, values: [null] },
        { row: 10, values: [""] },
      ],
    };
    render(<LocalAnalysisToolkit table={sparseTable} />);

    await user.click(screen.getByText("Kohort, yapı farkı ve ilişki inceleme"));
    const w10Summary = await screen.findByText("Stok, takvim ve filtre araçları");
    await user.click(w10Summary);
    expect(screen.getAllByText("Tarih sütunu yok").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Eksik ay: 2024-03/)).not.toBeInTheDocument();

    const w11Summary = await screen.findByText("Oran, yüzdelik ve stok sayımı");
    await user.click(w11Summary);
    expect(screen.queryByText(/YTD:/)).not.toBeInTheDocument();

    const w12Summary = await screen.findByText("Dağılım, senaryo ve üretim");
    await user.click(w12Summary);
    expect(screen.getByText(/Σ: 0 \(1\)/)).toBeInTheDocument();
    expect(screen.getAllByText(/Satır: 2–2/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Pozitif taban olmadığı için yüzde senaryosu kapalı")).toBeInTheDocument();
    expect(screen.queryByText(/Peak3h/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ΔRef/)).not.toBeInTheDocument();
    expect(screen.queryByText(/1100/)).not.toBeInTheDocument();
  });

  it("D2 positive: derives real calendar, rolling YTD, and positive scenario from real date + numeric rows", async () => {
    const user = userEvent.setup({ delay: null });
    const datedTable: AnalysisTable = {
      sourceId: "d2-2",
      fileName: "gunluk.csv",
      sheet: "",
      columns: ["Tarih", "Gelir"],
      rows: 3,
      sampleRows: [
        { row: 2, values: ["2025-01-01", 10] },
        { row: 3, values: ["2025-01-02", 20] },
        { row: 4, values: ["2025-03-01", 30] },
      ],
    };
    render(<LocalAnalysisToolkit table={datedTable} />);

    await user.click(screen.getByText("Kohort, yapı farkı ve ilişki inceleme"));
    await user.click(await screen.findByText("Stok, takvim ve filtre araçları"));
    expect(screen.getByText(/Eksik ay: 2025-02/)).toBeInTheDocument();

    await user.click(await screen.findByText("Oran, yüzdelik ve stok sayımı"));
    expect(screen.getByText(/YTD: 60/)).toBeInTheDocument();

    await user.click(await screen.findByText("Dağılım, senaryo ve üretim"));
    expect(screen.getByText(/Σ: 60 \(3\)/)).toBeInTheDocument();
    expect(screen.getByText(/Senaryo: 66 \(\+6\)/)).toBeInTheDocument();
  });
});
