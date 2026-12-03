import { describe, expect, it } from "vitest";
import type { ParsedDocument } from "../contracts";
import { buildAnalysisPacket } from "./input-packet";
import { assessDocumentReadiness, selectBudgetedChunks, tokenizeObjective } from "./document-readiness";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_C = "c".repeat(64);

function makePdf(overrides: Partial<ParsedDocument> = {}): ParsedDocument {
  return {
    version: 1,
    sourceId: "doc-pdf",
    fileName: "q4-report.pdf",
    sha256: SHA_A,
    extension: "pdf",
    detectedMime: "application/pdf",
    category: "Belge",
    parserVersion: "1.0.0",
    metadata: { pages: 3 },
    chunks: [
      { id: "p1", kind: "text", locator: { page: 1 }, text: "Genel şirket tarihçesi ve yönetim kurulu notları." },
      { id: "p2", kind: "text", locator: { page: 2 }, text: "Kârlılık ve maliyet dağılımında bulut altyapı giderleri öne çıktı." },
      { id: "p3", kind: "text", locator: { page: 3 }, text: "Ek referanslar ve yasal dipnotlar." },
    ],
    warnings: [],
    ...overrides,
  };
}

function makeCsv(): ParsedDocument {
  return {
    version: 1,
    sourceId: "doc-csv",
    fileName: "maliyet.csv",
    sha256: SHA_B,
    extension: "csv",
    detectedMime: "text/csv",
    category: "Tablo",
    parserVersion: "1.0.0",
    metadata: {},
    chunks: [
      {
        id: "t1",
        kind: "table",
        locator: { rowStart: 2, rowEnd: 3 },
        table: { columns: ["Kalem", "Tutar"], rows: [["Bulut", 1200], ["Destek", 450]] },
      },
    ],
    warnings: [],
  };
}

function makeImage(): ParsedDocument {
  return {
    version: 1,
    sourceId: "doc-img",
    fileName: "fatura.png",
    sha256: SHA_C,
    extension: "png",
    detectedMime: "image/png",
    category: "Görsel",
    parserVersion: "1.0.0",
    metadata: { width: 1200, height: 800 },
    chunks: [{ id: "img-1", kind: "image", locator: { section: "image" } }],
    warnings: ["Görsel içerik için OCR sonraki aşamada uygulanır."],
  };
}

