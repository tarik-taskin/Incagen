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

describe("LocalAnalysisToolkit", () => {
  it("renders cohort retention, structure diff compatibility, and Pearson/Spearman without implying causation", async () => {
    const user = userEvent.setup({ delay: null });
    render(<LocalAnalysisToolkit table={table} />);

    await user.click(screen.getByText("Kohort, yapı farkı ve ilişki inceleme"));
    expect(screen.getByText(/M1 elde tutma: %50/)).toBeInTheDocument();
    expect(screen.getByText(/Yapı uyumlu: Evet/)).toBeInTheDocument();
    expect(screen.getByText(/Pearson: 1 · Spearman: 1/)).toBeInTheDocument();
    expect(screen.getByText("Az gözlem (nedensellik değildir)")).toBeInTheDocument();
    expect(screen.getByText(/Sessiz kırpılma yok/)).toBeInTheDocument();
  });

  it("simulates record limits, flags leading-zero/precision losses, and toggles synthetic OTIF/MRR examples", async () => {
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

    await user.click(screen.getByRole("button", { name: "OTIF ve MRR örneğini göster" }));
    expect(screen.getByText("Sentetik örnek")).toBeInTheDocument();
    expect(screen.getByText(/OTIF: %33/)).toBeInTheDocument();
    expect(screen.getByText(/MRR: 11200/)).toBeInTheDocument();
  });

  it("loads Wave 10 inventory, transfer, order reconciliation, calendar, metric suggestions, and filters lazily", async () => {
    const user = userEvent.setup({ delay: null });
    const mixedTable: AnalysisTable = {
      sourceId: "w10-1",
      fileName: "satis.csv",
      sheet: "",
      columns: ["Bölge", "Tutar"],
      rows: 3,
      sampleRows: [
        { row: 2, values: ["Ege", 100] },
        { row: 3, values: ["Ege", 50] },
        { row: 4, values: ["Marmara", 200] },
      ],
    };
    render(<LocalAnalysisToolkit table={mixedTable} />);

    await user.click(screen.getByText("Kohort, yapı farkı ve ilişki inceleme"));
    const w10Summary = await screen.findByText("Stok, takvim ve filtre araçları");
    await user.click(w10Summary);

    expect(screen.getAllByText(/Ücretli iş: 0/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Ege: 150/)).toBeInTheDocument();
    expect(screen.getByText(/Eksik ay: 2024-03/)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Filtre"), "ege");
    expect(screen.getByText(/Eşleşen satır: 2\/3/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ödeme mutabakatı" }));
    expect(screen.getByText(/W1::A = 93/)).toBeInTheDocument();
    expect(screen.getByText(/T1 = 8/)).toBeInTheDocument();
    expect(screen.getByText(/O1 = 40/)).toBeInTheDocument();
    expect(screen.getByText(/Kapsam dışı: 1/)).toBeInTheDocument();

    const w11Summary = await screen.findByText("Oran, yüzdelik ve stok sayımı");
    await user.click(w11Summary);
    expect(screen.getByText(/P50: 100/)).toBeInTheDocument();
    expect(screen.getByText(/Σ\/Σ: 1/)).toBeInTheDocument();
    expect(screen.getByText(/2B: 3\/3/)).toBeInTheDocument();
    const synthButtons = screen.getAllByRole("button", { name: "Sentetik örnek" });
    await user.click(synthButtons[0]);
    expect(screen.getByText(/SKT≤7g: 4/)).toBeInTheDocument();
    expect(screen.getByText(/Cover: 5g/)).toBeInTheDocument();

    const w12Summary = await screen.findByText("Dağılım, senaryo ve üretim");
    await user.click(w12Summary);
    expect(screen.getByText(/IQR: 75/)).toBeInTheDocument();
    expect(screen.getByText(/Peak3h: 20/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Üretim ve tedarik" }));
    expect(screen.getByText(/BOM C: 6.6/)).toBeInTheDocument();
    expect(screen.getByText(/FPY: %80/)).toBeInTheDocument();
  });
});
