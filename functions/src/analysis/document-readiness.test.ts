import { describe, expect, it, vi } from "vitest";
import type { ParsedDocument } from "../contracts";
import { buildAnalysisPacket } from "./input-packet";
import { assessDocumentReadiness, selectBudgetedChunks, tokenizeObjective } from "./document-readiness";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_C = "c".repeat(64);
const SHA_D = "d".repeat(64);
const SHA_E = "e".repeat(64);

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
  it("TR/DE/AR hedeflerini Unicode uyumlu anahtar kelimelere ayırır", () => {
    expect(tokenizeObjective("Bulut maliyet dağılımı ve Umsatzanalyse مع الأرباح")).toEqual(
      expect.arrayContaining(["bulut", "maliyet", "umsatzanalyse", "الأرباح"]),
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
      {
        sourceId: pdf.sourceId,
        fileName: pdf.fileName,
        sha256: pdf.sha256,
        detectedMime: pdf.detectedMime,
        chunkId: null,
        locator: { page: 3 },
        reason: "no-text-layer",
      },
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
      { id: "fits", kind: "text", locator: { page: 2 }, text: "Bölge: Gelir" },
      { id: "also-fits", kind: "text", locator: { page: 3 }, text: "السعر" },
    ] });
    const expected = [first, { ...pdf, chunks: pdf.chunks.slice(1) }];
    const budget = Buffer.byteLength(JSON.stringify(expected));
    const selection = selectBudgetedChunks([first, pdf], "Gelir ve tutar", budget);
    expect(selection.selectedDocuments).toEqual(expected);
    expect(selection.usedBytes).toBe(budget);
    expect(selection.omittedChunks).toEqual([
      { sourceId: pdf.sourceId, fileName: pdf.fileName, sha256: pdf.sha256, chunkId: "too-large", locator: { page: 1 } },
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

  it("tek PNG, karma PDF/DOCX/PPTX, aynı adlı çoklu belge ve dışlanan bütçe konumlarını sağlayıcı çağrısı olmadan doğrular", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      // 42: Tek PNG için MIME, boyutlar ve özgün görsel kaynak konumu doğrulanır.
      const singlePng = assessDocumentReadiness([makeImage()]);
      expect(singlePng.status).toBe("ocr-required");
      expect(singlePng.ocrCandidates).toEqual([{
        sourceId: "doc-img",
        fileName: "fatura.png",
        sha256: SHA_C,
        detectedMime: "image/png",
        chunkId: "img-1",
        locator: { section: "image" },
        dimensions: { width: 1200, height: 800 },
        reason: "image-source",
      }]);

      // 43 & 44: Aynı PDF'de okunabilir sayfa ve metin katmanı olmayan sayfa ayrı konumlarla izlenir.
      const hybridPdf = makePdf({
        chunks: [{ id: "p1", kind: "text", locator: { page: 1 }, text: "Okunabilir yönetim özeti." }],
        warnings: ["Sayfa 2: metin bulunamadı; AI/OCR aşaması gerekebilir."],
      });
      const hybridReadiness = assessDocumentReadiness([hybridPdf]);
      expect(hybridReadiness.status).toBe("mixed-ready");
      expect(hybridReadiness.narrativeDocumentIds).toEqual(["doc-pdf"]);
      expect(hybridReadiness.ocrCandidates).toEqual([{
        sourceId: "doc-pdf",
        fileName: "q4-report.pdf",
        sha256: SHA_A,
        detectedMime: "application/pdf",
        chunkId: null,
        locator: { page: 2 },
        reason: "no-text-layer",
      }]);

      // 41 & 45: Okunabilir DOCX/PPTX parçasıyla metin katmanı olmayan PPTX slaytı ve PNG görseli karma kapsamda ayrılır.
      const docx: ParsedDocument = {
        version: 1,
        sourceId: "doc-docx",
        fileName: "notlar.docx",
        sha256: SHA_D,
        extension: "docx",
        detectedMime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        category: "Belge",
        parserVersion: "1.0.0",
        metadata: {},
        chunks: [{ id: "d1", kind: "text", locator: { section: "body" }, text: "Operasyonel değerlendirme ve maliyet planı." }],
        warnings: [],
      };
      const pptx: ParsedDocument = {
        version: 1,
        sourceId: "doc-pptx",
        fileName: "sunum.pptx",
        sha256: SHA_E,
        extension: "pptx",
        detectedMime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        category: "Sunum",
        parserVersion: "1.0.0",
        metadata: { slides: 2 },
        chunks: [{ id: "s1", kind: "text", locator: { slide: 1 }, text: "Yönetim sunumu başlık slaytı." }],
        warnings: ["Slayt 2: metin bulunamadı; görseller AI aşamasında değerlendirilecek."],
      };
      const mixedOffice = assessDocumentReadiness([makeCsv(), docx, pptx, makeImage()]);
      expect(mixedOffice.status).toBe("mixed-ready");
      expect(mixedOffice.tabularDocumentIds).toEqual(["doc-csv"]);
      expect(mixedOffice.narrativeDocumentIds).toEqual(["doc-docx", "doc-pptx"]);
      expect(mixedOffice.ocrCandidates).toEqual([
        {
          sourceId: "doc-pptx",
          fileName: "sunum.pptx",
          sha256: SHA_E,
          detectedMime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          chunkId: null,
          locator: { slide: 2 },
          reason: "no-text-layer",
        },
        {
          sourceId: "doc-img",
          fileName: "fatura.png",
          sha256: SHA_C,
          detectedMime: "image/png",
          chunkId: "img-1",
          locator: { section: "image" },
          dimensions: { width: 1200, height: 800 },
          reason: "image-source",
        },
      ]);
      expect(mixedOffice.limitations[0]).toContain("2 bölüm veya görsel için OCR/görsel okuma");

      // 46 & 48: Aynı adlı dosyalar kimlik, SHA-256 ve konum bazında ayrılır; dar bütçede dışlanan belge konumu raporlanır.
      const dupOne = makePdf({
        sourceId: "dup-1",
        fileName: "ayni-ad.pdf",
        sha256: SHA_A,
        chunks: [{ id: "dup1-p1", kind: "text", locator: { page: 1 }, text: "Bulut maliyet özeti." }],
        warnings: ["Sayfa 2: metin bulunamadı; AI/OCR aşaması gerekebilir."],
      });
      const dupTwo = makePdf({
        sourceId: "dup-2",
        fileName: "ayni-ad.pdf",
        sha256: SHA_B,
        metadata: { pages: 6 },
        chunks: [{ id: "dup2-p4", kind: "text", locator: { page: 4 }, text: "Çok uzun ek metin bölümü. ".repeat(150) }],
        warnings: ["Sayfa 5: metin bulunamadı; AI/OCR aşaması gerekebilir."],
      });
      const dupReadiness = assessDocumentReadiness([dupOne, dupTwo]);
      expect(dupReadiness.ocrCandidates.map(c => [c.sourceId, c.sha256, c.locator])).toEqual([
        ["dup-1", SHA_A, { page: 2 }],
        ["dup-2", SHA_B, { page: 5 }],
      ]);
      const tightBudget = Buffer.byteLength(JSON.stringify([dupOne]), "utf8") + 32;
      const dupSelection = selectBudgetedChunks([dupOne, dupTwo], "Bulut maliyet özeti", tightBudget);
      expect(dupSelection.selectedDocuments.map(d => d.sourceId)).toEqual(["dup-1"]);
      expect(dupSelection.omittedChunks).toEqual([{
        sourceId: "dup-2",
        fileName: "ayni-ad.pdf",
        sha256: SHA_B,
        chunkId: "dup2-p4",
        locator: { page: 4 },
      }]);
      expect(dupSelection.limitations[0]).toContain("1 bölüm bayt bütçesi nedeniyle");

      // 50: Hazırlık değerlendirmesi ve bütçeli seçim hiçbir harici ağ veya model çağrısı üretmez.
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
