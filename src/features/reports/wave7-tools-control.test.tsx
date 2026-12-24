import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Wave7ToolsControl } from "./wave7-tools-control";

describe("Wave7ToolsControl", () => {
  it("shows many-to-many join lock, funnel completion rate, and external formula warning without network calls", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Wave7ToolsControl />);

    await user.click(screen.getByText("Birleştirme kilidi, huni ve formül denetimi"));
    expect(screen.getByText(/İlişki türü: many-to-many/)).toBeInTheDocument();
    expect(screen.getByText("Toplam kilitli")).toBeInTheDocument();
    expect(screen.getByText(/Huni tamamlanma: %50/)).toBeInTheDocument();
    expect(screen.getByText("Harici bağlantı (çağrılmadı)")).toBeInTheDocument();
    expect(screen.getByText("Sabit değer içeriyor")).toBeInTheDocument();
  });
});
