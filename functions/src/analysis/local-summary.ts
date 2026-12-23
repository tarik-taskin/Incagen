import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { gunzipSync, gzipSync } from "node:zlib";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { resolveAnalysisSourcePath, type LocalSummaryMeta, type ManifestEntry, type ParsedCell, type ParsedDocument, type ReportSource, type SourceLocator } from "../contracts";
import { assessDocumentReadiness, selectBudgetedChunks, tokenizeObjective, type OmittedChunkRef } from "./document-readiness";
import { hasCellValue } from "../parsing/common";
import { preparedAnalysis, preparedDocument } from "./tabular-storage";

const LOCAL_SUMMARY_LEASE_MS = 120_000;
const MAX_LOCAL_SUMMARY_ARTIFACT_BYTES = 16 * 1024 * 1024;
const MAX_SOURCE_PREVIEW_BYTES = 2 * 1024 * 1024;
const DEFAULT_BYTE_BUDGET = 24_576;
const CURRENCY_PATTERN = /\b(TRY|USD|EUR|TL)\b/gi;
const PERIOD_PATTERN = /\b((?:Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık|January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}|20\d{2}-\d{2}|\d{2}\.\d{2}\.20\d{2})\b/gi;

export interface NormalizedBBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LocalOcrRegion {
  text: string;
  confidence: number;
  bbox: NormalizedBBox;
}

export interface LocalSummaryCitation {
  sourceId: string;
  fileName: string;
  sha256: string;
  chunkId: string;
  locator: SourceLocator;
  origin?: "text-layer" | "ocr";
  textRange?: { start: number; end: number };
  rotationDegrees?: number;
  bbox?: NormalizedBBox;
}

export interface LocalSummarySentence extends LocalSummaryCitation {
  text: string;
  sources: LocalSummaryCitation[];
}

export interface LocalSummaryConflictEntry {
  value: string;
  source: LocalSummaryCitation;
}

export interface LocalSummaryConflict {
  kind: "currency-mismatch" | "period-mismatch";
  values: string[];
  sources: LocalSummaryCitation[];
  entries?: LocalSummaryConflictEntry[];
  note: string;
}

export interface LocalOmittedSource {
  sourceId: string;
  fileName: string;
  sha256: string | null;
  reason: string;
  confidence?: number;
  page?: number;
}

export interface LocalSummaryArtifact {
  schemaVersion: 1;
  analysisId: string;
  preparationAttempt?: string;
  objective: string;
  status: "ready" | "partial" | "empty";
  engine: string;
  preparedCount: number;
  summarizedDocumentCount: number;
  usedBytes: number;
  budgetBytes: number;
  summary: LocalSummarySentence[];
  conflicts: LocalSummaryConflict[];
  omittedSources: LocalOmittedSource[];
  omittedChunks: OmittedChunkRef[];
  limitations: string[];
  extractedTexts: { sourceId: string; fileName: string; sha256: string; chunkId: string; locator: SourceLocator; origin?: "text-layer" | "ocr"; text: string; regions?: LocalOcrRegion[] }[];
  provenance: { valid: boolean; errors: string[] };
  createdAt: number;
}

export interface LocalSummaryInputEntry {
  sourceId: string;
  fileName: string;
  sha256: string;
  origin: "text-layer" | "ocr" | "mixed";
  confidence: number;
  document: ParsedDocument | null;
  regionsByChunk?: Map<string, LocalOcrRegion[]>;
  errorReason?: string;
}

const runSchema = z.object({ id: z.string().uuid(), retry: z.boolean().optional() }).strict();
const getSchema = z.object({ id: z.string().uuid() }).strict();
const sourceSchema = z.object({
  id: z.string().uuid(),
  sourceId: z.string().regex(/^file-\d+$/),
  expectedSha256: z.string().regex(/^[a-f0-9]{64}$/),
  chunkId: z.string().min(1).max(200),
}).strict();

// Yalnız yerel Firebase emülatöründe çalışır; üretim ve bulut ortamında daima reddedilir.
export function assertEmulatorLocalSummaryEnabled() {
  if (process.env.FUNCTIONS_EMULATOR !== "true") {
    throw new HttpsError("failed-precondition", "Yerel özet denemesi üretim ortamında kapalıdır.");
  }
}

// Metin eşleştirme için NFKC + Türkçe küçük harf + tek boşluk normalizasyonu uygular.
export function normalizeLocalText(text: string): string {
  return String(text ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, " ")
    .trim();
}

// Hazırlanan kaynak manifestindeki SHA-256 ile ham baytların birebir eşleştiğini doğrular (aynı adlı dosya değişimi reddedilir).
export function verifySourceHashIntegrity(
  sources: readonly Pick<ReportSource, "id" | "name" | "sha256">[],
  rawBytesBySource: ReadonlyMap<string, Buffer>,
) {
  for (const source of sources) {
    const raw = rawBytesBySource.get(source.id);
    if (!raw) throw new Error(`Kaynak baytları bulunamadı: ${source.id}`);
    const actual = createHash("sha256").update(raw).digest("hex");
    if (actual !== source.sha256) {
      throw new Error(`Kaynak SHA-256 uyuşmazlığı (${source.id} / ${source.name}).`);
    }
  }
}

