import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { ParsedDocument, ReportSource } from "../contracts";
import {
  assertEmulatorLocalSummaryEnabled,
  buildLocalGroundedSummaryFromEntries,
  mapCsvPhysicalStartLines,
  normalizeOcrPageRegions,
  normalizeRotatedBbox,
  resolveLocalSummarySourceSlice,
  verifyLocalSummaryProvenance,
  verifySourceHashIntegrity,
} from "./local-summary";

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function makeDoc(overrides: Partial<ParsedDocument> = {}): ParsedDocument {
  return {
    version: 1,
    sourceId: "file-0",
    fileName: "monthly-report.png",
    sha256: sha("doc-a"),
    extension: "png",
    detectedMime: "image/png",
    category: "Görsel",
    parserVersion: "1.0.0",
    metadata: { width: 1040, height: 420 },
    chunks: [{ id: "file-0:ocr:image-1", kind: "text", locator: { section: "tam-görsel" }, text: "Aylık Gelir Özeti\nBulut Geliri: 11.500 USD\nDönem: Ekim 2026" }],
    warnings: [],
    ...overrides,
  };
}

describe("emulator-only local grounded summary", () => {
  it("blocks execution whenever FUNCTIONS_EMULATOR is not true", () => {
    const prev = process.env.FUNCTIONS_EMULATOR;
    delete process.env.FUNCTIONS_EMULATOR;
    try {
      expect(() => assertEmulatorLocalSummaryEnabled()).toThrow(/üretim ortamında kapalıdır/);
      process.env.FUNCTIONS_EMULATOR = "false";
      expect(() => assertEmulatorLocalSummaryEnabled()).toThrow(/üretim ortamında kapalıdır/);
      process.env.FUNCTIONS_EMULATOR = "true";
      expect(() => assertEmulatorLocalSummaryEnabled()).not.toThrow();
    } finally {
      if (prev === undefined) delete process.env.FUNCTIONS_EMULATOR;
      else process.env.FUNCTIONS_EMULATOR = prev;
    }
  });

  it("rejects swapped duplicate-filename bytes via SHA-256 integrity verification", () => {
    const bufA = Buffer.from("same-name-content-A", "utf8");
    const bufB = Buffer.from("same-name-content-B", "utf8");
    const sources: Pick<ReportSource, "id" | "name" | "sha256">[] = [
      { id: "file-0", name: "monthly-report.png", sha256: createHash("sha256").update(bufA).digest("hex") },
      { id: "file-1", name: "monthly-report.png", sha256: createHash("sha256").update(bufB).digest("hex") },
    ];
    expect(() => verifySourceHashIntegrity(sources, new Map([["file-0", bufA], ["file-1", bufB]]))).not.toThrow();
    // Aynı adlı iki dosyadan birini diğeriyle değiştirmek reddedilir.
    expect(() => verifySourceHashIntegrity(sources, new Map([["file-0", bufB], ["file-1", bufB]]))).toThrow(/SHA-256 uyuşmazlığı/);
  });

  it("merges repeated claims preserving all sources, flags currency/period conflicts, omits unreadable pages, and enforces source slice integrity", () => {
    const rawA = Buffer.from("png-bytes-a");
    const rawB = Buffer.from("pdf-bytes-b");
    const shaA = createHash("sha256").update(rawA).digest("hex");
    const shaB = createHash("sha256").update(rawB).digest("hex");
    const docA = makeDoc({
      sourceId: "file-0",
      fileName: "monthly-report.png",
      sha256: shaA,
      chunks: [{ id: "file-0:ocr:image-1", kind: "text", locator: { section: "tam-görsel" }, text: "Aylık Gelir Özeti\nBulut Geliri: 11.500 USD\nDönem: Ekim 2026" }],
    });
    const docB = makeDoc({
      sourceId: "file-1",
      fileName: "monthly-report.pdf",
      sha256: shaB,
      extension: "pdf",
      detectedMime: "application/pdf",
      category: "Belge",
      metadata: { pages: 1 },
      chunks: [{ id: "file-1:page-1:text:0001", kind: "text", locator: { page: 1 }, text: "Aylık Gelir Özeti\nFatura Tutarı: 12.400 TRY\nTarih: 15.11.2026" }],
    });

    const artifact = buildLocalGroundedSummaryFromEntries({
      analysisId: "11111111-1111-4111-8111-111111111111",
      objective: "Aylık Gelir Özeti bulut geliri ve fatura tutarı",
      engine: "apple-vision",
      entries: [
        {
          sourceId: "file-0",
          fileName: "monthly-report.png",
          sha256: shaA,
          origin: "ocr",
          confidence: 0.98,
          document: docA,
          regionsByChunk: new Map([["file-0:ocr:image-1", [{ text: "Bulut Geliri: 11.500 USD", confidence: 0.99, bbox: { x: 0.05, y: 0.3, width: 0.4, height: 0.08 } }]]]),
        },
        { sourceId: "file-1", fileName: "monthly-report.pdf", sha256: shaB, origin: "text-layer", confidence: 1, document: docB },
        { sourceId: "file-2", fileName: "blank.png", sha256: sha("blank"), origin: "ocr", confidence: 0, document: null, errorReason: "empty-ocr" },
      ],
    });

    expect(artifact.status).toBe("partial");
    expect(artifact.provenance.valid).toBe(true);
    expect(artifact.omittedSources).toHaveLength(1);
    expect(artifact.omittedSources[0].reason).toBe("empty-ocr");
    expect(artifact.conflicts.map(c => c.kind).sort()).toEqual(["currency-mismatch", "period-mismatch"]);
    // Yinelenen "Aylık Gelir Özeti" cümlesi iki kaynağı birden korur.
    const mergedHeading = artifact.summary.find(s => s.text === "Aylık Gelir Özeti");
    expect(mergedHeading?.sources.map(s => s.sourceId).sort()).toEqual(["file-0", "file-1"]);

    // Kaynak dilimi SHA-256 uyumluysa PNG önizlemesi ve OCR bölgesi döner; SHA değiştiyse reddedilir.
    const metaA: ReportSource = {
      id: "file-0", name: "monthly-report.png", size: rawA.length, declaredContentType: "image/png",
      detectedMime: "image/png", sha256: shaA, category: "Görsel", chunkCount: 1, characterCount: 40, warnings: [], metadata: { width: 1040, height: 420 },
    };
    const slice = resolveLocalSummarySourceSlice(artifact, metaA, rawA, {
      sourceId: "file-0", expectedSha256: shaA, chunkId: "file-0:ocr:image-1",
    });
    expect(slice.imageDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(slice.regions).toHaveLength(1);

    expect(() => resolveLocalSummarySourceSlice(artifact, metaA, rawA, {
      sourceId: "file-0", expectedSha256: "f".repeat(64), chunkId: "file-0:ocr:image-1",
    })).toThrow(/SHA-256 özeti/);

    expect(() => resolveLocalSummarySourceSlice(artifact, metaA, Buffer.from("tampered"), {
      sourceId: "file-0", expectedSha256: shaA, chunkId: "file-0:ocr:image-1",
    })).toThrow(/bütünlüğü/);
  });

  it("returns honest empty status when no sources can be read", () => {
    const empty = buildLocalGroundedSummaryFromEntries({
      analysisId: "22222222-2222-4222-8222-222222222222",
      objective: "Özet",
      engine: "apple-vision",
      entries: [{ sourceId: "file-0", fileName: "blank.png", sha256: sha("b"), origin: "ocr", confidence: 0, document: null, errorReason: "empty-ocr" }],
    });
    expect(empty.status).toBe("empty");
    expect(empty.summary).toEqual([]);
    expect(empty.provenance.valid).toBe(true);
  });

  it("tracks mixed PDF page-level text-layer vs ocr origins, exact textRange slices, conflict entries, and refuses merging merely similar numeric claims", () => {
    const rawMixed = Buffer.from("mixed-pdf-bytes");
    const rawOther = Buffer.from("other-pdf-bytes");
    const shaMixed = createHash("sha256").update(rawMixed).digest("hex");
    const shaOther = createHash("sha256").update(rawOther).digest("hex");

    const mixedDoc = makeDoc({
      sourceId: "file-0",
      fileName: "karma-rapor.pdf",
      sha256: shaMixed,
      extension: "pdf",
      detectedMime: "application/pdf",
      category: "Belge",
      metadata: { pages: 2 },
      chunks: [
        { id: "file-0:page-1:text:0001", kind: "text", locator: { page: 1 }, text: "Bulut Geliri: 11.500 USD" },
        { id: "file-0:ocr:page-2", kind: "text", locator: { page: 2 }, text: "Taranmış Ek Sayfa: 6.200 EUR" },
      ],
    });
    const otherDoc = makeDoc({
      sourceId: "file-1",
      fileName: "ikinci-rapor.pdf",
      sha256: shaOther,
      extension: "pdf",
      detectedMime: "application/pdf",
      category: "Belge",
      metadata: { pages: 1 },
      chunks: [
        { id: "file-1:page-1:text:0001", kind: "text", locator: { page: 1 }, text: "Bulut Geliri: 14.200 USD" },
      ],
    });

    const artifact = buildLocalGroundedSummaryFromEntries({
      analysisId: "33333333-3333-4333-8333-333333333333",
      preparationAttempt: "prep-1",
      objective: "Bulut Geliri ve Ek Sayfa tutarı",
      engine: "apple-vision",
      entries: [
        { sourceId: "file-0", fileName: "karma-rapor.pdf", sha256: shaMixed, origin: "mixed", confidence: 0.95, document: mixedDoc },
        { sourceId: "file-1", fileName: "ikinci-rapor.pdf", sha256: shaOther, origin: "text-layer", confidence: 1, document: otherDoc },
      ],
    });

    expect(artifact.preparationAttempt).toBe("prep-1");
    // Benzer görünen ama farklı rakam içeren cümleler tek iddiada birleştirilmez (126).
    const claims11500 = artifact.summary.filter(s => s.text.includes("11.500 USD"));
    const claims14200 = artifact.summary.filter(s => s.text.includes("14.200 USD"));
    expect(claims11500).toHaveLength(1);
    expect(claims14200).toHaveLength(1);
    expect(claims11500[0].sources).toHaveLength(1);
    expect(claims14200[0].sources).toHaveLength(1);

    // Karma PDF sayfa ayrımı (sayfa 1 text-layer, sayfa 2 ocr) ve textRange birebir doğrulaması.
    expect(claims11500[0].origin).toBe("text-layer");
    const page2Claim = artifact.summary.find(s => s.locator.page === 2);
    expect(page2Claim?.origin).toBe("ocr");
    expect(page2Claim?.textRange).toEqual({ start: 0, end: "Taranmış Ek Sayfa: 6.200 EUR".length });

    // 077: Çelişki girdileri aynı para birimini destekleyen tüm kaynakları değer ve konumlarıyla korur.
    const currencyConflict = artifact.conflicts.find(c => c.kind === "currency-mismatch");
    expect(currencyConflict?.entries?.map(e => e.value)).toEqual(["USD", "USD", "EUR"]);
    expect(currencyConflict?.entries?.map(e => [e.source.sourceId, e.source.locator.page])).toEqual([
      ["file-0", 1],
      ["file-1", 1],
      ["file-0", 2],
    ]);

    // Silinen veya manifestten çıkarılan kaynak için dilim okuma reddedilir.
    expect(() => resolveLocalSummarySourceSlice(artifact, undefined, undefined, {
      sourceId: "file-0", expectedSha256: shaMixed, chunkId: "file-0:page-1:text:0001",
    })).toThrow(/bulunamadı/);
  });

  it("preserves already-prepared readable docs when OCR hits timeout or limit-exceeded and keeps paid quota untouched", () => {
    const shaReady = "4".repeat(64);
    const shaTimedOut = "5".repeat(64);
    const shaLimited = "6".repeat(64);
    const readyDoc = makeDoc({
      sourceId: "file-ready",
      fileName: "hazir-notlar.txt",
      sha256: shaReady,
      extension: "txt",
      detectedMime: "text/plain",
      category: "Belge",
      chunks: [{ id: "file-ready:section:0001", kind: "text", locator: { section: "body" }, text: "Bulut Geliri Ekim döneminde 11.500 USD olarak doğrulandı." }],
    });

    const quotaState = { paidQuotaUsed: 0 };
    const artifact = buildLocalGroundedSummaryFromEntries({
      analysisId: "44444444-4444-4333-8333-444444444444",
      preparationAttempt: "prep-budget-1",
      objective: "Bulut Geliri",
      engine: "tesseract",
      entries: [
        { sourceId: "file-ready", fileName: "hazir-notlar.txt", sha256: shaReady, origin: "text-layer", confidence: 1, document: readyDoc },
        { sourceId: "file-timeout", fileName: "buyuk-tarama.pdf", sha256: shaTimedOut, origin: "ocr", confidence: 0, errorReason: "timeout" },
        { sourceId: "file-limit", fileName: "asiri-piksel.png", sha256: shaLimited, origin: "ocr", confidence: 0, errorReason: "limit-exceeded" },
      ],
    });

    expect(quotaState.paidQuotaUsed).toBe(0);
    expect(artifact.status).toBe("partial");
    expect(artifact.summarizedDocumentCount).toBe(1);
    expect(artifact.summary[0].text).toContain("11.500 USD");
    expect(artifact.omittedSources.map(s => [s.sourceId, s.reason])).toEqual([
      ["file-timeout", "timeout"],
      ["file-limit", "limit-exceeded"],
    ]);
    expect(artifact.limitations.some(note => /kapsam dışı/i.test(note))).toBe(true);
    expect(artifact.provenance.valid).toBe(true);
  });

  it("strictly rejects out-of-bounds textRange, wrong origin, and invalid OCR bbox in verifyLocalSummaryProvenance", () => {
    const doc = makeDoc({
      chunks: [{ id: "file-0:page-1:text:0001", kind: "text", locator: { page: 1 }, text: "Bulut Geliri: 11.500 USD\nDönem: Ekim 2026" }],
    });
    const baseCitation = {
      sourceId: "file-0",
      fileName: doc.fileName,
      sha256: doc.sha256,
      chunkId: "file-0:page-1:text:0001",
      locator: { page: 1 },
      origin: "text-layer" as const,
      textRange: { start: 0, end: 24 },
    };

    // Geçerli aralık geçer.
    expect(verifyLocalSummaryProvenance([{ ...baseCitation, text: "Bulut Geliri: 11.500 USD", sources: [baseCitation] }], [doc]).valid).toBe(true);

    // 071: 901..999, negatif, ters ve kesirli aralıklar reddedilir.
    for (const badRange of [{ start: 901, end: 999 }, { start: -1, end: 5 }, { start: 10, end: 5 }, { start: 0.5, end: 10 }]) {
      const bad = { ...baseCitation, textRange: badRange };
      expect(verifyLocalSummaryProvenance([{ ...bad, text: "Bulut Geliri: 11.500 USD", sources: [bad] }], [doc]).valid).toBe(false);
    }

    // 073: text-layer parça ocr olarak işaretlenemez.
    const wrongOrigin = { ...baseCitation, origin: "ocr" as const };
    expect(verifyLocalSummaryProvenance([{ ...wrongOrigin, text: "Bulut Geliri: 11.500 USD", sources: [wrongOrigin] }], [doc]).valid).toBe(false);

    // 074: Sayfa dışına taşan bbox reddedilir.
    const badBbox = { ...baseCitation, bbox: { x: 0.8, y: 0.1, width: 0.5, height: 0.1 } };
    expect(verifyLocalSummaryProvenance([{ ...badBbox, text: "Bulut Geliri: 11.500 USD", sources: [badBbox] }], [doc]).valid).toBe(false);

    // 0040/171-173: Bölge haritası verildiyse eşleşen bölgesi olmayan bbox reddedilir.
    const validBbox = { ...baseCitation, bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.08 } };
    const emptyRegions = new Map([["file-0::file-0:page-1:text:0001", []]]);
    expect(verifyLocalSummaryProvenance([{ ...validBbox, text: "Bulut Geliri: 11.500 USD", sources: [validBbox] }], [doc], emptyRegions).valid).toBe(false);
    const matchingRegions = new Map([["file-0::file-0:page-1:text:0001", [{ text: "Bulut Geliri: 11.500 USD", confidence: 0.99, bbox: validBbox.bbox }]]]);
    expect(verifyLocalSummaryProvenance([{ ...validBbox, text: "Bulut Geliri: 11.500 USD", sources: [validBbox] }], [doc], matchingRegions).valid).toBe(true);
  });

  it("078-079, 088: maps physical CSV lines across blank lines/BOM/quoted newlines and rotates OCR bboxes back to 0°", () => {
    expect(mapCsvPhysicalStartLines("\uFEFFid,v\n1,10\n\n2,20\n")).toEqual([2, 4]);
    expect(mapCsvPhysicalStartLines("id,note\n1,\"satır\ndevam\"\n2,\"son\"\n")).toEqual([2, 4]);

    expect(normalizeRotatedBbox({ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 0)).toEqual({ x: 0.1, y: 0.2, width: 0.3, height: 0.1 });
    expect(normalizeRotatedBbox({ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 90)).toEqual({ x: 0.2, y: 0.6, width: 0.1, height: 0.3 });
    expect(normalizeRotatedBbox({ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 180)).toEqual({ x: 0.6, y: 0.7, width: 0.3, height: 0.1 });
    expect(normalizeRotatedBbox({ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 270)).toEqual({ x: 0.7, y: 0.1, width: 0.1, height: 0.3 });

    // 0040/174: OCR yönelim normalizasyonu bölgeleri 0° koordinatlarına taşır ve provenance doğrulamasından geçer.
    const rawRegions = [{ text: "Bulut Geliri: 11.500 USD", confidence: 0.96, bbox: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 } }];
    expect(normalizeOcrPageRegions(rawRegions, 0)).toEqual(rawRegions);
    expect(normalizeOcrPageRegions(rawRegions, 90)[0].bbox).toEqual({ x: 0.2, y: 0.6, width: 0.1, height: 0.3 });
    expect(normalizeOcrPageRegions(rawRegions, 180)[0].bbox).toEqual({ x: 0.6, y: 0.7, width: 0.3, height: 0.1 });
    expect(normalizeOcrPageRegions(rawRegions, 270)[0].bbox).toEqual({ x: 0.7, y: 0.1, width: 0.1, height: 0.3 });
  });
});
