import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Wave7ToolsControl } from "./wave7-tools-control";

describe("Wave7ToolsControl (D1 input-driven formula inspector)", () => {
  it("shows no hardcoded join/funnel results and inspects user-entered external formulas without network calls", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Wave7ToolsControl />);

    await user.click(screen.getByText("Birleştirme kilidi, huni ve formül denetimi"));
    expect(screen.queryByText(/many-to-many/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Huni tamamlanma/)).not.toBeInTheDocument();
    expect(screen.getByText("Gerekli sütunlar bulunamadı")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Formül"), { target: { value: "=[dis.xlsx]Sayfa1!A1*1.2" } });
    expect(screen.getByText("Harici bağlantı (çağrılmadı)")).toBeInTheDocument();
    expect(screen.getByText("Sabit değer içeriyor")).toBeInTheDocument();
  });
});