// Metin ve OCR kaynakları arasındaki para birimi veya dönem çelişkilerini tüm destekleyici kaynak konumlarıyla toplar.
function detectConflicts(documents: readonly ParsedDocument[]): LocalSummaryConflict[] {
  const currencies = new Map<string, LocalSummaryCitation[]>();
  const periods = new Map<string, LocalSummaryCitation[]>();
  for (const doc of documents) {
    for (const chunk of doc.chunks) {
      const text = chunk.text ?? "";
      const origin: "text-layer" | "ocr" = chunk.id.includes(":ocr:") ? "ocr" : "text-layer";
      for (const match of text.matchAll(CURRENCY_PATTERN)) {
        const token = match[1].toUpperCase() === "TL" ? "TRY" : match[1].toUpperCase();
        const idx = match.index ?? 0;
        const list = currencies.get(token) ?? [];
        if (!list.some(item => item.sourceId === doc.sourceId && item.chunkId === chunk.id && item.textRange?.start === idx)) {
          list.push({
            sourceId: doc.sourceId,
            fileName: doc.fileName,
            sha256: doc.sha256,
            chunkId: chunk.id,
            locator: chunk.locator,
            origin,
            textRange: { start: idx, end: idx + match[0].length },
          });
          currencies.set(token, list);
        }
      }
      for (const match of text.matchAll(PERIOD_PATTERN)) {
        const token = match[1].trim();
        const idx = match.index ?? 0;
        const list = periods.get(token) ?? [];
        if (!list.some(item => item.sourceId === doc.sourceId && item.chunkId === chunk.id && item.textRange?.start === idx)) {
          list.push({
            sourceId: doc.sourceId,
            fileName: doc.fileName,
            sha256: doc.sha256,
            chunkId: chunk.id,
            locator: chunk.locator,
            origin,
            textRange: { start: idx, end: idx + match[0].length },
          });
          periods.set(token, list);
        }
      }
    }
  }
  const conflicts: LocalSummaryConflict[] = [];
  if (currencies.size > 1) {
    const entries = [...currencies.entries()].flatMap(([value, list]) => list.map(source => ({ value, source })));
    conflicts.push({
      kind: "currency-mismatch",
      values: [...currencies.keys()],
      sources: entries.map(item => item.source),
      entries,
      note: "Kaynaklarda farklı para birimleri yer alıyor; tutarlar ortak birim doğrulanmadan birleştirilmez.",
    });
  }
  if (periods.size > 1) {
    const entries = [...periods.entries()].flatMap(([value, list]) => list.map(source => ({ value, source })));
    conflicts.push({
      kind: "period-mismatch",
      values: [...periods.keys()],
      sources: entries.map(item => item.source),
      entries,
      note: "Kaynaklarda farklı tarih veya dönem ifadeleri bulunuyor; tek dönem varsayımı yapılmaz.",
    });
  }
  return conflicts;
}

// Normalleştirilmiş OCR kutu koordinatlarının sayfa sınırları içinde ve sonlu olduğunu doğrular.
function isValidNormalizedBBox(bbox: NormalizedBBox): boolean {
  const vals = [bbox.x, bbox.y, bbox.width, bbox.height];
  return vals.every(v => typeof v === "number" && Number.isFinite(v))
    && bbox.x >= 0
    && bbox.y >= 0
    && bbox.width > 0
    && bbox.height > 0
    && bbox.x + bbox.width <= 1 + 1e-6
    && bbox.y + bbox.height <= 1 + 1e-6;
}

// İki normalleştirilmiş OCR kutusunun alan kesişimi olup olmadığını kontrol eder.
function bboxesIntersect(a: NormalizedBBox, b: NormalizedBBox): boolean {
  const xOverlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const yOverlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return xOverlap > 0 && yOverlap > 0;
}

