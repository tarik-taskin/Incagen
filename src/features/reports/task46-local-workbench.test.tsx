import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import Task46LocalWorkbench from "./task46-local-workbench";

const downloadSpy = vi.fn();
vi.mock("./download-blob", () => ({
  downloadBlob: (...args: unknown[]) => downloadSpy(...args),
}));

beforeEach(() => {
  downloadSpy.mockReset();
});

describe("Task46LocalWorkbench (C1-C3 local-only interactive UI)", () => {
  it("C1: produces distinct outputs for [10, 90] vs [null, -500] and never self-compares coverage", () => {
    const tPos: AnalysisTable = {
      sourceId: "s-pos",
      fileName: "pos.csv",
      sheet: "",
      columns: ["Tarih", "Tutar"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["2026-01-01", 10] },
        { row: 3, values: ["2026-01-02", 90] },
      ],
    };
    const tNeg: AnalysisTable = {
      sourceId: "s-neg",
      fileName: "neg.csv",
      sheet: "",
      columns: ["Tarih", "Tutar"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["2026-01-01", null] },
        { row: 3, values: ["2026-01-02", -500] },
      ],
    };

    const { unmount } = render(<Task46LocalWorkbench table={tPos} />);
    expect(screen.getByTestId("t46-missing-roles")).toHaveTextContent("2");
    expect(screen.getByTestId("t46-coverage")).toHaveTextContent("—");
    const posStats = screen.getByTestId("t46-orders-stats").textContent;
    expect(posStats).toContain("100");
    unmount();

    render(<Task46LocalWorkbench table={tNeg} />);
    expect(screen.getByTestId("t46-missing-roles")).toHaveTextContent("2");
    expect(screen.getByTestId("t46-coverage")).toHaveTextContent("—");
    const negStats = screen.getByTestId("t46-orders-stats").textContent;
    expect(negStats).toContain("-500");
    expect(negStats).not.toEqual(posStats);
  });

  it("C1: computes bidirectional 50% coverage for A,B vs B,C, real 10/8/9 -> 1 and 10/8/8 -> 0, and clears on removal", async () => {
    const user = userEvent.setup({ delay: null });
    const orders: AnalysisTable = {
      sourceId: "ord",
      fileName: "orders.csv",
      sheet: "",
      columns: ["Kod", "Adet"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["A", 4] },
        { row: 3, values: ["B", 6] },
      ],
    };
    const shipments: AnalysisTable = {
      sourceId: "shp",
      fileName: "shipments.csv",
      sheet: "",
      columns: ["Kod", "Adet"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["B", 5] },
        { row: 3, values: ["C", 3] },
      ],
    };
    const invoicesNine: AnalysisTable = {
      sourceId: "inv9",
      fileName: "invoices9.csv",
      sheet: "",
      columns: ["Kod", "Adet"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["B", 5] },
        { row: 3, values: ["C", 4] },
      ],
    };
    const invoicesEight: AnalysisTable = {
      sourceId: "inv8",
      fileName: "invoices8.csv",
      sheet: "",
      columns: ["Kod", "Adet"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["B", 4] },
        { row: 3, values: ["C", 4] },
      ],
    };

    const pool = [orders, shipments, invoicesNine, invoicesEight];
    render(<Task46LocalWorkbench table={orders} tables={pool} />);

    // A,B vs B,C -> 50% / 50% ve eksik anahtarlar A / C
    await user.selectOptions(screen.getByLabelText("role-shipments-table"), JSON.stringify(["shp", ""]));
    expect(screen.getByTestId("t46-coverage")).toHaveTextContent("50% / 50%");
    expect(screen.getByTestId("t46-unmatched-keys")).toHaveTextContent("[A] / [C]");

    // Gerçek üçlü mutabakat: 10 / 8 / 9 -> fark 1; faturayı 8 yapınca 0
    await user.selectOptions(screen.getByTestId("t46-tab"), "match");
    await user.selectOptions(screen.getByLabelText("role-invoices-table"), JSON.stringify(["inv9", ""]));
    expect(screen.getByTestId("t46-threeway-diff")).toHaveTextContent("1");

    await user.selectOptions(screen.getByLabelText("role-invoices-table"), JSON.stringify(["inv8", ""]));
    expect(screen.getByTestId("t46-threeway-diff")).toHaveTextContent("0");

    // Kaynak kaldırılınca eski sonuç temizlenir
    await user.click(screen.getByLabelText("clear-invoices"));
    expect(screen.getByTestId("t46-threeway-diff")).toHaveTextContent("—");
  });

  it("C2: uses real date and numeric columns with calendar (20) vs transaction (120) rolling mode", async () => {
    const user = userEvent.setup({ delay: null });
    const timeTable: AnalysisTable = {
      sourceId: "t-roll",
      fileName: "time.csv",
      sheet: "",
      columns: ["Tarih", "Tutar"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["2026-01-01", 100] },
        { row: 3, values: ["2026-01-31", 20] },
      ],
    };

    render(<Task46LocalWorkbench table={timeTable} />);
    await user.selectOptions(screen.getByTestId("t46-tab"), "time");
    expect(screen.getByTestId("t46-time-sum")).toHaveTextContent("20");
    expect(screen.getByTestId("t46-time-result")).toHaveTextContent("calendar");
    expect(screen.getByTestId("t46-time-result")).toHaveTextContent("2026-01-31..2026-01-31");

    await user.selectOptions(screen.getByLabelText("time-mode"), "transaction");
    expect(screen.getByTestId("t46-time-sum")).toHaveTextContent("120");
    expect(screen.getByTestId("t46-time-result")).toHaveTextContent("transaction");
  });

  it("C3: scrubs SYNTH_PRIVATE.csv from every field in the downloaded JSON and reports exact file count 1", async () => {
    const user = userEvent.setup({ delay: null });
    const privateTable: AnalysisTable = {
      sourceId: "priv-1",
      fileName: "SYNTH_PRIVATE.csv",
      sheet: "",
      columns: ["Tarih", "Tutar"],
      rows: 2,
      sampleRows: [
        { row: 2, values: ["2026-01-01", 100] },
        { row: 3, values: ["2026-01-02", 50] },
      ],
    };

    render(<Task46LocalWorkbench table={privateTable} />);
    await user.selectOptions(screen.getByTestId("t46-tab"), "export");
    expect(screen.getByTestId("t46-export-count")).toHaveTextContent("1");
    expect(screen.getByRole("checkbox")).toHaveAccessibleName(/Okuma notları/);

    fireEvent.click(screen.getByRole("button", { name: "İndir" }));
    expect(downloadSpy).toHaveBeenCalledTimes(1);
    const [blob, fileName] = downloadSpy.mock.calls[0] as [Blob, string];
    expect(fileName).toBe("offline-report.json");
    const text = await blob.text();
    expect(text).not.toContain("SYNTH_PRIVATE.csv");
    const parsed = JSON.parse(text) as { title: string; toc: string[]; fileCount: number; sections: Array<{ heading: string; body: string }> };
    expect(parsed.fileCount).toBe(1);
    expect(JSON.stringify(parsed)).not.toContain("SYNTH_PRIVATE.csv");
  });
});
