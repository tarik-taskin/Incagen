import { z } from "zod";
import type { DocumentChunk, ParsedDocument, SourceLocator } from "../contracts";
import { ANALYSIS_OBJECTIVE_MAX_LENGTH } from "../contracts";
import { ANALYSIS_PACKET_LIMITS, parsedDocumentsSchema } from "./input-packet";

export type MultiDocumentReadinessStatus =
  | "tabular-ready"
  | "narrative-ready"
  | "mixed-ready"
  | "ocr-required";

export interface OcrCandidate {
  sourceId: string;
  fileName: string;
  sha256: string;
  detectedMime: string;
  chunkId: string | null;
  locator: SourceLocator;
  dimensions?: { width: number; height: number };
  reason: "image-source" | "no-text-layer";
}

export interface DocumentReadinessReport {
  status: MultiDocumentReadinessStatus;
  documentCount: number;
  tabularDocumentIds: string[];
  narrativeDocumentIds: string[];
  ocrCandidates: OcrCandidate[];
  counts: {
    tableChunks: number;
    textChunks: number;
    imageChunks: number;
    totalChunks: number;
  };
  utf8Bytes: number;
  estimatedTokens: number;
  fitsSinglePacket: boolean;
  limitations: string[];
}

export interface OmittedChunkRef {
  sourceId: string;
  fileName: string;
  sha256: string;
  chunkId: string;
  locator: SourceLocator;
}

export interface BudgetedSelectionResult {
  selectedDocuments: ParsedDocument[];
  omittedChunks: OmittedChunkRef[];
  usedBytes: number;
  budgetBytes: number;
  limitations: string[];
}

const OCR_WARNING_PATTERN = /ocr|metin katmanı|metin içermiyor|taranmış|görsel olarak|görsel analiz|no text layer|scanned/i;
const OCR_PAGE_PATTERN = /^Sayfa ([1-9]\d*): metin bulunamadı;/i;
const OCR_SLIDE_PATTERN = /^Slayt ([1-9]\d*): metin bulunamadı;/i;
const CJK_PATTERN = /[\u3040-\u30ff\u3400-\u9fff]/;

// Sıralama için vurgu ve harekeleri katlar. Kaynak ve hedef metnini değiştirmez.
function foldTerms(text: string) {
  return text.normalize("NFKC").toLowerCase()
    .replace(/\p{Script=Latin}\p{M}*/gu, letter => letter.normalize("NFD").replace(/\p{M}/gu, ""))
    .replace(/ı/g, "i")
    .replace(/[\u064b-\u0652\u0670]/g, "");
}

// Hedef metnini Türkçe, İngilizce, Almanca, İspanyolca, Çince ve Arapça için deterministik anahtar kelimelere ayırır.
export function tokenizeObjective(text: string): string[] {
  const normalized = foldTerms(text);
  const tokens = new Set<string>();
  for (const match of normalized.matchAll(/[\p{L}\p{N}]{2,}/gu)) {
    const word = match[0];
    tokens.add(word);
    if (CJK_PATTERN.test(word) && word.length > 2) {
      for (let i = 0; i < word.length - 1; i += 1) {
        tokens.add(word.slice(i, i + 2));
      }
    }
  }
  return [...tokens];
}

// Bir parça içindeki metin veya tablo başlık/hücrelerini hedef anahtar kelimeleriyle deterministik olarak puanlar.
function scoreChunk(chunk: DocumentChunk, terms: readonly string[]): number {
  if (terms.length === 0) return 0;
  let haystack = "";
  if (chunk.kind === "text" && chunk.text) {
    haystack = foldTerms(chunk.text);
  } else if (chunk.kind === "table" && chunk.table) {
    const sampleRows = chunk.table.rows.slice(0, 5).map(row => row.map(cell => String(cell ?? "")).join(" ")).join(" ");
    haystack = foldTerms(`${chunk.table.columns.join(" ")} ${sampleRows}`);
  }
  if (!haystack) return 0;
  let score = 0;
  for (const term of terms) {
    if (haystack.includes(term)) score += term.length >= 4 ? 2 : 1;
  }
  return score;
}