describe("M3-B çoklu belge hazırlık ve bütçeli bölüm seçimi", () => {
  it("TR/EN/ZH/AR hedeflerini Unicode uyumlu anahtar kelimelere ayırır", () => {
    expect(tokenizeObjective("Bulut maliyet dağılımı ve 净收入分析 مع الأرباح")).toEqual(
      expect.arrayContaining(["bulut", "maliyet", "净收入分析", "净收", "الأرباح"]),
    );
  });

  it("yalnız görsel paketi ocr-required, karma paketi mixed-ready ve yalnız CSV paketini tabular-ready olarak sınıflar", () => {
    const ocrOnly = assessDocumentReadiness([makeImage()]);
    expect(ocrOnly.status).toBe("ocr-required");
    expect(ocrOnly.ocrCandidates).toHaveLength(1);
    expect(ocrOnly.ocrCandidates[0].reason).toBe("image-source");

    const tabularOnly = assessDocumentReadiness([makeCsv()]);
    expect(tabularOnly.status).toBe("tabular-ready");
    expect(tabularOnly.tabularDocumentIds).toEqual(["doc-csv"]);
    expect(tabularOnly.ocrCandidates).toHaveLength(0);

    const mixed = assessDocumentReadiness([makeCsv(), makePdf(), makeImage()]);
    expect(mixed.status).toBe("mixed-ready");
    expect(mixed.tabularDocumentIds).toEqual(["doc-csv"]);
    expect(mixed.narrativeDocumentIds).toEqual(["doc-pdf"]);
    expect(mixed.ocrCandidates).toHaveLength(1);
    expect(mixed.limitations.length).toBeGreaterThanOrEqual(1);
  });

  it("taranmış PDF uyarısını metin katmanı eksik OCR adayı olarak işaretler", () => {
    const scannedPdf = makePdf({
      warnings: ["Bazı sayfalarda metin katmanı bulunamadı; OCR gerekir."],
    });
    const report = assessDocumentReadiness([scannedPdf]);
    expect(report.ocrCandidates).toHaveLength(1);
    expect(report.ocrCandidates[0]).toMatchObject({ reason: "no-text-layer", chunkId: null, locator: {} });
  });

  it("TSV tablolarını ve uyarıda adı geçen OCR sayfasını tanır, yinelenen kaynakları reddeder", () => {
    const tsv = { ...makeCsv(), extension: "tsv" as const, detectedMime: "text/tab-separated-values" };
    expect(assessDocumentReadiness([tsv]).tabularDocumentIds).toEqual(["doc-csv"]);
    const pdf = makePdf({ warnings: ["Sayfa 3: metin bulunamadı; AI/OCR aşaması gerekebilir."] });
    expect(assessDocumentReadiness([pdf]).ocrCandidates).toEqual([
      { sourceId: pdf.sourceId, fileName: pdf.fileName, chunkId: null, locator: { page: 3 }, reason: "no-text-layer" },
    ]);
    expect(() => assessDocumentReadiness([tsv, tsv])).toThrow("Yinelenen kaynak kimliği");
    expect(() => selectBudgetedChunks([tsv, tsv], "Satış")).toThrow("Yinelenen kaynak kimliği");
  });

  it("Türkçe ve Arapça birleştirme işaretlerini farklı yazılan hedef ve içerikte eşler", () => {
    expect(tokenizeObjective("IŞIK kârlılığı الأَرْبَاح")).toEqual(["isik", "karliligi", "الأرباح"]);
  });

  it("tam UTF-8 sınırında daha küçük parçayla ikinci belgeyi temsil eder", () => {
    const first = makeCsv();
    const pdf = makePdf({ chunks: [
      { id: "too-large", kind: "text", locator: { page: 1 }, text: "Gelir ve tutar. ".repeat(100) },
      { id: "fits", kind: "text", locator: { page: 2 }, text: "Çin: 净收入" },
      { id: "also-fits", kind: "text", locator: { page: 3 }, text: "السعر" },
    ] });
    const expected = [first, { ...pdf, chunks: pdf.chunks.slice(1) }];
    const budget = Buffer.byteLength(JSON.stringify(expected));
    const selection = selectBudgetedChunks([first, pdf], "Gelir ve tutar", budget);
    expect(selection.selectedDocuments).toEqual(expected);
    expect(selection.usedBytes).toBe(budget);
    expect(selection.omittedChunks).toEqual([
      { sourceId: pdf.sourceId, fileName: pdf.fileName, chunkId: "too-large", locator: { page: 1 } },
    ]);
    expect(selectBudgetedChunks([first, pdf], "Gelir ve tutar", budget - 1).usedBytes).toBeLessThan(budget);
  });

  it("dar bayt bütçesinde hedefe en ilgili PDF sayfasını seçer, dışlanan sayfaları raporlar ve buildAnalysisPacket ile doğrudan uyumludur", () => {
    const bigPdf = makePdf({
      chunks: [
        { id: "p1", kind: "text", locator: { page: 1 }, text: "Giriş metni. ".repeat(120) },
        { id: "p2", kind: "text", locator: { page: 2 }, text: "Bulut maliyet ve kârlılık analizi detayları. ".repeat(40) },
        { id: "p3", kind: "text", locator: { page: 3 }, text: "Ek tarihçe notları. ".repeat(120) },
      ],
    });

    const selection = selectBudgetedChunks([bigPdf], "Bulut maliyet ve kârlılık detaylarını incele", 2400);
    expect(selection.usedBytes).toBeLessThanOrEqual(2400);
    expect(selection.selectedDocuments).toHaveLength(1);
    expect(selection.selectedDocuments[0].chunks.map(c => c.id)).toContain("p2");
    expect(selection.omittedChunks.length).toBeGreaterThanOrEqual(1);
    expect(selection.limitations[0]).toContain("bölüm bayt bütçesi nedeniyle");

    const packet = buildAnalysisPacket({
      analysisId: "00000000-0000-4000-8000-000000000099",
      objective: "Bulut maliyet ve kârlılık detaylarını incele",
      documents: selection.selectedDocuments,
      byteBudget: 8192,
    });
    expect(packet.modelInput.documents[0].chunks.map(c => c.id)).toContain("p2");
  });
});