// Özet cümlelerinin her birinin doğru belge kimliği, SHA-256, konum, köken, metin aralığı ve OCR kutusuyla eşleştiğini doğrular.
export function verifyLocalSummaryProvenance(
  summary: readonly LocalSummarySentence[],
  documents: readonly ParsedDocument[],
  regionsByChunk?: ReadonlyMap<string, readonly LocalOcrRegion[]>,
) {
  const byId = new Map(documents.map(doc => [doc.sourceId, doc]));
  const errors: string[] = [];
  for (const sentence of summary) {
    const refs = sentence.sources.length ? sentence.sources : [sentence];
    for (const ref of refs) {
      const doc = byId.get(ref.sourceId);
      if (!doc) {
        errors.push(`Bilinmeyen kaynak: ${ref.sourceId}`);
        continue;
      }
      if (doc.sha256 !== ref.sha256) {
        errors.push(`SHA-256 uyuşmazlığı: ${ref.sourceId}`);
        continue;
      }
      const chunk = doc.chunks.find(c => c.id === ref.chunkId);
      if (!chunk || JSON.stringify(chunk.locator) !== JSON.stringify(ref.locator)) {
        errors.push(`Konum uyuşmazlığı: ${ref.sourceId}/${ref.chunkId}`);
        continue;
      }
      const expectedOrigin: "text-layer" | "ocr" = chunk.id.includes(":ocr:") ? "ocr" : "text-layer";
      if (ref.origin && ref.origin !== expectedOrigin) {
        errors.push(`Köken uyuşmazlığı: ${ref.sourceId}/${ref.chunkId}`);
        continue;
      }
      if (ref.bbox && !isValidNormalizedBBox(ref.bbox)) {
        errors.push(`Geçersiz OCR kutu koordinatı: ${ref.sourceId}/${ref.chunkId}`);
        continue;
      }
      // 171-173: Belge ve parça anahtarlı (sourceId::chunkId) gerçek OCR bölgesi doğrulaması; bölgesi olmayan kutu reddedilir.
      const chunkRegions = ref.bbox
        ? (regionsByChunk?.get(`${ref.sourceId}::${ref.chunkId}`) ?? regionsByChunk?.get(ref.chunkId))
        : undefined;
      if (ref.bbox && regionsByChunk) {
        if (!chunkRegions?.length) {
          errors.push(`OCR bölgesi bulunamadı: ${ref.sourceId}/${ref.chunkId}`);
          continue;
        }
        const needle = normalizeLocalText(sentence.text);
        const matchesRegion = chunkRegions.some(region =>
          bboxesIntersect(ref.bbox!, region.bbox)
          && (normalizeLocalText(region.text).includes(needle) || needle.includes(normalizeLocalText(region.text))),
        );
        if (!matchesRegion) {
          errors.push(`OCR kutusu metin bölgesiyle eşleşmiyor: ${ref.sourceId}/${ref.chunkId}`);
          continue;
        }
      }
      const rawText = chunk.text ?? "";
      if (ref.textRange !== undefined) {
        const { start, end } = ref.textRange;
        if (
          !Number.isInteger(start)
          || !Number.isInteger(end)
          || start < 0
          || end <= start
          || end > rawText.length
        ) {
          errors.push(`Geçersiz metin aralığı: ${ref.sourceId}/${ref.chunkId}`);
          continue;
        }
        const sliced = rawText.slice(start, end);
        if (!normalizeLocalText(sliced).includes(normalizeLocalText(sentence.text))) {
          errors.push(`Metin aralığı dayanağı eşleşmedi: ${ref.sourceId}/${ref.chunkId}`);
          continue;
        }
      } else if (!normalizeLocalText(rawText).includes(normalizeLocalText(sentence.text))) {
        errors.push(`Metin dayanağı bulunamadı: ${ref.sourceId}/${ref.chunkId}`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

// OCR ve metin parçalarından yinelenen iddiaları kaynaklarıyla birleştiren kaynaklı yerel özet üretir.
export function buildLocalGroundedSummaryFromEntries({
  analysisId,
  preparationAttempt,
  objective,
  engine,
  entries,
  byteBudget = DEFAULT_BYTE_BUDGET,
  minOcrConfidence = 0.65,
  maxSentences = 5,
}: {
  analysisId: string;
  preparationAttempt?: string;
  objective: string;
  engine: string;
  entries: readonly LocalSummaryInputEntry[];
  byteBudget?: number;
  minOcrConfidence?: number;
  maxSentences?: number;
}): LocalSummaryArtifact {
  const preparedCount = entries.length;
  const usableDocs: ParsedDocument[] = [];
  const omittedSources: LocalOmittedSource[] = [];
  const regionsByChunkKey = new Map<string, LocalOcrRegion[]>();

  for (const entry of entries) {
    const doc = entry.document;
    const textChunks = (doc?.chunks ?? []).filter(c => c.kind === "text" && typeof c.text === "string" && c.text.trim().length > 0);
    if (!doc || textChunks.length === 0) {
      omittedSources.push({ sourceId: entry.sourceId, fileName: entry.fileName, sha256: entry.sha256, reason: entry.errorReason ?? "empty-ocr" });
      continue;
    }
    if (entry.origin === "ocr" && entry.confidence < minOcrConfidence) {
      omittedSources.push({ sourceId: doc.sourceId, fileName: doc.fileName, sha256: doc.sha256, reason: "low-ocr-confidence", confidence: entry.confidence });
      continue;
    }
    usableDocs.push({ ...doc, chunks: textChunks });
    if (entry.regionsByChunk) {
      for (const [chunkId, regions] of entry.regionsByChunk.entries()) {
        regionsByChunkKey.set(`${doc.sourceId}::${chunkId}`, regions);
      }
    }
  }

  if (usableDocs.length === 0) {
    return {
      schemaVersion: 1,
      analysisId,
      ...(preparationAttempt ? { preparationAttempt } : {}),
      objective,
      status: "empty",
      engine,
      preparedCount,
      summarizedDocumentCount: 0,
      usedBytes: 0,
      budgetBytes: byteBudget,
      summary: [],
      conflicts: [],
      omittedSources,
      omittedChunks: [],
      limitations: ["Okunabilir veya doğrulanabilir metin kaynağı bulunamadı."],
      extractedTexts: [],
      provenance: { valid: true, errors: [] },
      createdAt: Date.now(),
    };
  }

  const readiness = assessDocumentReadiness(usableDocs);
  const budgeted = selectBudgetedChunks(usableDocs, objective, byteBudget);
  const terms = tokenizeObjective(objective);
  const merged = new Map<string, { text: string; primary: LocalSummaryCitation; sources: LocalSummaryCitation[]; score: number; order: number }>();
  let order = 0;

  for (const doc of budgeted.selectedDocuments) {
    for (const chunk of doc.chunks) {
      const rawChunkText = chunk.text ?? "";
      const chunkOrigin: "text-layer" | "ocr" = chunk.id.includes(":ocr:") ? "ocr" : "text-layer";
      const chunkRegions = regionsByChunkKey.get(`${doc.sourceId}::${chunk.id}`) ?? [];
      const lines = rawChunkText.split(/\r?\n|(?<=[.!?。！？])\s+/).map(s => s.trim()).filter(s => s.length >= 6);
      let searchCursor = 0;
      for (const line of lines) {
        const rangeStart = rawChunkText.indexOf(line, searchCursor);
        const start = rangeStart >= 0 ? rangeStart : Math.max(0, rawChunkText.indexOf(line));
        const end = start + line.length;
        if (rangeStart >= 0) searchCursor = end;
        const folded = normalizeLocalText(line);
        let score = 0;
        for (const term of terms) {
          if (folded.includes(term)) score += term.length >= 4 ? 2 : 1;
        }
        const matchedRegion = chunkRegions.find(r => normalizeLocalText(r.text).includes(folded) || folded.includes(normalizeLocalText(r.text)));
        const citation: LocalSummaryCitation = {
          sourceId: doc.sourceId,
          fileName: doc.fileName,
          sha256: doc.sha256,
          chunkId: chunk.id,
          locator: chunk.locator,
          origin: chunkOrigin,
          textRange: { start, end },
          ...(matchedRegion ? { bbox: matchedRegion.bbox } : {}),
        };
        const prev = merged.get(folded);
        if (prev) {
          if (!prev.sources.some(s => s.sourceId === citation.sourceId && s.chunkId === citation.chunkId)) {
            prev.sources.push(citation);
          }
          prev.score = Math.max(prev.score, score);
        } else {
          merged.set(folded, { text: line, primary: citation, sources: [citation], score, order: order++ });
        }
      }
    }
  }

  const candidates = [...merged.values()].sort((a, b) => (b.score !== a.score ? b.score - a.score : a.order - b.order));
  const picked: typeof candidates = [];
  const seenDocs = new Set<string>();
  for (const item of candidates) {
    if (!seenDocs.has(item.primary.sourceId) && picked.length < maxSentences) {
      seenDocs.add(item.primary.sourceId);
      picked.push(item);
    }
  }
  for (const item of candidates) {
    if (picked.length >= maxSentences) break;
    if (!picked.includes(item)) picked.push(item);
  }

  const summary: LocalSummarySentence[] = picked.map(item => ({
    text: item.text,
    ...item.primary,
    sources: item.sources,
  }));
  const conflicts = detectConflicts(budgeted.selectedDocuments);
  const provenance = verifyLocalSummaryProvenance(summary, budgeted.selectedDocuments, regionsByChunkKey.size > 0 ? regionsByChunkKey : undefined);
  const extractedTexts = budgeted.selectedDocuments.flatMap(doc => doc.chunks.map(chunk => ({
    sourceId: doc.sourceId,
    fileName: doc.fileName,
    sha256: doc.sha256,
    chunkId: chunk.id,
    locator: chunk.locator,
    origin: (chunk.id.includes(":ocr:") ? "ocr" : "text-layer") as "ocr" | "text-layer",
    text: chunk.text ?? "",
    ...(regionsByChunkKey.has(`${doc.sourceId}::${chunk.id}`) ? { regions: regionsByChunkKey.get(`${doc.sourceId}::${chunk.id}`) } : {}),
  })));
  const limitations = [
    ...readiness.limitations,
    ...budgeted.limitations,
    ...(omittedSources.length ? [`${omittedSources.length} kaynak okunamadığı veya düşük OCR doğruluğu nedeniyle kapsam dışı bırakıldı.`] : []),
    ...conflicts.map(c => c.note),
  ];

  return {
    schemaVersion: 1,
    analysisId,
    ...(preparationAttempt ? { preparationAttempt } : {}),
    objective,
    status: omittedSources.length > 0 || budgeted.omittedChunks.length > 0 ? "partial" : "ready",
    engine,
    preparedCount,
    summarizedDocumentCount: budgeted.selectedDocuments.length,
    usedBytes: budgeted.usedBytes,
    budgetBytes: budgeted.budgetBytes,
    summary,
    conflicts,
    omittedSources,
    omittedChunks: budgeted.omittedChunks,
    limitations,
    extractedTexts,
    provenance,
    createdAt: Date.now(),
  };
}

// Özet bağlantısı tıklandığında SHA-256 ve konum eşliğini doğrulayarak görsel/metin önizleme verisi döner.
export function resolveLocalSummarySourceSlice(
  artifact: LocalSummaryArtifact,
  sourceMeta: ReportSource | undefined,
  rawBytes: Buffer | undefined,
  request: { sourceId: string; expectedSha256: string; chunkId: string },
) {
  if (!sourceMeta) {
    throw new HttpsError("not-found", "Kaynak belge kayıtta bulunamadı.");
  }
  if (sourceMeta.sha256 !== request.expectedSha256) {
    throw new HttpsError("failed-precondition", "Kaynak belgenin SHA-256 özeti özet bağlantısıyla eşleşmiyor.");
  }
  const matched = artifact.extractedTexts.find(item => item.sourceId === request.sourceId && item.chunkId === request.chunkId);
  if (!matched || matched.sha256 !== request.expectedSha256) {
    throw new HttpsError("not-found", "İstenen kaynak konumu veya parçası özet kaydında bulunamadı.");
  }
  let imageDataUrl: string | null = null;
  if (rawBytes && /^image\/(png|jpeg|webp)$/.test(sourceMeta.detectedMime) && rawBytes.length <= MAX_SOURCE_PREVIEW_BYTES) {
    const actualHash = createHash("sha256").update(rawBytes).digest("hex");
    if (actualHash !== request.expectedSha256) {
      throw new HttpsError("failed-precondition", "Depolanan kaynak dosyanın bütünlüğü özet kaydıyla eşleşmiyor.");
    }
    imageDataUrl = `data:${sourceMeta.detectedMime};base64,${rawBytes.toString("base64")}`;
  }
  return {
    sourceId: matched.sourceId,
    fileName: matched.fileName,
    sha256: matched.sha256,
    detectedMime: sourceMeta.detectedMime,
    chunkId: matched.chunkId,
    locator: matched.locator,
    text: matched.text,
    regions: matched.regions ?? [],
    imageDataUrl,
  };
}

interface HostOcrPage {
  page: number;
  width: number;
  height: number;
  rotation?: 0 | 90 | 180 | 270;
  text: string;
  regions: LocalOcrRegion[];
}

interface HostOcrResult {
  status: string;
  engine: string;
  error?: string | null;
  pages: HostOcrPage[];
}

// Yerel emülatör içinde host OCR aracını (macOS Apple Vision veya Linux Tesseract) çağırır; üretimde çağrılmaz.
function runEmulatorHostOcr(filePath: string, onlyPages?: number[]): HostOcrResult {
  if (process.env.INCAGEN_LOCAL_OCR_SIMULATE_FAILURE === "1") {
    return { status: "engine-missing", engine: "simulated-failure", error: "Simüle edilen yerel OCR hatası.", pages: [] };
  }
  const swiftCandidates = [
    resolve(process.cwd(), "scripts/ocr-vision.swift"),
    resolve(process.cwd(), "../scripts/ocr-vision.swift"),
  ];
  const swiftScript = swiftCandidates.find(p => existsSync(p));
  if (process.platform === "darwin" && swiftScript) {
    const binPath = "/tmp/incagen-ocr-vision-bin";
    const needsCompile = !existsSync(binPath) || statSync(swiftScript).mtimeMs > statSync(binPath).mtimeMs;
    if (needsCompile) {
      spawnSync("swiftc", ["-module-cache-path", "/tmp/swift-module-cache", swiftScript, "-o", binPath], {
        encoding: "utf8",
        timeout: 60_000,
      });
    }
    const useCompiled = existsSync(binPath);
    const cmd = useCompiled ? binPath : "swift";
    const args = useCompiled
      ? [filePath, "tr-TR,en-US", ...(onlyPages?.length ? [onlyPages.join(",")] : [])]
      : ["-module-cache-path", "/tmp/swift-module-cache", swiftScript, filePath, "tr-TR,en-US", ...(onlyPages?.length ? [onlyPages.join(",")] : [])];
    const res = spawnSync(cmd, args, { encoding: "utf8", timeout: 60_000 });
    if (res.status === 0 && res.stdout?.trim()) {
      try { return JSON.parse(res.stdout.trim()) as HostOcrResult; } catch { /* fall through */ }
    }
    return { status: "engine-missing", engine: "apple-vision", error: "Apple Vision yerel OCR çalıştırılamadı.", pages: [] };
  }
  // Linux veya swift yoksa tesseract CLI dener.
  const probe = spawnSync("tesseract", ["--version"], { encoding: "utf8", timeout: 5_000 });
  if (probe.error || probe.status !== 0) {
    return { status: "engine-missing", engine: "tesseract", error: "Yerel OCR motoru kurulu değil.", pages: [] };
  }
  const langProbe = spawnSync("tesseract", ["--list-langs"], { encoding: "utf8", timeout: 5_000 });
  const langs = String(langProbe.stdout ?? "").split(/\r?\n/).map(s => s.trim());
  const langArg = langs.includes("tur") && langs.includes("eng") ? "tur+eng" : langs.includes("eng") ? "eng" : "";
  if (!langArg) return { status: "language-missing", engine: "tesseract", error: "Tesseract dil paketi eksik.", pages: [] };

  const ext = extname(filePath).toLowerCase();
  const runSingleImage = (imgPath: string, pageNum: number): HostOcrPage | null => {
    const tsv = spawnSync("tesseract", [imgPath, "stdout", "-l", langArg, "--psm", "6", "tsv"], { encoding: "utf8", timeout: 25_000 });
    if (tsv.status !== 0) return null;
    const rows = String(tsv.stdout ?? "").split(/\r?\n/).slice(1);
    const lines = new Map<string, { words: string[]; confs: number[]; minX: number; minY: number; maxX: number; maxY: number }>();
    let pageW = 1000;
    let pageH = 1000;
    for (const row of rows) {
      const cols = row.split("\t");
      if (cols.length < 12) continue;
      const lvl = Number(cols[0]);
      if (lvl === 1) {
        pageW = Math.max(1, Number(cols[8]) || 1000);
        pageH = Math.max(1, Number(cols[9]) || 1000);
        continue;
      }
      if (lvl !== 5) continue;
      const word = cols.slice(11).join("\t").trim();
      if (!word) continue;
      const key = `${cols[1]}:${cols[2]}:${cols[3]}:${cols[4]}`;
      const left = Number(cols[6]);
      const top = Number(cols[7]);
      const w = Number(cols[8]);
      const h = Number(cols[9]);
      const conf = Math.max(0, Math.min(1, (Number(cols[10]) || 0) / 100));
      const item = lines.get(key) ?? { words: [], confs: [], minX: left, minY: top, maxX: left + w, maxY: top + h };
      item.words.push(word);
      item.confs.push(conf);
      item.minX = Math.min(item.minX, left);
      item.minY = Math.min(item.minY, top);
      item.maxX = Math.max(item.maxX, left + w);
      item.maxY = Math.max(item.maxY, top + h);
      lines.set(key, item);
    }
    const regions: LocalOcrRegion[] = [];
    const textLines: string[] = [];
    for (const item of lines.values()) {
      const text = item.words.join(" ").trim();
      if (!text) continue;
      textLines.push(text);
      const x = Number(Math.max(0, Math.min(1, item.minX / pageW)).toFixed(4));
      const y = Number(Math.max(0, Math.min(1, item.minY / pageH)).toFixed(4));
      regions.push({
        text,
        confidence: Number((item.confs.reduce((a, b) => a + b, 0) / item.confs.length).toFixed(4)),
        bbox: {
          x, y,
          width: Number(Math.max(0.001, Math.min(1 - x, (item.maxX - item.minX) / pageW)).toFixed(4)),
          height: Number(Math.max(0.001, Math.min(1 - y, (item.maxY - item.minY) / pageH)).toFixed(4)),
        },
      });
    }
    return { page: pageNum, width: pageW, height: pageH, text: textLines.join("\n"), regions };
  };

  if (ext === ".pdf") {
    const pdfTmp = mkdtempSync(join(tmpdir(), "incagen-emu-pdf-"));
    try {
      const pagesOut: HostOcrPage[] = [];
      const targets = onlyPages?.length ? onlyPages : [1];
      for (const pageNum of targets) {
        const prefix = join(pdfTmp, `p-${pageNum}`);
        const ppm = spawnSync("pdftoppm", ["-png", "-r", "200", "-f", String(pageNum), "-l", String(pageNum), filePath, prefix], { encoding: "utf8", timeout: 20_000 });
        if (ppm.status !== 0) continue;
        const imgName = readdirSync(pdfTmp).find(n => n.startsWith(`p-${pageNum}-`) && n.endsWith(".png"));
        if (!imgName) continue;
        const page = runSingleImage(join(pdfTmp, imgName), pageNum);
        if (page) pagesOut.push(page);
      }
      const hasText = pagesOut.some(p => p.text.trim().length > 0);
      return { status: hasText ? "ok" : "empty-ocr", engine: "tesseract", pages: pagesOut };
    } finally {
      rmSync(pdfTmp, { recursive: true, force: true });
    }
  }
  const page = runSingleImage(filePath, 1);
  const hasText = Boolean(page && page.text.trim().length > 0);
  return { status: hasText ? "ok" : "empty-ocr", engine: "tesseract", pages: page ? [page] : [] };
}

const emulatorCallOptions = { region: "europe-west1", timeoutSeconds: 180, memory: "1GiB" as const };

// Önceki düz dosyayı okuyabilir; yeni denemeler yarışan yazmaları ayrı nesnelerde tutar.
function summaryArtifactPath(uid: string, id: string, attemptId?: string) {
  const prefix = `derived/${uid}/analyses/${id}/local-summary-v1`;
  return attemptId ? `${prefix}/${attemptId}.json.gz` : `${prefix}.json.gz`;
}

// Tekrar kullanım, geçmiş ve kaynak önizlemesi aynı kayıt, hazırlık sürümü ve içerik bütünlüğü denetiminden geçer.
async function readSavedLocalSummary(uid: string, id: string, meta?: LocalSummaryMeta, currentPreparationAttempt?: string) {
  if (!meta?.artifactPath || !meta.artifactSha256 || meta.status === "running" || meta.status === "failed") {
    throw new HttpsError("not-found", "Kayıtlı yerel özet bulunamadı.");
  }
  if (meta.preparationAttempt && currentPreparationAttempt && meta.preparationAttempt !== currentPreparationAttempt) {
    throw new HttpsError("failed-precondition", "Hazırlık sürümü değiştiği için önceki yerel özet geçersiz.");
  }
  try {
    if (meta.artifactPath !== summaryArtifactPath(uid, id) && meta.artifactPath !== summaryArtifactPath(uid, id, z.uuid().parse(meta.attemptId))) {
      throw new Error("summary-path-mismatch");
    }
    const file = getStorage().bucket().file(meta.artifactPath);
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size);
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_LOCAL_SUMMARY_ARTIFACT_BYTES) throw new Error("summary-size");
    const [gzip] = await file.download();
    const raw = gunzipSync(gzip, { maxOutputLength: MAX_LOCAL_SUMMARY_ARTIFACT_BYTES });
    if (createHash("sha256").update(raw).digest("hex") !== meta.artifactSha256) throw new Error("summary-hash-mismatch");
    const artifact = JSON.parse(raw.toString("utf8")) as LocalSummaryArtifact;
    if (
      artifact.schemaVersion !== 1
      || artifact.analysisId !== id
      || artifact.status !== meta.status
      || !artifact.provenance.valid
      || (artifact.preparationAttempt && currentPreparationAttempt && artifact.preparationAttempt !== currentPreparationAttempt)
    ) {
      throw new Error("summary-context-mismatch");
    }
    return artifact;
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("failed-precondition", "Kayıtlı yerel özet bütünlüğü doğrulanamadı.");
  }
}

// Yalnız yerel emülatörde hazırlanmış kaynaklardan idempotent kaynaklı yerel özet üretir ve saklar.
export const runLocalGroundedSummary = onCall(emulatorCallOptions, async request => {
  assertEmulatorLocalSummaryEnabled();
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Lütfen giriş yapın.");
  const parsed = runSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Geçersiz analiz kimliği.");

  const db = getFirestore();
  const bucket = getStorage().bucket();
  const ref = db.doc(`users/${uid}/analyses/${parsed.data.id}`);
  const attemptId = randomUUID();
  const artifactPath = summaryArtifactPath(uid, parsed.data.id, attemptId);
  const startedAt = Date.now();

  const lock = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Analiz bulunamadı.");
    const data = snap.data()!;
    const preparation = z.uuid().safeParse(data.artifactAttempt);
    if (data.status !== "completed" || !data.report?.sources?.length || !preparation.success) {
      throw new HttpsError("failed-precondition", "Özet denemesi için belgelerin hazırlığı tamamlanmış olmalıdır.");
    }
    const existing = data.localSummary as LocalSummaryMeta | undefined;
    if (
      existing
      && (existing.status === "ready" || existing.status === "partial" || existing.status === "empty")
      && existing.artifactPath
      && (!existing.preparationAttempt || existing.preparationAttempt === preparation.data)
      && !parsed.data.retry
    ) {
      return { action: "reuse" as const, meta: existing, preparationAttempt: preparation.data };
    }
    if (existing?.status === "running" && startedAt - existing.startedAt < LOCAL_SUMMARY_LEASE_MS) {
      return { action: "wait" as const };
    }
    const nextMeta: LocalSummaryMeta = {
      version: 1,
      status: "running",
      attemptId,
      attempts: (existing?.attempts ?? 0) + 1,
      startedAt,
      preparationAttempt: preparation.data,
      error: null,
    };
    tx.update(ref, { localSummary: nextMeta, updatedAt: startedAt });
    return {
      action: "run" as const,
      objective: String(data.objective ?? data.title ?? ""),
      sources: data.report.sources as ReportSource[],
      manifest: data.manifest as Record<string, ManifestEntry> | undefined,
      preparationAttempt: preparation.data,
      previous: existing,
    };
  });

  if (lock.action === "reuse") {
    const artifact = await readSavedLocalSummary(uid, parsed.data.id, lock.meta, lock.preparationAttempt);
    return { id: parsed.data.id, reused: true, artifact };
  }
  if (lock.action === "wait") {
    return { id: parsed.data.id, reused: false, running: true };
  }

  const tmpDir = mkdtempSync(join(tmpdir(), "incagen-local-sum-"));
  try {
    const rawBytesBySource = new Map<string, Buffer>();
    const entries: LocalSummaryInputEntry[] = [];
    let engineUsed = "text-layer";

    for (const source of lock.sources) {
      const [rawBytes] = await bucket.file(resolveAnalysisSourcePath(uid, parsed.data.id, source.id, lock.manifest)).download();
      rawBytesBySource.set(source.id, rawBytes);
    }
    verifySourceHashIntegrity(lock.sources, rawBytesBySource);

    for (const source of lock.sources) {
      const rawBytes = rawBytesBySource.get(source.id)!;
      const parsedDoc = await preparedDocument(uid, parsed.data.id, lock.preparationAttempt, source).catch((error: unknown) => {
        if (error && typeof error === "object" && "code" in error && error.code === 404) return null;
        throw error;
      });
      if (!parsedDoc) {
        entries.push({ sourceId: source.id, fileName: source.name, sha256: source.sha256, origin: "text-layer", confidence: 0, document: null, errorReason: "missing-derived" });
        continue;
      }
      const textChunks = parsedDoc.chunks.filter(c => c.kind === "text" && (c.text ?? "").trim().length > 0);
      const isImage = parsedDoc.category === "Görsel";
      const isPdf = parsedDoc.extension === "pdf";

      if (isImage) {
        const tmpFile = join(tmpDir, `${source.id}.${parsedDoc.extension}`);
        writeFileSync(tmpFile, rawBytes);
        const ocr = runEmulatorHostOcr(tmpFile);
        engineUsed = ocr.engine;
        if (ocr.status === "engine-missing" || ocr.status === "language-missing") {
          throw new HttpsError("unavailable", ocr.error || "Yerel OCR motoru bu ortamda hazır değil.");
        }
        const page = ocr.pages?.[0];
        if (ocr.status !== "ok" || !page?.text?.trim()) {
          entries.push({ sourceId: source.id, fileName: source.name, sha256: source.sha256, origin: "ocr", confidence: 0, document: null, errorReason: ocr.status });
          continue;
        }
        const chunkId = `${source.id}:ocr:image-1`;
        const normalizedRegions = normalizeOcrPageRegions(page.regions, page.rotation);
        const avgConf = normalizedRegions.length ? normalizedRegions.reduce((s, r) => s + r.confidence, 0) / normalizedRegions.length : 0.9;
        const regionsByChunk = new Map([[chunkId, normalizedRegions]]);
        entries.push({
          sourceId: source.id,
          fileName: source.name,
          sha256: source.sha256,
          origin: "ocr",
          confidence: Number(avgConf.toFixed(4)),
          regionsByChunk,
          document: { ...parsedDoc, chunks: [{ id: chunkId, kind: "text", locator: { section: "tam-görsel" }, text: page.text }] },
        });
        continue;
      }

      if (isPdf) {
        const totalPages = parsedDoc.metadata.pages ?? 1;
        const textPages = new Set(textChunks.map(c => c.locator.page).filter((p): p is number => typeof p === "number"));
        const missingPages = Array.from({ length: totalPages }, (_, i) => i + 1).filter(p => !textPages.has(p));
        if (missingPages.length > 0) {
          const tmpFile = join(tmpDir, `${source.id}.pdf`);
          writeFileSync(tmpFile, rawBytes);
          const ocr = runEmulatorHostOcr(tmpFile, missingPages);
          engineUsed = ocr.engine;
          if (ocr.status === "engine-missing" || ocr.status === "language-missing") {
            throw new HttpsError("unavailable", ocr.error || "Yerel OCR motoru bu ortamda hazır değil.");
          }
          const extraChunks = [...parsedDoc.chunks];
          const regionsByChunk = new Map<string, LocalOcrRegion[]>();
          const confs: number[] = [];
          for (const page of ocr.pages ?? []) {
            if (!page.text.trim()) continue;
            const cid = `${source.id}:ocr:page-${page.page}`;
            const normalizedRegions = normalizeOcrPageRegions(page.regions, page.rotation);
            extraChunks.push({ id: cid, kind: "text", locator: { page: page.page }, text: page.text });
            regionsByChunk.set(cid, normalizedRegions);
            for (const r of normalizedRegions) confs.push(r.confidence);
          }
          const avgConf = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : (textChunks.length ? 1 : 0);
          entries.push({
            sourceId: source.id,
            fileName: source.name,
            sha256: source.sha256,
            origin: textChunks.length > 0 ? "mixed" : "ocr",
            confidence: Number(avgConf.toFixed(4)),
            regionsByChunk,
            document: extraChunks.some(c => c.kind === "text" && (c.text ?? "").trim()) ? { ...parsedDoc, chunks: extraChunks } : null,
            errorReason: ocr.status === "ok" ? undefined : ocr.status,
          });
          continue;
        }
      }

      entries.push({
        sourceId: source.id,
        fileName: source.name,
        sha256: source.sha256,
        origin: "text-layer",
        confidence: 1,
        document: textChunks.length ? parsedDoc : null,
        errorReason: textChunks.length ? undefined : "no-text-chunks",
      });
    }

    const artifact = buildLocalGroundedSummaryFromEntries({
      analysisId: parsed.data.id,
      preparationAttempt: lock.preparationAttempt,
      objective: lock.objective,
      engine: engineUsed,
      entries,
    });
    if (!artifact.provenance.valid) {
      throw new HttpsError("internal", "Özet kaynak doğrulaması başarısız oldu.");
    }
    const serialized = Buffer.from(JSON.stringify(artifact), "utf8");
    if (serialized.length > MAX_LOCAL_SUMMARY_ARTIFACT_BYTES) throw new HttpsError("resource-exhausted", "Yerel özet kapsamı çok büyük.");
    const artifactSha256 = createHash("sha256").update(serialized).digest("hex");
    await bucket.file(artifactPath).save(gzipSync(serialized), {
      resumable: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType: "application/gzip", cacheControl: "private, no-store", metadata: { sha256: artifactSha256 } },
    });
    const finishedAt = Date.now();
    const committed = await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      const data = current.data();
      const meta = data?.localSummary as LocalSummaryMeta | undefined;
      if (meta?.attemptId !== attemptId || data?.status !== "completed" || data.artifactAttempt !== lock.preparationAttempt) return false;
      tx.update(ref, {
        localSummary: {
          ...meta,
          status: artifact.status,
          finishedAt,
          preparationAttempt: lock.preparationAttempt,
          engine: engineUsed,
          artifactPath,
          artifactSha256,
          error: null,
        },
        updatedAt: finishedAt,
      });
      return true;
    });
    if (!committed) throw new HttpsError("aborted", "Hazırlık değişti veya silindi; yerel özet kaydedilmedi.");
    const previousPath = lock.previous?.artifactPath;
    if (previousPath && (previousPath === summaryArtifactPath(uid, parsed.data.id)
      || (z.uuid().safeParse(lock.previous?.attemptId).success && previousPath === summaryArtifactPath(uid, parsed.data.id, lock.previous?.attemptId)))) {
      await bucket.file(previousPath).delete({ ignoreNotFound: true }).catch(() => undefined);
    }
    return { id: parsed.data.id, reused: false, artifact };
  } catch (error) {
    const finishedAt = Date.now();
    const message = error instanceof Error ? error.message : "Yerel özet üretilemedi.";
    const cleanup = await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      const data = current.data();
      const meta = data?.localSummary as LocalSummaryMeta | undefined;
      if (meta?.artifactPath === artifactPath) return false;
      if (meta?.attemptId === attemptId && data?.status === "completed") {
        tx.update(ref, {
          localSummary: { ...meta, status: "failed", finishedAt, error: message },
          updatedAt: finishedAt,
        });
      }
      return true;
    }).catch(() => false);
    if (cleanup) await bucket.file(artifactPath).delete({ ignoreNotFound: true }).catch(() => undefined);
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("failed-precondition", message);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Kaydedilmiş yerel özet artefaktını yalnızca analiz sahibine döner (yenilemede yeniden OCR çalıştırmaz).
export const getLocalGroundedSummary = onCall(emulatorCallOptions, async request => {
  assertEmulatorLocalSummaryEnabled();
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Lütfen giriş yapın.");
  const parsed = getSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Geçersiz analiz kimliği.");

  const snap = await getFirestore().doc(`users/${uid}/analyses/${parsed.data.id}`).get();
  if (!snap.exists) throw new HttpsError("not-found", "Analiz bulunamadı.");
  const data = snap.data()!;
  return {
    id: parsed.data.id,
    artifact: await readSavedLocalSummary(uid, parsed.data.id, data.localSummary as LocalSummaryMeta | undefined, data.artifactAttempt as string | undefined),
  };
});

