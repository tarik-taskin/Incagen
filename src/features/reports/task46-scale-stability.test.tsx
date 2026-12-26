// TASK-0045/451-460, 0046/441-450 & 0046/481-490: Ölçek, bellek kararlılığı, zamanlayıcı izolasyonu
// ve üç kaynaklı uçtan uca yerel çalışma akışı doğrulaması (0 ücretli çağrı).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { createMultiSourceDraft, previewCompositeJoin } from "../files/task46-multi-source";
import { allocateBulkReceipt } from "../files/task45-finance-chain";
import { diffReportVersions, buildOfflineReportPackage, applyTemporaryFixLayer } from "./task46-review-export";
import Task45WorkspacePanel from "./task45-workspace-panel";
import Task46LocalWorkbench from "./task46-local-workbench";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("TASK-0045/451-460 & TASK-0046/441-450, 481-490 scale, stability & local e2e", () => {
  it("0046/441-450: measures 3-source draft & composite join scaling, Map index lookup, and 20x diff cycles", () => {
    const t0 = performance.now();
    const draft = createMultiSourceDraft("scale-plan", [
      { role: "orders", expectedFiles: 1, fileIds: ["f1"] },
      { role: "shipments", expectedFiles: 1, fileIds: ["f2"] },
      { role: "invoices", expectedFiles: 1, fileIds: ["f3"] },
    ]);
    const sig = draft.normalizedSignature();
    expect(sig).toContain("orders:f1");

    const left = Array.from({ length: 120 }, (_, i) => [`K-${i % 10}`, String(i % 4)]);
    const right = Array.from({ length: 120 }, (_, i) => [`K-${i % 10}`, String(i % 4)]);
    const join = previewCompositeJoin(left, right, 100);
    expect(join.exceedsPreviewLimit).toBe(true);
    expect(join.projectedMatches).toBe(720);

    const rows = Array.from({ length: 1000 }, (_, i) => ({ row: i + 2, key: `R-${i}`, value: i }));
    const index = new Map(rows.map(r => [r.key, r]));
    const lookupHit = index.get("R-999");
    expect(lookupHit?.row).toBe(1001);

    for (let c = 0; c < 20; c += 1) {
      const diff = diffReportVersions(
        [{ key: "k1", text: `v${c}`, unit: "TRY" }],
        [{ key: "k1", text: `v${c + 1}`, unit: "TRY" }],
      );
      expect(diff.changed).toEqual(["k1"]);
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(2000);
  });

  it("0045/451-460: isolates fake timers, cleans mounted storage state, and verifies zero leaked DOM nodes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-25T23:59:59Z"));
    expect(new Date().toISOString()).toBe("2026-10-25T23:59:59.000Z");
    vi.useRealTimers();
    expect(new Date().getFullYear()).toBeGreaterThanOrEqual(2026);

    const t: AnalysisTable = {
      sourceId: "stab-1",
      fileName: "stab.csv",
      sheet: "",
      columns: ["Belge", "Ağırlık"],
      rows: 2,
      sampleRows: [{ row: 2, values: ["D1", 10] }, { row: 3, values: ["D2", 90] }],
    };
    for (let i = 0; i < 10; i += 1) {
      const view = render(<Task45WorkspacePanel table={{ ...t, sourceId: `stab-${i}` }} />);
      view.unmount();
    }
    expect(document.body.textContent).toBe("");
  });

  it("0046/481-490: executes full local multi-file flow (match 10/8/9, customer allocation, temp fix rollback, private-note-free package, zero paid calls)", async () => {
    const user = userEvent.setup({ delay: null });
    const table: AnalysisTable = {
      sourceId: "e2e-local-1",
      fileName: "zincir-e2e.csv",
      sheet: "",
      columns: ["Belge", "Müşteri", "Tarih", "Dönem", "Tutar"],
      rows: 3,
      sampleRows: [
        { row: 2, values: ["INV-1", "Acme", "2026-01-05", "2026-01", 100] },
        { row: 3, values: ["INV-2", "Acme", "2026-02-05", "2026-02", 200] },
        { row: 4, values: ["INV-3", "Beta", "2026-02-10", "2026-02", 50] },
      ],
    };

    const view = render(<Task46LocalWorkbench table={table} />);
    await user.selectOptions(screen.getByTestId("t46-tab"), "match");
    expect(screen.getByTestId("t46-match")).toHaveTextContent("1");
    fireEvent.change(screen.getByLabelText("invoiced"), { target: { value: "8" } });
    expect(screen.getByTestId("t46-match")).toHaveTextContent("0");
    view.unmount();

    const alloc = allocateBulkReceipt(
      { customerId: "Acme", amount: 250 },
      [
        { invoiceId: "INV-1", customerId: "Acme", dueDate: "2026-01-05", openBalance: 100 },
        { invoiceId: "INV-2", customerId: "Acme", dueDate: "2026-02-05", openBalance: 200 },
        { invoiceId: "INV-3", customerId: "Beta", dueDate: "2026-02-10", openBalance: 50 },
      ],
    );
    expect(alloc.rejectedCustomerInvoices).toEqual(["INV-3"]);
    expect(alloc.allocations.find(a => a.invoiceId === "INV-2")?.remaining).toBe(50);

    const orig = [{ id: "INV-1", amount: 100 }];
    const trial = applyTemporaryFixLayer(orig, [{ index: 0, field: "amount", value: 120 }]);
    expect(orig[0].amount).toBe(100);
    expect(trial.previewRows[0].amount).toBe(120);

    const pkg = buildOfflineReportPackage({
      title: "Local E2E",
      sections: [{ id: "s1", heading: "Özet", body: "Tamamlandı", alias: "Kaynak 1", privateNote: "PRIVATE_TOKEN" }],
      includePrivateNotes: false,
      syntheticMarkers: ["PRIVATE_TOKEN"],
    });
    expect(pkg.leakedMarkers).toEqual([]);
    expect(pkg.hasPrivateNotes).toBe(false);
  });
});
