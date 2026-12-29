// TASK-0049/1201-1500 (Paket 41-50): E1-E3 gerileme koruması, A/B sentetik gerçek bileşen kabulü
// ve çapraz modül doğrulama paketi.
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SelectedFileList } from "../../components/upload/selected-file-list";
import type { PreparedFile } from "../files/file-rules";
import { computeFilteredCartView, evaluateMeasureColumn } from "../files/task49-intake-prep";
import { buildReadableReportSummary, detectMonthlyGaps } from "./task49-report-archive";
import { aggregateExplicitColumn, reconcileRefreshedSource } from "./task49-local-workbench-ops";

function mkFile(id: string, name: string, category: PreparedFile["category"], size: number): PreparedFile {
  return {
    id,
    file: new File(["x".repeat(size)], name, { type: name.endsWith(".csv") ? "text/csv" : "application/pdf" }),
    category,
  };
}

describe("TASK-0049 cross-module acceptance (1201-1500)", () => {
  it("E1 (A case): removing both CSVs leaves all 3 PDFs visible in SelectedFileList", async () => {
    const user = userEvent.setup({ delay: null });
    function Harness() {
      const [files, setFiles] = useState<PreparedFile[]>([
        mkFile("1", "a.csv", "Tablo", 100),
        mkFile("2", "b.csv", "Tablo", 100),
        mkFile("3", "p1.pdf", "Belge", 50),
        mkFile("4", "p2.pdf", "Belge", 50),
        mkFile("5", "p3.pdf", "Belge", 50),
      ]);
      return <SelectedFileList files={files} limit={10} onClear={() => setFiles([])} onRemove={id => setFiles(p => p.filter(x => x.id !== id))} />;
    }
    render(<Harness />);
    await user.click(screen.getByTestId("file-filter-tabular"));
    expect(screen.queryByText("p1.pdf")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "a.csv dosyasını kaldır" }));
    expect(screen.queryByText("p1.pdf")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "b.csv dosyasını kaldır" }));
    expect(screen.getByText("p1.pdf")).toBeInTheDocument();
    expect(screen.getByText("p2.pdf")).toBeInTheDocument();
    expect(screen.getByText("p3.pdf")).toBeInTheDocument();
  });

  it("chains intake prep -> explicit measure -> gap audit -> readable summary -> refresh check", () => {
    const cart = computeFilteredCartView(
      [{ id: "1", fileName: "satis.csv", sizeBytes: 120, ext: "csv", category: "Tablo", accepted: true, tabularCandidate: true }],
      { tab: "tabular" },
    );
    expect(cart.effectiveTab).toBe("all");

    const col = evaluateMeasureColumn([0, null, 25], "Tutar");
    expect(col.total).toBe(25);
    expect(col.zeroCount).toBe(1);

    const exp = aggregateExplicitColumn([{ row: 2, cells: [1001, null] }, { row: 3, cells: [1002, 25] }], 1, ["Belge", "Tutar"]);
    expect(exp.sum).toBe(25);

    const gaps = detectMonthlyGaps([{ period: "2026-01", value: 25 }, { period: "2026-03", value: 90 }]);
    expect(gaps.missingPeriods).toEqual(["2026-02"]);

    const summary = buildReadableReportSummary({
      title: "Kabul",
      metrics: [{ id: "m1", label: "Net", value: exp.sum, unit: "TRY", sourceId: "1" }],
      findingCount: 1,
      sourceCount: 1,
    });
    expect(summary.highlights).toEqual(["Net: 25 TRY"]);

    expect(reconcileRefreshedSource({ previousSignature: "a", nextSignature: "b", pendingEditCount: 0 }).action).toBe("auto-refresh");
  });
});
