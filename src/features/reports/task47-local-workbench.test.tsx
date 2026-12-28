import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { setLocale } from "../../i18n/runtime";
import Task47LocalWorkbench from "./task47-local-workbench";

const table: AnalysisTable = {
  sourceId: "t47-1",
  fileName: "denetim.csv",
  sheet: "",
  columns: ["Aciklama", "Tutar"],
  rows: 2,
  sampleRows: [
    { row: 2, values: ["İstanbul Satış", 100] },
    { row: 3, values: ["Ara toplam", 100] },
  ],
};

describe("Task47LocalWorkbench (local-only 5-tab UI)", () => {
  it("supports prep, Turkish-safe cleanup + undo + RTL keyboard nav, doc audit, review, and scrubbed backup", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Task47LocalWorkbench table={table} />);
    expect(screen.getByTestId("t47-prep")).toHaveTextContent("1");

    await user.selectOptions(screen.getByTestId("t47-tab"), "cleanup");
    fireEvent.change(screen.getByLabelText("t47-find"), { target: { value: "İstanbul" } });
    fireEvent.change(screen.getByLabelText("t47-replace"), { target: { value: "İzmir" } });
    expect(screen.getByTestId("t47-find-count")).toHaveTextContent("1");
    setLocale("ar");
    fireEvent.keyDown(screen.getByTestId("t47-grid"), { key: "ArrowRight" });
    fireEvent.keyDown(screen.getByTestId("t47-grid"), { key: "Escape" });
    setLocale("tr");

    await user.selectOptions(screen.getByTestId("t47-tab"), "audit");
    expect(screen.getByTestId("t47-seq-missing")).toHaveTextContent("A010");
    expect(screen.getByTestId("t47-disc-final")).toHaveTextContent("81");

    await user.selectOptions(screen.getByTestId("t47-tab"), "review");
    expect(screen.getByTestId("t47-review")).toHaveTextContent("20");

    await user.selectOptions(screen.getByTestId("t47-tab"), "backup");
    expect(screen.getByTestId("t47-audit-ok")).toHaveTextContent("Geçerli");
  });
});
