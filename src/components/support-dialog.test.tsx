import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { SupportDialog } from "./support-dialog";
import { languages, setLocale, t } from "../i18n/runtime";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});

afterEach(() => {
  setLocale("tr");
});

describe("SupportDialog", () => {
  it("beş dilde belge türü yardım yanıtında TSV biçimini de desteklenen tablo kapsamıyla açıklar", async () => {
    const user = userEvent.setup();
    for (const { code } of languages) {
      setLocale(code);
      const { unmount } = render(
        <MemoryRouter>
          <SupportDialog open onClose={() => {}} />
        </MemoryRouter>,
      );
      const question = screen.getByText(t("Hangi belge türlerini birlikte kullanabilirim?"));
      await user.click(question);
      const details = question.closest("details");
      expect(details).toHaveAttribute("open");
      expect(details?.textContent).toMatch(/TSV/);
      expect(details?.textContent).toMatch(/CSV/);
      unmount();
    }
  });

  it("Tanı bilgisini kopyalarken yalnızca PII içermeyen kategori, sürüm ve zaman bilgisini panoya yazar", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const origClipboard = navigator.clipboard;
    vi.stubEnv("VITE_SUPPORT_EMAIL", "support@example.test");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    window.history.pushState({}, "", "/app/analyses/secret-analysis-999?tab=private");
    try {
      render(
        <MemoryRouter>
          <SupportDialog open onClose={() => {}} />
        </MemoryRouter>,
      );
      await user.click(screen.getByRole("button", { name: "Bize yazın" }));
      await user.type(screen.getByLabelText("E-posta"), "hidden-user@example.com");
      await user.type(screen.getByLabelText("Mesajınız"), "Gizli rapor satiri 1234 TRY");
      await user.click(screen.getByRole("button", { name: "Tanı bilgisini kopyala" }));

      expect(writeText).toHaveBeenCalledOnce();
      const copied = writeText.mock.calls[0][0] as string;
      const parsed = JSON.parse(copied) as Record<string, string>;
      expect(parsed.product).toBe("incagen-web");
      expect(parsed.buildVersion).toBe("bilinmiyor");
      expect(parsed.category).toBe("question");
      expect(parsed.route).toBe("analysis-detail");
      expect(typeof parsed.timestamp).toBe("string");
      expect(copied).not.toContain("hidden-user@example.com");
      expect(copied).not.toContain("Gizli rapor satiri");
      expect(copied).not.toContain("secret-analysis-999");
      expect(screen.getByRole("button", { name: "Tanı bilgisi kopyalandı" })).toBeVisible();
    } finally {
      vi.unstubAllEnvs();
      window.history.pushState({}, "", "/");
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: origClipboard });
    }
  });
});
