import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Report } from "../../functions/src/contracts";
import { setLocale } from "../i18n/runtime";
import { PreparedDocuments } from "./prepared-documents";

const downloadBlobMock = vi.hoisted(() => vi.fn());
vi.mock("../features/reports/download-blob", () => ({ downloadBlob: downloadBlobMock }));

const MULTI_REPORT: Report = {
  version: 3,
  fileCount: 2,
  totalBytes: 3072,
  totalChunks: 4,
  totalCharacters: 950,
  sources: [
    {
      id: "s1",
      name: "satis-2025.csv",
      size: 1024,
      declaredContentType: "text/csv",
      detectedMime: "text/csv",
      sha256: "1".repeat(64),
      category: "Tablo",
      chunkCount: 2,
      characterCount: 600,
      warnings: [],
      metadata: {},
    },
    {
      id: "s2",
      name: "yonetim-notu.pdf",
      size: 2048,
      declaredContentType: "application/pdf",
      detectedMime: "application/pdf",
      sha256: "2".repeat(64),
      category: "Belge",
      chunkCount: 2,
      characterCount: 350,
      warnings: ["Bazı sayfalarda metin katmanı bulunamadı."],
      metadata: { pages: 3 },
    },
  ],
};

describe("PreparedDocuments", () => {
  it("çoklu belgede kategori filtresi, ad araması ve yerel Markdown özet indirme sunar", async () => {
    downloadBlobMock.mockClear();
    const user = userEvent.setup();
    render(<PreparedDocuments report={MULTI_REPORT} title="Q4 Dosyası" business="Atlas" objective="Kapsamı doğrula." />);

    const list = screen.getByRole("list", { name: "Hazırlanan belgeler" });
    expect(within(list).getByText("satis-2025.csv")).toBeVisible();
    expect(within(list).getByText("yonetim-notu.pdf")).toBeVisible();
    expect(screen.getByText("1 okuma notu incelenebilir")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Tablo" }));
    expect(within(list).getByText("satis-2025.csv")).toBeVisible();
    expect(within(list).queryByText("yonetim-notu.pdf")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Tümü/ }));
    await user.type(screen.getByRole("searchbox", { name: "Hazırlanan belgelerde ara" }), "yonetim");
    expect(within(list).getByText("yonetim-notu.pdf")).toBeVisible();
    expect(within(list).queryByText("satis-2025.csv")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Özeti indir (.md)" }));
    expect(downloadBlobMock).toHaveBeenCalledWith(expect.objectContaining({ type: "text/markdown;charset=utf-8" }), "incagen-prepared-summary.md");
  });

  it("Unicode dosya adlarını bulur ve dil değişiminde aynı sorguyu yeniden değerlendirir", async () => {
    const user = userEvent.setup();
    const report = { ...MULTI_REPORT, sources: [{ ...MULTI_REPORT.sources[0], name: "ISIK-cafe\u0301.csv" }, MULTI_REPORT.sources[1]] };
    render(<PreparedDocuments report={report} />);
    const search = screen.getByRole("searchbox");
    const list = screen.getByRole("list", { name: "Hazırlanan belgeler" });
    await user.type(search, "café");
    expect(within(list).getByText("ISIK-cafe\u0301.csv")).toBeVisible();
    await user.clear(search);
    await user.type(search, "isik");
    expect(within(list).queryByText("ISIK-cafe\u0301.csv")).not.toBeInTheDocument();
    try {
      act(() => setLocale("en"));
      expect(within(list).getByText("ISIK-cafe\u0301.csv")).toBeVisible();
    } finally {
      act(() => setLocale("tr"));
    }
  });

  it("bekleyen panoyu tekilleştirir ve sonraki indirme mesajını korur", async () => {
    const user = userEvent.setup();
    let finishCopy!: () => void;
    const copy = vi.spyOn(navigator.clipboard, "writeText")
      .mockImplementationOnce(() => new Promise(resolve => { finishCopy = resolve; }));
    render(<PreparedDocuments report={MULTI_REPORT} />);
    const copyButton = screen.getByRole("button", { name: "Özeti kopyala" });
    await user.click(copyButton);
    expect(copyButton).toBeDisabled();
    await user.click(copyButton);
    expect(copy).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Özeti indir (.md)" }));
    await act(async () => finishCopy());
    expect(copyButton).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Hazırlık özeti indirildi.");
    copy.mockRestore();
  });
});
