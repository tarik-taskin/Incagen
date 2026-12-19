import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Report } from "../../functions/src/contracts";
import { setLocale } from "../i18n/runtime";
import { PreparedDocuments } from "./prepared-documents";
import { getFailureGuidance, TABULAR_PREPARATION_HINTS } from "../features/reports/preparation-status";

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
  it("hazırlığın boyutunu ve uyarılarını gösterir, belgeleri arama ve kategoriyle filtreler", async () => {
    const user = userEvent.setup();
    render(<PreparedDocuments report={MULTI_REPORT} />);

    const list = screen.getByRole("list", { name: "Hazırlanan belgeler" });
    expect(within(list).getByText("satis-2025.csv")).toBeVisible();
    expect(within(list).getByText("yonetim-notu.pdf")).toBeVisible();
    expect(screen.getByText("1 okuma notu incelenebilir")).toBeVisible();
    expect(screen.getByText("Toplam kaynak boyutu")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Özeti indir (.md)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Özeti kopyala" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tablo" }));
    expect(within(list).getByText("satis-2025.csv")).toBeVisible();
    expect(within(list).queryByText("yonetim-notu.pdf")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Tümü/ }));
    await user.type(screen.getByRole("searchbox", { name: "Hazırlanan belgelerde ara" }), "yonetim");
    expect(within(list).getByText("yonetim-notu.pdf")).toBeVisible();
    expect(within(list).queryByText("satis-2025.csv")).not.toBeInTheDocument();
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

  it("tek görselde OCR ve görsel yorum kapsamını açık gösterir", () => {
    const imageReport: Report = {
      version: 3,
      fileCount: 1,
      totalBytes: 4096,
      totalChunks: 1,
      totalCharacters: 0,
      sources: [{
        id: "img-1",
        name: "fatura-tarama.png",
        size: 4096,
        declaredContentType: "image/png",
        detectedMime: "image/png",
        sha256: "3".repeat(64),
        category: "Görsel",
        chunkCount: 1,
        characterCount: 0,
        warnings: [],
        metadata: { width: 1200, height: 800 },
      }],
    };
    render(<PreparedDocuments report={imageReport} />);
    expect(screen.getByText("Dosya bilgileri ve boyutlar hazır. OCR ve görsel yorum henüz etkin değil.")).toBeVisible();
    expect(screen.getByText("Görsel bilgileri hazır · OCR ve görsel yorum sonraki aşamada")).toBeVisible();
    expect(screen.getByText("1.200×800px")).toBeVisible();
  });

  it("metin katmanı olan ve olmayan belgeleri ayrı kaynak satırlarında tutarlı durumla gösterir", () => {
    const mixedReport: Report = {
      version: 3,
      fileCount: 3,
      totalBytes: 9000,
      totalChunks: 4,
      totalCharacters: 500,
      sources: [
        {
          id: "doc-readable",
          name: "okunabilir.pdf",
          size: 3000,
          declaredContentType: "application/pdf",
          detectedMime: "application/pdf",
          sha256: "4".repeat(64),
          category: "Belge",
          chunkCount: 2,
          characterCount: 500,
          warnings: [],
          metadata: { pages: 2 },
        },
        {
          id: "doc-scan",
          name: "taranmis.pdf",
          size: 4000,
          declaredContentType: "application/pdf",
          detectedMime: "application/pdf",
          sha256: "5".repeat(64),
          category: "Belge",
          chunkCount: 1,
          characterCount: 0,
          warnings: ["PDF metin katmanı içermiyor; sonraki AI/OCR aşamasında görsel olarak işlenecek."],
          metadata: { pages: 1 },
        },
        {
          id: "doc-img",
          name: "ekran.png",
          size: 2000,
          declaredContentType: "image/png",
          detectedMime: "image/png",
          sha256: "6".repeat(64),
          category: "Görsel",
          chunkCount: 1,
          characterCount: 0,
          warnings: [],
          metadata: { width: 640, height: 480 },
        },
      ],
    };
    render(<PreparedDocuments report={mixedReport} />);
    expect(screen.getByText("Bazı belgelerde okuma notu veya görsel kapsamı var. Her belgenin okuma durumu aşağıda yer alır.")).toBeVisible();
    const list = screen.getByRole("list", { name: "Hazırlanan belgeler" });
    const items = within(list).getAllByRole("listitem");
    const readableRow = items.find(item => item.textContent?.includes("okunabilir.pdf"))!;
    const scanRow = items.find(item => item.textContent?.includes("taranmis.pdf"))!;
    const imgRow = items.find(item => item.textContent?.includes("ekran.png"))!;
    expect(within(readableRow).getByText("Metin katmanı okundu")).toBeVisible();
    expect(within(scanRow).getByText("Metin katmanı bulunamadı · OCR gerekli")).toBeVisible();
    expect(within(scanRow).getByText("PDF metin katmanı içermiyor; sonraki AI/OCR aşamasında görsel olarak işlenecek.")).toBeVisible();
    expect(within(imgRow).getByText("Görsel bilgileri hazır · OCR ve görsel yorum sonraki aşamada")).toBeVisible();
  });

  it("kapalı tablo AI akışını, eski eksik alanları ve Arapça RTL yerelleştirmesini güvenle işler", () => {
    const legacyCsvReport = {
      version: 3 as const,
      fileCount: 1,
      totalBytes: 512,
      totalChunks: 1,
      totalCharacters: 220,
      sources: [{
        id: "csv-1",
        name: "satis-2025.csv",
        size: 512,
        declaredContentType: "text/csv",
        detectedMime: "text/csv",
        sha256: "",
        category: "Tablo" as const,
        chunkCount: 1,
        characterCount: 220,
        warnings: undefined as unknown as string[],
        metadata: undefined as unknown as Record<string, never>,
      }],
    };
    const { rerender } = render(<PreparedDocuments report={legacyCsvReport} tabularClosed />);
    expect(screen.getByText("Tablo kaynakları hazırlandı. Tablo AI yorumu şu anda kapalı; belge ayrıntıları aşağıda korunur.")).toBeVisible();
    expect(screen.getByText("İçerik okundu")).toBeVisible();
    const list = screen.getByRole("list", { name: "Hazırlanan belgeler" });
    expect(within(list).getByText("satis-2025.csv").tagName).toBe("BDI");

    try {
      act(() => setLocale("ar"));
      rerender(<PreparedDocuments report={legacyCsvReport} tabularClosed />);
      expect(document.documentElement.dir).toBe("rtl");
      expect(screen.getByText("مصادر الجداول جاهزة. التفسير بالذكاء الاصطناعي للجداول مغلق حاليًا؛ وتُحفظ تفاصيل الملفات أدناه.")).toBeVisible();
      expect(screen.getByText("تمت قراءة المحتوى")).toBeVisible();
    } finally {
      act(() => setLocale("tr"));
    }
  });

  it("actionable tabular preparation hints guide delimiter, worksheet, and missing measure issues", () => {
    expect(TABULAR_PREPARATION_HINTS).toHaveLength(3);
    expect(getFailureGuidance({ reason: "CSV ayıracı algılanamadı" }).label).toBe("Ayraç uyumsuzluğu");
    expect(getFailureGuidance({ reason: "Seçili çalışma sayfası boş" }).label).toBe("Çalışma sayfası uygun değil");
    expect(getFailureGuidance({ reason: "Sayısal ölçüm sütunu yok" }).label).toBe("Ölçüm sütunu eksik");
  });
});
