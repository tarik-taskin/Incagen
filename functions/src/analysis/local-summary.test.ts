import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { ParsedDocument, ReportSource } from "../contracts";
import {
  assertEmulatorLocalSummaryEnabled,
  buildLocalGroundedSummaryFromEntries,
  resolveLocalSummarySourceSlice,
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
});