// Özet cümlesinden tıklanan kaynak görsel bölgesini veya belge sayfasını sahiplik ve SHA-256 doğrulamasıyla döner.
export const getLocalSummarySource = onCall(emulatorCallOptions, async request => {
  assertEmulatorLocalSummaryEnabled();
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Lütfen giriş yapın.");
  const parsed = sourceSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Geçersiz kaynak isteği.");

  const snap = await getFirestore().doc(`users/${uid}/analyses/${parsed.data.id}`).get();
  if (!snap.exists) throw new HttpsError("not-found", "Analiz bulunamadı.");
  const data = snap.data()!;
  const artifact = await readSavedLocalSummary(uid, parsed.data.id, data.localSummary as LocalSummaryMeta | undefined, data.artifactAttempt as string | undefined);
  const bucket = getStorage().bucket();
  const sourceMeta = (data.report?.sources as ReportSource[] | undefined)?.find(s => s.id === parsed.data.sourceId);
  let rawBytes: Buffer | undefined;
  if (sourceMeta && /^image\//.test(sourceMeta.detectedMime)) {
    const [dl] = await bucket.file(resolveAnalysisSourcePath(uid, parsed.data.id, parsed.data.sourceId, data.manifest as Record<string, ManifestEntry> | undefined)).download();
    rawBytes = dl;
  }
  return resolveLocalSummarySourceSlice(artifact, sourceMeta, rawBytes, parsed.data);
});

