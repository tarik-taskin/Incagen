import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SalesBridgeControl } from "./sales-bridge-control";

describe("SalesBridgeControl (0042/001-010)", () => {
  it("reconciles default 10x20 -> 12x25 and updates dynamically when quantity changes", async () => {
    const user = userEvent.setup({ delay: null });
    render(<SalesBridgeControl />);

    await user.click(screen.getByText("Satış köprüsü (hacim / fiyat etkisi)"));
    expect(screen.getByText(/Başlangıç cirosu: 200/)).toBeInTheDocument();
    expect(screen.getByText(/Bitiş cirosu: 300/)).toBeInTheDocument();
    expect(screen.getByText(/Hacim etkisi: 40/)).toBeInTheDocument();
    expect(screen.getByText(/Fiyat etkisi: 60/)).toBeInTheDocument();
    expect(screen.getByText(/Toplam fark: 100/)).toBeInTheDocument();
    expect(screen.getByText("Mutabakat sağlandı")).toBeInTheDocument();

    const endQty = screen.getByLabelText("Yeni adet");
    await user.clear(endQty);
    await user.type(endQty, "0");
    expect(screen.getByText(/Bitiş cirosu: 0/)).toBeInTheDocument();
    expect(screen.getByText(/Toplam fark: -200/)).toBeInTheDocument();
    expect(screen.getByText("Mutabakat sağlandı")).toBeInTheDocument();
  });
});
