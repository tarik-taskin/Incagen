import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Report } from "../../functions/src/contracts";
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
});