export interface LocalComparisonTable {
  sourceId: string;
  fileName: string;
  sheet: string | null;
  sha256: string;
  columns: string[];
  rowNumbering: "file-line" | "record";
  rows: { row: number; values: ParsedCell[] }[];
}

// 0040/174: OCR bölgesinin dönüş açısı varsa kutu koordinatlarını özgün 0° belge yönüne normalize eder.
export function normalizeOcrPageRegions(regions: readonly LocalOcrRegion[], rotation?: 0 | 90 | 180 | 270): LocalOcrRegion[] {
  if (!rotation) return [...regions];
  return regions.map(region => ({
    ...region,
    bbox: normalizeRotatedBbox(region.bbox, rotation),
  }));
}

// 088: Döndürülmüş görselde OCR kutusunu özgün (0°) belge yönüne dönüştürür.
export function normalizeRotatedBbox(
  bbox: { x: number; y: number; width: number; height: number },
  rotationDeg: 0 | 90 | 180 | 270,
): { x: number; y: number; width: number; height: number } {
  const clamp = (v: number) => Math.min(1, Math.max(0, Number(v.toFixed(6))));
  if (rotationDeg === 0) return { x: clamp(bbox.x), y: clamp(bbox.y), width: clamp(bbox.width), height: clamp(bbox.height) };
  if (rotationDeg === 90) {
    return { x: clamp(bbox.y), y: clamp(1 - bbox.x - bbox.width), width: clamp(bbox.height), height: clamp(bbox.width) };
  }
  if (rotationDeg === 180) {
    return { x: clamp(1 - bbox.x - bbox.width), y: clamp(1 - bbox.y - bbox.height), width: clamp(bbox.width), height: clamp(bbox.height) };
  }
  return { x: clamp(1 - bbox.y - bbox.height), y: clamp(bbox.x), width: clamp(bbox.height), height: clamp(bbox.width) };
}