// Hazırlanan çoklu belge paketini tablo, metin ve OCR gereksinimi açısından değerlendirir; model çağrısı yapmaz.
export function assessDocumentReadiness(rawDocuments: readonly ParsedDocument[]): DocumentReadinessReport {
  const documents = parsedDocumentsSchema.parse(rawDocuments);
  const tabularDocumentIds: string[] = [];
  const narrativeDocumentIds: string[] = [];
  const ocrCandidates: OcrCandidate[] = [];
  let tableChunks = 0;
  let textChunks = 0;
  let imageChunks = 0;

  for (const doc of documents) {
    let hasTable = false;
    let hasText = false;
    const imagePages = new Set<number>();
    const imageSlides = new Set<number>();
    let hasImage = false;
    const dimensions = doc.metadata.width && doc.metadata.height
      ? { width: doc.metadata.width, height: doc.metadata.height }
      : undefined;

    for (const chunk of doc.chunks) {
      if (chunk.kind === "table") {
        tableChunks += 1;
        hasTable = true;
      } else if (chunk.kind === "text") {
        textChunks += 1;
        hasText = true;
      } else if (chunk.kind === "image") {
        imageChunks += 1;
        hasImage = true;
        if (chunk.locator.page !== undefined) imagePages.add(chunk.locator.page);
        if (chunk.locator.slide !== undefined) imageSlides.add(chunk.locator.slide);
        ocrCandidates.push({
          sourceId: doc.sourceId,
          fileName: doc.fileName,
          sha256: doc.sha256,
          detectedMime: doc.detectedMime,
          chunkId: chunk.id,
          locator: chunk.locator,
          ...(dimensions ? { dimensions } : {}),
          reason: doc.category === "Görsel" ? "image-source" : "no-text-layer",
        });
      }
    }

    if (hasTable && (doc.extension === "csv" || doc.extension === "tsv" || doc.extension === "xlsx")) {
      tabularDocumentIds.push(doc.sourceId);
    }
    if (hasText) {
      narrativeDocumentIds.push(doc.sourceId);
    }
    if (doc.extension === "pdf") {
      const warnedPages = new Set(doc.warnings.map(warning => Number(OCR_PAGE_PATTERN.exec(warning)?.[1]))
        .filter(page => Number.isSafeInteger(page) && page <= (doc.metadata.pages ?? Infinity)));
      for (const page of warnedPages) {
        if (!imagePages.has(page)) ocrCandidates.push({
          sourceId: doc.sourceId,
          fileName: doc.fileName,
          sha256: doc.sha256,
          detectedMime: doc.detectedMime,
          chunkId: null,
          locator: { page },
          reason: "no-text-layer",
        });
      }
      if (!hasImage && !warnedPages.size && doc.warnings.some(warning => OCR_WARNING_PATTERN.test(warning))) {
        ocrCandidates.push({
          sourceId: doc.sourceId,
          fileName: doc.fileName,
          sha256: doc.sha256,
          detectedMime: doc.detectedMime,
          chunkId: null,
          locator: {},
          reason: "no-text-layer",
        });
      }
    } else if (doc.extension === "pptx") {
      const warnedSlides = new Set(doc.warnings.map(warning => Number(OCR_SLIDE_PATTERN.exec(warning)?.[1]))
        .filter(slide => Number.isSafeInteger(slide) && slide <= (doc.metadata.slides ?? Infinity)));
      for (const slide of warnedSlides) {
        if (!imageSlides.has(slide)) ocrCandidates.push({
          sourceId: doc.sourceId,
          fileName: doc.fileName,
          sha256: doc.sha256,
          detectedMime: doc.detectedMime,
          chunkId: null,
          locator: { slide },
          reason: "no-text-layer",
        });
      }
      if (!hasImage && !warnedSlides.size && doc.warnings.some(warning => OCR_WARNING_PATTERN.test(warning))) {
        ocrCandidates.push({
          sourceId: doc.sourceId,
          fileName: doc.fileName,
          sha256: doc.sha256,
          detectedMime: doc.detectedMime,
          chunkId: null,
          locator: {},
          reason: "no-text-layer",
        });
      }
    }
  }

  const utf8Bytes = Buffer.byteLength(JSON.stringify(documents), "utf8");
  const estimatedTokens = Math.ceil(utf8Bytes / 4);
  const fitsSinglePacket = utf8Bytes <= ANALYSIS_PACKET_LIMITS.utf8Bytes;
  const totalChunks = tableChunks + textChunks + imageChunks;

  let status: MultiDocumentReadinessStatus;
  if (tableChunks === 0 && textChunks === 0) {
    status = "ocr-required";
  } else if (tabularDocumentIds.length > 0 && narrativeDocumentIds.length === 0 && ocrCandidates.length === 0) {
    status = "tabular-ready";
  } else if (tabularDocumentIds.length === 0 && narrativeDocumentIds.length > 0 && ocrCandidates.length === 0) {
    status = "narrative-ready";
  } else {
    status = "mixed-ready";
  }

  const limitations: string[] = [];
  if (ocrCandidates.length > 0) {
    limitations.push(`${ocrCandidates.length} bölüm veya görsel için OCR/görsel okuma aşaması gereklidir.`);
  }
  if (!fitsSinglePacket) {
    limitations.push(`Belgelerin toplam boyutu (${utf8Bytes} bayt) tek model paket sınırını (${ANALYSIS_PACKET_LIMITS.utf8Bytes} bayt) aşıyor; bütçeli bölüm seçimi gereklidir.`);
  }

  return {
    status,
    documentCount: documents.length,
    tabularDocumentIds,
    narrativeDocumentIds,
    ocrCandidates,
    counts: { tableChunks, textChunks, imageChunks, totalChunks },
    utf8Bytes,
    estimatedTokens,
    fitsSinglePacket,
    limitations,
  };
}

