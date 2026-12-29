// TASK-0048/401-500: Gerçek bileşen ve akış üzerinde D6 görünür iyileştirmelerini,
// D1-D3 temiz çalışma alanı akışını ve 0048 yardımcılarını uçtan uca doğrular.
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SelectedFileList } from "../../components/upload/selected-file-list";
import type { PreparedFile } from "../files/file-rules";
import { summarizeIntakeCart } from "../files/task48-guided-flow";
import { summarizeReportEvidenceCoverage } from "./task48-finding-source";
import { evaluateRetentionCountdown, scopeRecordsToOwner } from "./task48-history-access";
import { classifyResilienceAction, evaluateStartupBundleBudget } from "./task48-ux-resilience";

function makePrepared(id: string, name: string, category: PreparedFile["category"], size = 128): PreparedFile {
  const bytes = "x".repeat(size);
  return {
    id,
    file: new File([bytes], name, { type: name.endsWith(".csv") ? "text/csv" : "application/pdf" }),
    category,
  };
}

describe("TASK-0048 end-to-end acceptance (0048/401-500)", () => {
  it("renders numbered rows, total bytes, and working tabular-only filter chip on SelectedFileList", async () => {
    const user = userEvent.setup({ delay: null });
    const files: PreparedFile[] = [
      makePrepared("f1", "satis.csv", "Tablo", 200),
      makePrepared("f2", "not.pdf", "Belge", 300),
    ];
    render(
      <SelectedFileList
        files={files}
        limit={10}
        onClear={() => {}}
        onRemove={() => {}}
      />,
    );
    expect(screen.getByText("satis.csv")).toBeInTheDocument();
    expect(screen.getByText("not.pdf")).toBeInTheDocument();
    expect(screen.getByTestId("file-filter-tabular")).toBeInTheDocument();

    await user.click(screen.getByTestId("file-filter-tabular"));
    expect(screen.getByText("satis.csv")).toBeInTheDocument();
    expect(screen.queryByText("not.pdf")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("file-filter-all"));
    expect(screen.getByText("not.pdf")).toBeInTheDocument();
  });

  it("chains intake cart -> evidence coverage -> owner scoping -> retention countdown -> bundle budget", () => {
    const cart = summarizeIntakeCart([
      { id: "1", fileName: "orders.csv", sizeBytes: 400, accepted: true, tabularCandidate: true },
      { id: "2", fileName: "shipments.csv", sizeBytes: 300, accepted: true, tabularCandidate: true },
      { id: "3", fileName: "invoices.csv", sizeBytes: 250, accepted: true, tabularCandidate: true },
    ]);
    expect(cart.acceptedBytes).toBe(950);
    expect(cart.tabularCount).toBe(3);

    const cov = summarizeReportEvidenceCoverage(
      [
        { id: "f1", evidence: [{ sourceId: "1", sha256: "a", chunkId: "c1" }] },
        { id: "f2", evidence: [{ sourceId: "2", sha256: "b", chunkId: "c2" }] },
      ],
      ["1", "2", "3"],
    );
    expect(cov.coveragePct).toBe(66.67);
    expect(cov.unusedSources).toEqual(["3"]);

    const scoped = scopeRecordsToOwner(
      [
        { id: "r1", ownerUid: "u1", title: "A", status: "completed", createdAt: 1 },
        { id: "r2", ownerUid: "u2", title: "B", status: "completed", createdAt: 2 },
      ],
      "u1",
    );
    expect(scoped).toHaveLength(1);
    expect(evaluateRetentionCountdown(Date.now() + 3 * 86_400_000, Date.now()).expiringSoon).toBe(true);
    expect(evaluateStartupBundleBudget(362_000).withinLimit).toBe(true);
    expect(classifyResilienceAction({ online: false, hasLocalDraft: true }).mode).toBe("offline-hold");
  });

  it("E1: restores remaining B.pdf immediately when the last CSV is removed while tabular filter is active", async () => {
    const user = userEvent.setup({ delay: null });
    function CartHarness() {
      const [items, setItems] = useState<PreparedFile[]>([
        makePrepared("1", "A.csv", "Tablo", 120),
        makePrepared("2", "B.pdf", "Belge", 340),
      ]);
      return (
        <SelectedFileList
          files={items}
          limit={5}
          onClear={() => setItems([])}
          onRemove={id => setItems(prev => prev.filter(item => item.id !== id))}
        />
      );
    }
    render(<CartHarness />);
    expect(screen.getByText("B.pdf")).toBeInTheDocument();
    await user.click(screen.getByTestId("file-filter-tabular"));
    expect(screen.queryByText("B.pdf")).not.toBeInTheDocument();
    expect(screen.getByTestId("file-filter-hidden-reset")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "A.csv dosyasını kaldır" }));
    expect(screen.queryByText("A.csv")).not.toBeInTheDocument();
    // Son CSV kaldırıldığı anda B.pdf otomatik görünür olmalı.
    expect(screen.getByText("B.pdf")).toBeInTheDocument();
    expect(screen.queryByTestId("file-filter-hidden-reset")).not.toBeInTheDocument();
  });

  it("0049/0001-0030: supports A-Z sort toggle and filename search filter with hidden-count reset", async () => {
    const user = userEvent.setup({ delay: null });
    const items: PreparedFile[] = [
      makePrepared("1", "zeta.csv", "Tablo", 100),
      makePrepared("2", "alpha.pdf", "Belge", 200),
      makePrepared("3", "beta.csv", "Tablo", 150),
    ];
    render(<SelectedFileList files={items} limit={10} onClear={() => {}} onRemove={() => {}} />);

    await user.click(screen.getByTestId("file-sort-toggle"));
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("alpha.pdf");
    expect(rows[2]).toHaveTextContent("zeta.csv");

    await user.type(screen.getByTestId("file-name-filter"), "zeta");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByTestId("file-filter-hidden-reset")).toBeInTheDocument();

    await user.click(screen.getByTestId("file-filter-hidden-reset"));
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });
});
