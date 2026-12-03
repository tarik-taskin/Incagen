import { afterEach, describe, expect, it } from "vitest";
import type { Report } from "../../../functions/src/contracts";
import { setLocale } from "../../i18n/runtime";
import { createPreparedSummaryMarkdown } from "./prepared-summary";

const SAMPLE_REPORT: Report = {
  version: 3,
  fileCount: 2,
  totalBytes: 4096,
  totalChunks: 5,
  totalCharacters: 1240,
  sources: [
    {
      id: "f1",
      name: "q4-gelir.xlsx",
      size: 2048,
      declaredContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      detectedMime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sha256: "a".repeat(64),
      category: "Tablo",
      chunkCount: 3,
      characterCount: 800,
      warnings: [],
      metadata: { sheets: 2 },
    },
    {
      id: "f2",
      name: "sunum.pdf",
      size: 2048,
      declaredContentType: "application/pdf",
      detectedMime: "application/pdf",
      sha256: "b".repeat(64),
      category: "Belge",
      chunkCount: 2,
      characterCount: 440,
      warnings: ["Bazı sayfalarda metin katmanı bulunamadı."],
      metadata: { pages: 4 },
    },
  ],
  excludedSources: [{ id: "f3", name: "bozuk.zip", reason: "Desteklenmeyen dosya türü." }],
};

afterEach(() => setLocale("tr"));

describe("createPreparedSummaryMarkdown", () => {
  it("hazırlanan tüm belgeleri, SHA-256 özetlerini, uyarıları ve dışlanan dosyaları Markdown olarak üretir", () => {
    const md = createPreparedSummaryMarkdown({
      title: "Q4 Değerlendirme",
      business: "Atlas A.Ş.",
      objective: "Gelir ve sunum özetini hazırla.",
      report: SAMPLE_REPORT,
    });
    expect(md).toContain("# ` Q4 Değerlendirme `");
    expect(md).toContain("Atlas A.Ş.");
    expect(md).toContain("q4-gelir.xlsx");
    expect(md).toContain("sunum.pdf");
    expect(md).toContain(`\`${"a".repeat(64)}\``);
    expect(md).toContain("Bazı sayfalarda metin katmanı bulunamadı.");
    expect(md).toContain("bozuk.zip");
  });

  it("başlık, dosya adı ve okuma notunda satır veya komut açmaz", () => {
    const source = { ...SAMPLE_REPORT.sources[0], name: "<a>\r\n`dosya`", warnings: ["Not\u2028## Başlık"] };
    const md = createPreparedSummaryMarkdown({
      title: "\t\u2029 ", objective: "[İncele](adres)\rYeni satır",
      report: { ...SAMPLE_REPORT, sources: [source] },
    });
    expect(md).toMatch(/^# Belgelerin içeriği ayrıştırıldı\n/);
    expect(md).toContain("` [İncele](adres) Yeni satır `");
    expect(md).toContain("### `` <a> `dosya` ``");
    expect(md).toContain("  - ` Not ## Başlık `");
  });
});