// Çoklu belgelerde hedefe en ilgili bölümleri bayt bütçesi içinde seçer; dışlanan her bölümü açıkça raporlar.
export function selectBudgetedChunks(
  rawDocuments: readonly ParsedDocument[],
  rawObjective: string,
  byteBudget: number = ANALYSIS_PACKET_LIMITS.utf8Bytes,
): BudgetedSelectionResult {
  const documents = parsedDocumentsSchema.parse(rawDocuments);
  const objective = z.string().trim().min(1).max(ANALYSIS_OBJECTIVE_MAX_LENGTH).parse(rawObjective);
  const budget = z.number().int().min(128).max(ANALYSIS_PACKET_LIMITS.utf8Bytes).parse(byteBudget);
  const terms = tokenizeObjective(objective);

  interface Candidate {
    docIndex: number;
    chunkIndex: number;
    doc: ParsedDocument;
    chunk: DocumentChunk;
    score: number;
    chunkBytes: number;
  }

  const docShellBytes = documents.map(doc => {
    const shell = { ...doc, chunks: [] };
    return Buffer.byteLength(JSON.stringify(shell), "utf8");
  });

  const candidates: Candidate[] = documents.flatMap((doc, docIndex) =>
    doc.chunks.map((chunk, chunkIndex) => ({
      docIndex,
      chunkIndex,
      doc,
      chunk,
      score: scoreChunk(chunk, terms),
      chunkBytes: Buffer.byteLength(JSON.stringify(chunk), "utf8"),
    })));

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.docIndex !== b.docIndex) return a.docIndex - b.docIndex;
    return a.chunkIndex - b.chunkIndex;
  });

  const selectedByDoc = new Map<number, Candidate[]>();
  const selected = new Set<Candidate>();
  const omittedChunks: OmittedChunkRef[] = [];
  let runningBytes = 2; // dış dizi []

  // İlk parçada boş belge kabuğu, ek parçada ise yalnız virgül gerekir.
  function trySelect(candidate: Candidate) {
    const list = selectedByDoc.get(candidate.docIndex);
    const overhead = list ? 1 : docShellBytes[candidate.docIndex] + Number(selectedByDoc.size > 0);
    const delta = overhead + candidate.chunkBytes;
    if (runningBytes + delta > budget) return false;
    if (list) list.push(candidate);
    else selectedByDoc.set(candidate.docIndex, [candidate]);
    selected.add(candidate);
    runningBytes += delta;
    return true;
  }

  // En yüksek puanlı parçası sığmayan belge, daha küçük bir parçayla da temsil edilebilir.
  for (const candidate of candidates) {
    if (!selectedByDoc.has(candidate.docIndex)) trySelect(candidate);
  }
  for (const candidate of candidates) {
    if (!selected.has(candidate) && !trySelect(candidate)) {
      omittedChunks.push({
        sourceId: candidate.doc.sourceId,
        fileName: candidate.doc.fileName,
        sha256: candidate.doc.sha256,
        chunkId: candidate.chunk.id,
        locator: candidate.chunk.locator,
      });
    }
  }

  const selectedDocuments: ParsedDocument[] = [];
  for (let docIndex = 0; docIndex < documents.length; docIndex += 1) {
    const chosen = selectedByDoc.get(docIndex);
    if (!chosen || chosen.length === 0) continue;
    chosen.sort((a, b) => a.chunkIndex - b.chunkIndex);
    selectedDocuments.push({
      ...documents[docIndex],
      chunks: chosen.map(item => item.chunk),
    });
  }

  const usedBytes = runningBytes;
  const limitations: string[] = [];
  if (omittedChunks.length > 0) {
    limitations.push(`${omittedChunks.length} bölüm bayt bütçesi nedeniyle bu paket kapsamı dışında bırakıldı; dışlanan konumlar ayrı listelenmiştir.`);
  }

  return {
    selectedDocuments,
    omittedChunks,
    usedBytes,
    budgetBytes: budget,
    limitations,
  };
}