// 078-079: CSV fiziksel satır numaralarını BOM, boş satır ve tırnak içi satır sonlarıyla birlikte hesaplar.
export function mapCsvPhysicalStartLines(rawCsv: string, delimiter = ","): number[] {
  const text = rawCsv.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines: number[] = [];
  let line = 1;
  let inQuotes = false;
  let recordStartLine = 1;
  let hasContent = false;
  let field = "";
  let seenRecord = false;
  const finishRecord = () => {
    if (hasContent) {
      if (seenRecord) lines.push(recordStartLine);
      seenRecord = true;
    }
    hasContent = false;
    field = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (!hasContent && ch !== "\n" && ch !== delimiter && ch.trim() !== "") {
      hasContent = true;
    }
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else {
        if (ch === "\n") line += 1;
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (!hasContent && field.length === 0) recordStartLine = line;
      inQuotes = true;
      continue;
    }
    if (ch === "\n") {
      finishRecord();
      line += 1;
      recordStartLine = line;
      continue;
    }
    if (!hasContent && ch.trim() !== "" && ch !== delimiter) {
      recordStartLine = line;
      hasContent = true;
    }
    field += ch;
  }
  if (hasContent || field.length > 0) finishRecord();
  return lines;
}

// Yalnız yerel emülatörde hazırlanmış CSV/XLSX tablolarının satırlarını fiziksel satır numaralarıyla döner; üretimde kapalıdır.
export const getLocalComparisonTables = onCall(emulatorCallOptions, async request => {
  assertEmulatorLocalSummaryEnabled();
  const parsed = getSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Geçersiz analiz kimliği.");
  const { data } = await preparedAnalysis(request.auth?.uid, parsed.data.id);
  const uid = request.auth!.uid;
  const tables: LocalComparisonTable[] = [];

  for (const source of data.report.sources.filter(item => /\.(csv|xlsx)$/i.test(item.name))) {
    let doc: ParsedDocument;
    try {
      doc = await preparedDocument(uid, parsed.data.id, data.artifactAttempt, source);
    } catch {
      continue;
    }
    let csvPhysicalLines: number[] | null = null;
    if (/\.csv$/i.test(source.name)) {
      try {
        const [rawBytes] = await getStorage().bucket().file(resolveAnalysisSourcePath(uid, parsed.data.id, source.id, data.manifest as Record<string, ManifestEntry> | undefined)).download();
        csvPhysicalLines = mapCsvPhysicalStartLines(rawBytes.toString("utf8"));
      } catch {
        csvPhysicalLines = null;
      }
    }
    const tableChunks = doc.chunks.filter(chunk => chunk.kind === "table" && chunk.table);
    const hasFileLines = Boolean(csvPhysicalLines) || tableChunks.every(chunk => typeof chunk.locator.rowStart === "number");
    const rowNumbering: "file-line" | "record" = hasFileLines ? "file-line" : "record";
    let csvRowCursor = 0;
    for (const chunk of tableChunks) {
      const sheet = chunk.locator.sheet ?? null;
      let existing = tables.find(item => item.sourceId === source.id && item.sheet === sheet);
      if (!existing) {
        existing = {
          sourceId: source.id,
          fileName: source.name,
          sheet,
          sha256: source.sha256,
          columns: chunk.table!.columns,
          rowNumbering,
          rows: [],
        };
        tables.push(existing);
      } else if (JSON.stringify(existing.columns) !== JSON.stringify(chunk.table!.columns)) {
        continue;
      }
      const startRow = hasFileLines ? chunk.locator.rowStart! : existing.rows.length + 1;
      chunk.table!.rows.forEach((values, offset) => {
        if (values.some(hasCellValue)) {
          const physRow = csvPhysicalLines?.[csvRowCursor] ?? (startRow + offset);
          csvRowCursor += 1;
          existing!.rows.push({ row: physRow, values });
        }
      });
    }
  }
  return { id: parsed.data.id, tables };
});
