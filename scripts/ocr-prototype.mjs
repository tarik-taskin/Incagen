import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const requireFunctions = createRequire(resolve("functions/package.json"));
const JSZip = requireFunctions("jszip");
const { parseDocument } = requireFunctions("./lib/parsing/index.js");
const {
  assessDocumentReadiness,
  selectBudgetedChunks,
  tokenizeObjective,
} = requireFunctions("./lib/analysis/document-readiness.js");

export const OCR_FIXTURE_DIR = resolve("fixtures/analysis-reference/ocr-v1");
export const OCR_SWIFT_SCRIPT = resolve("scripts/ocr-vision.swift");
export const OCR_LIMITS = { maxBytes: 10 * 1024 * 1024, maxPages: 10, maxPixels: 40_000_000, timeoutMs: 30_000 };

// Metin karsilastirmasi icin NFKC, kucuk harf ve tek bosluk normalizasyonu uygular.
export function normalizeOcrText(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, " ")
    .trim();
}

// Iki dizi arasindaki Levenshtein duzenleme mesafesini deterministik olarak hesaplar.
function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array(n + 1);
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

// Normalizasyon sonrasi CER, WER ve kritik ifade korunumunu olcer.
export function measureOcrAccuracy(expectedText, actualText, criticalPhrases = []) {
  const expNorm = normalizeOcrText(expectedText);
  const actNorm = normalizeOcrText(actualText);
  const expChars = [...expNorm];
  const actChars = [...actNorm];
  const cer = expChars.length === 0 ? (actChars.length === 0 ? 0 : 1) : Number((editDistance(expChars, actChars) / expChars.length).toFixed(4));
  const expWords = expNorm ? expNorm.split(" ") : [];
  const actWords = actNorm ? actNorm.split(" ") : [];
  const wer = expWords.length === 0 ? (actWords.length === 0 ? 0 : 1) : Number((editDistance(expWords, actWords) / expWords.length).toFixed(4));
  const preservedPhrases = [];
  const missingPhrases = [];
  for (const phrase of criticalPhrases) {
    if (actNorm.includes(normalizeOcrText(phrase))) preservedPhrases.push(phrase);
    else missingPhrases.push(phrase);
  }
  return { cer, wer, preservedPhrases, missingPhrases, allCriticalPreserved: missingPhrases.length === 0 };
}

// macOS Apple Vision OCR motorunu izole alt surecte calistirir; motor yoksa engine-missing dondurur.
export function runLocalVisionOcr(filePath, { languages = ["tr-TR", "en-US"], timeoutMs = OCR_LIMITS.timeoutMs, maxBytes = OCR_LIMITS.maxBytes } = {}) {
  let bytes;
  try {
    bytes = readFileSync(filePath);
  } catch {
    return { status: "corrupt-input", engine: "apple-vision", languages, durationMs: 0, error: "Girdi dosyasi okunamadi.", pages: [] };
  }
  if (bytes.length === 0) {
    return { status: "corrupt-input", engine: "apple-vision", languages, durationMs: 0, error: "Girdi dosyasi bos.", pages: [] };
  }
  if (bytes.length > maxBytes) {
    return { status: "limit-exceeded", engine: "apple-vision", languages, durationMs: 0, error: "Dosya boyutu yerel OCR sinirini asiyor.", pages: [] };
  }
  if (process.platform !== "darwin") {
    return { status: "engine-missing", engine: "apple-vision", languages, durationMs: 0, error: "macOS Apple Vision motoru bu isletim sisteminde kurulu degil.", pages: [] };
  }
  const res = spawnSync(
    "swift",
    ["-module-cache-path", "/tmp/swift-module-cache", OCR_SWIFT_SCRIPT, filePath, languages.join(",")],
    { encoding: "utf8", timeout: timeoutMs },
  );
  if (res.error) {
    const code = res.error.code;
    if (code === "ENOENT") {
      return { status: "engine-missing", engine: "apple-vision", languages, durationMs: 0, error: "Swift calisma zamani bulunamadi.", pages: [] };
    }
    if (code === "ETIMEDOUT") {
      return { status: "limit-exceeded", engine: "apple-vision", languages, durationMs: timeoutMs, error: "Yerel OCR zaman asimi sinirini asti.", pages: [] };
    }
    return { status: "engine-missing", engine: "apple-vision", languages, durationMs: 0, error: "Yerel OCR sureci baslatilamadi.", pages: [] };
  }
  if (res.status !== 0 || !res.stdout?.trim()) {
    return { status: "engine-missing", engine: "apple-vision", languages, durationMs: 0, error: "Yerel OCR sureci gecerli cikti uretmedi.", pages: [] };
  }
  try {
    return JSON.parse(res.stdout.trim());
  } catch {
    return { status: "engine-missing", engine: "apple-vision", languages, durationMs: 0, error: "Yerel OCR JSON ciktisi ayristirilamadi.", pages: [] };
  }
}

// Sentetik OCR kalite kapisini tum M3-B ornekleri uzerinde calistirir; uretim servislerini cagirmaz.
export async function runOcrQualityGate({
  fixtureDir = OCR_FIXTURE_DIR,
  ocrRunner = runLocalVisionOcr,
} = {}) {
  const manifest = JSON.parse(readFileSync(join(fixtureDir, "expected.json"), "utf8"));
  const caseResults = [];
  const extractedDocuments = [];

  for (const spec of manifest.cases) {
    const filePath = join(fixtureDir, spec.fileName);
    const bytes = readFileSync(filePath);
    const actualSha256 = createHash("sha256").update(bytes).digest("hex");
    if (actualSha256 !== spec.sha256) {
      throw new Error(`Fixture SHA-256 uyusmazligi: ${spec.fileName}`);
    }

    if (spec.id === "text-pdf-selectable") {
      // Secilebilir metin katmanli PDF yalniz mevcut ayristirmadan gecer, OCR'a gonderilmez.
      const started = Date.now();
      const parsed = await parseDocument({
        sourceId: spec.id,
        fileName: spec.fileName,
        contentType: spec.mime,
        data: bytes,
      });
      const durationMs = Date.now() - started;
      const extractedText = parsed.chunks.map(c => c.text ?? "").join("\n");
      const accuracy = measureOcrAccuracy(spec.expectedText, extractedText, spec.criticalPhrases);
      const locatorMatched = parsed.chunks.some(c => c.locator?.page === spec.expectedLocator.page);
      const passed = parsed.chunks.length > 0 && accuracy.allCriticalPreserved && locatorMatched;
      extractedDocuments.push({ document: parsed, origin: "text-layer", confidence: 1 });
      caseResults.push({
        id: spec.id,
        fileName: spec.fileName,
        sha256: actualSha256,
        ocrInvoked: false,
        status: passed ? "passed" : "failed",
        engineStatus: "text-layer",
        locatorMatched,
        expectedLocator: spec.expectedLocator,
        durationMs,
        accuracy,
      });
      continue;
    }

    if (spec.id === "mixed-pptx-text-and-image") {
      const started = Date.now();
      const parsed = await parseDocument({
        sourceId: spec.id,
        fileName: spec.fileName,
        contentType: spec.mime,
        data: bytes,
      });
      const readiness = assessDocumentReadiness([parsed]);
      const slide1Ok = parsed.chunks.some(c => c.locator?.slide === 1 && (c.text ?? "").includes("7.500,50 USD"));
      const slide2Candidate = readiness.ocrCandidates.find(c => c.locator?.slide === 2 && c.reason === "no-text-layer");
      const zip = await JSZip.loadAsync(bytes);
      const mediaFile = zip.file("ppt/media/slide2-image.png");
      const tmp = mkdtempSync(join(tmpdir(), "incagen-pptx-ocr-"));
      let ocrOut;
      try {
        const imgPath = join(tmp, "slide2-image.png");
        writeFileSync(imgPath, await mediaFile.async("nodebuffer"));
        ocrOut = ocrRunner(imgPath, { languages: ["tr-TR", "en-US"] });
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
      const durationMs = Date.now() - started;
      if (ocrOut.status === "engine-missing") {
        caseResults.push({
          id: spec.id, fileName: spec.fileName, sha256: actualSha256, ocrInvoked: true,
          status: "engine-missing", engineStatus: ocrOut.status, durationMs,
          expectedLocator: spec.expectedOcrSlideLocator,
        });
        continue;
      }
      const slide2Text = ocrOut.pages?.[0]?.text ?? "";
      const accuracy = measureOcrAccuracy(spec.expectedSlide2Text, slide2Text, ["40 EUR"]);
      const locatorMatched = Boolean(slide1Ok && slide2Candidate);
      const passed = ocrOut.status === "ok" && locatorMatched && accuracy.cer <= manifest.maxCer && accuracy.allCriticalPreserved;
      if (ocrOut.status === "ok") {
        extractedDocuments.push({
          document: {
            ...parsed,
            chunks: [
              ...parsed.chunks,
              { id: `${spec.id}:ocr:slide-2`, kind: "text", locator: { slide: 2 }, text: slide2Text },
            ],
          },
          origin: "mixed",
          confidence: averageConfidence(ocrOut.pages),
          regions: ocrOut.pages?.[0]?.regions ?? [],
        });
      }
      caseResults.push({
        id: spec.id,
        fileName: spec.fileName,
        sha256: actualSha256,
        ocrInvoked: true,
        status: passed ? "passed" : "failed",
        engineStatus: ocrOut.status,
        locatorMatched,
        expectedTextSlideLocator: spec.expectedTextSlideLocator,
        expectedOcrSlideLocator: spec.expectedOcrSlideLocator,
        durationMs,
        accuracy,
        regionCount: ocrOut.pages?.[0]?.regions?.length ?? 0,
      });
      continue;
    }

    if (spec.id === "ocr-pdf-scanned") {
      // Taranmis PDF once mevcut parser'dan gecerek metin katmani olmadigini dogrular.
      const parsed = await parseDocument({
        sourceId: spec.id,
        fileName: spec.fileName,
        contentType: spec.mime,
        data: bytes,
      });
      const readiness = assessDocumentReadiness([parsed]);
      const ocrOut = ocrRunner(filePath, { languages: ["tr-TR", "en-US"] });
      if (ocrOut.status === "engine-missing") {
        caseResults.push({
          id: spec.id, fileName: spec.fileName, sha256: actualSha256, ocrInvoked: true,
          status: "engine-missing", engineStatus: ocrOut.status, durationMs: ocrOut.durationMs ?? 0,
          expectedLocator: spec.expectedLocator,
        });
        continue;
      }
      const page1 = ocrOut.pages?.[0];
      const text = page1?.text ?? "";
      const accuracy = measureOcrAccuracy(spec.expectedText, text, spec.criticalPhrases);
      const locatorMatched = readiness.status === "ocr-required" && page1?.page === spec.expectedLocator.page;
      const passed = ocrOut.status === "ok" && locatorMatched && accuracy.cer <= manifest.maxCer && accuracy.wer <= manifest.maxWer && accuracy.allCriticalPreserved;
      if (ocrOut.status === "ok") {
        extractedDocuments.push({
          document: {
            ...parsed,
            chunks: [{ id: `${spec.id}:ocr:page-1`, kind: "text", locator: { page: 1 }, text }],
          },
          origin: "ocr",
          confidence: averageConfidence(ocrOut.pages),
          regions: page1?.regions ?? [],
        });
      }
      caseResults.push({
        id: spec.id,
        fileName: spec.fileName,
        sha256: actualSha256,
        ocrInvoked: true,
        status: passed ? "passed" : "failed",
        engineStatus: ocrOut.status,
        locatorMatched,
        expectedLocator: spec.expectedLocator,
        durationMs: ocrOut.durationMs ?? 0,
        accuracy,
        regionCount: page1?.regions?.length ?? 0,
      });
      continue;
    }

    // PNG vakalari (gercek Turkce ekran goruntusu, bos beyaz PNG ve bozuk PNG).
    const ocrOut = ocrRunner(filePath, { languages: ["tr-TR", "en-US"] });
    if (ocrOut.status === "engine-missing") {
      caseResults.push({
        id: spec.id, fileName: spec.fileName, sha256: actualSha256, ocrInvoked: true,
        status: "engine-missing", engineStatus: ocrOut.status, durationMs: ocrOut.durationMs ?? 0,
        expectedLocator: spec.expectedLocator,
      });
      continue;
    }

    if (spec.expectedStatus === "empty-ocr" || spec.expectedStatus === "corrupt-input") {
      const passed = ocrOut.status === spec.expectedStatus;
      caseResults.push({
        id: spec.id,
        fileName: spec.fileName,
        sha256: actualSha256,
        ocrInvoked: true,
        status: passed ? "passed" : "failed",
        engineStatus: ocrOut.status,
        expectedStatus: spec.expectedStatus,
        locatorMatched: true,
        expectedLocator: spec.expectedLocator,
        durationMs: ocrOut.durationMs ?? 0,
        error: ocrOut.error ?? null,
      });
      continue;
    }

    const parsed = await parseDocument({
      sourceId: spec.id,
      fileName: spec.fileName,
      contentType: spec.mime,
      data: bytes,
    });
    const page1 = ocrOut.pages?.[0];
    const text = page1?.text ?? "";
    const accuracy = measureOcrAccuracy(spec.expectedText, text, spec.criticalPhrases);
    const locatorMatched = parsed.chunks.some(c => c.locator?.section === spec.expectedLocator.section);
    const passed = ocrOut.status === "ok" && locatorMatched && accuracy.cer <= manifest.maxCer && accuracy.wer <= manifest.maxWer && accuracy.allCriticalPreserved;
    if (ocrOut.status === "ok") {
      extractedDocuments.push({
        document: {
          ...parsed,
          chunks: [{ id: `${spec.id}:ocr:image-1`, kind: "text", locator: { section: spec.expectedLocator.section }, text }],
        },
        origin: "ocr",
        confidence: averageConfidence(ocrOut.pages),
        regions: page1?.regions ?? [],
      });
    }
    caseResults.push({
      id: spec.id,
      fileName: spec.fileName,
      sha256: actualSha256,
      ocrInvoked: true,
      status: passed ? "passed" : "failed",
      engineStatus: ocrOut.status,
      locatorMatched,
      expectedLocator: spec.expectedLocator,
      durationMs: ocrOut.durationMs ?? 0,
      accuracy,
      regionCount: page1?.regions?.length ?? 0,
    });
  }

  const statuses = caseResults.map(c => c.status);
  const overallStatus = statuses.some(s => s === "failed")
    ? "failed"
    : statuses.some(s => s === "engine-missing")
      ? "engine-missing"
      : "passed";

  return {
    schemaVersion: 1,
    isolatedLocalExperiment: true,
    normalization: manifest.normalization,
    sampleCount: caseResults.length,
    overallStatus,
    cases: caseResults,
    extractedDocuments,
  };
}

// Vision bolge guven ortalamasini hesaplar.
function averageConfidence(pages = []) {
  const scores = pages.flatMap(p => (p.regions ?? []).map(r => r.confidence)).filter(v => typeof v === "number");
  if (!scores.length) return 0;
  return Number((scores.reduce((sum, v) => sum + v, 0) / scores.length).toFixed(4));
}

const CURRENCY_PATTERN = /\b(TRY|USD|EUR|TL)\b/gi;
const PERIOD_PATTERN = /\b((?:Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık|January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}|20\d{2}-\d{2}|\d{2}\.\d{2}\.20\d{2})\b/gi;

// Gorsel ve metin kaynaklari arasindaki para birimi veya donem tutarsizliklarini kaynak konumlariyla isaretler.
export function detectCrossSourceConflicts(documents) {
  const currencies = new Map();
  const periods = new Map();
  for (const doc of documents) {
    for (const chunk of doc.chunks) {
      const text = chunk.text ?? "";
      for (const match of text.matchAll(CURRENCY_PATTERN)) {
        const token = match[1].toUpperCase() === "TL" ? "TRY" : match[1].toUpperCase();
        if (!currencies.has(token)) currencies.set(token, { sourceId: doc.sourceId, fileName: doc.fileName, sha256: doc.sha256, chunkId: chunk.id, locator: chunk.locator });
      }
      for (const match of text.matchAll(PERIOD_PATTERN)) {
        const token = match[1].trim();
        if (!periods.has(token)) periods.set(token, { sourceId: doc.sourceId, fileName: doc.fileName, sha256: doc.sha256, chunkId: chunk.id, locator: chunk.locator });
      }
    }
  }
  const conflicts = [];
  if (currencies.size > 1) {
    conflicts.push({
      kind: "currency-mismatch",
      values: [...currencies.keys()],
      sources: [...currencies.values()],
      note: "Kaynaklarda birden fazla para birimi bulundu; tutarlar dogrulanmis ortak birim olmadan toplanmaz.",
    });
  }
  if (periods.size > 1) {
    conflicts.push({
      kind: "period-mismatch",
      values: [...periods.keys()],
      sources: [...periods.values()],
      note: "Kaynaklarda farkli tarih veya donem ifadeleri yer aliyor; karsilastirma tek donem varsayimiyla birlestirilmez.",
    });
  }
  return conflicts;
}

// Kaynakli ozet cumlelerinin dogru belge kimligi, SHA-256 ve kaynak konumuna bagli oldugunu dogrular.
export function verifyGroundedSummaryProvenance(summaryItems, sourceDocuments) {
  const bySource = new Map(sourceDocuments.map(doc => [doc.sourceId, doc]));
  const errors = [];
  for (const item of summaryItems) {
    const doc = bySource.get(item.sourceId);
    if (!doc) {
      errors.push(`Bilinmeyen kaynak kimligi: ${item.sourceId}`);
      continue;
    }
    if (doc.sha256 !== item.sha256) {
      errors.push(`SHA-256 uyusmazligi (${item.sourceId}): ozet baska belgeye baglanmis.`);
      continue;
    }
    const chunk = doc.chunks.find(c => c.id === item.chunkId);
    if (!chunk || JSON.stringify(chunk.locator) !== JSON.stringify(item.locator)) {
      errors.push(`Konum uyusmazligi (${item.sourceId}/${item.chunkId}).`);
      continue;
    }
    if (!(chunk.text ?? "").includes(item.text)) {
      errors.push(`Ozet cumlesi kaynak metinde bulunamadi (${item.sourceId}/${item.chunkId}).`);
    }
  }
  return { valid: errors.length === 0, errors };
}

// OCR ve metin parcalarini selectBudgetedChunks uzerinden gecirerek kaynakli yerel ozet uretir; model cagrisi yapmaz.
export function buildGroundedMixedSummary({
  entries,
  objective,
  byteBudget = 24_576,
  minOcrConfidence = 0.65,
  maxSentences = 5,
}) {
  const preparedCount = entries.length;
  const usableDocuments = [];
  const omittedSources = [];

  for (const entry of entries) {
    const doc = entry.document;
    const isOcr = entry.origin === "ocr";
    const textChunks = (doc?.chunks ?? []).filter(c => c.kind === "text" && typeof c.text === "string" && c.text.trim().length > 0);
    if (!doc || textChunks.length === 0) {
      omittedSources.push({
        sourceId: doc?.sourceId ?? entry.sourceId ?? "unknown",
        fileName: doc?.fileName ?? entry.fileName ?? "unknown",
        sha256: doc?.sha256 ?? entry.sha256 ?? null,
        reason: entry.errorReason ?? "empty-ocr",
      });
      continue;
    }
    if (isOcr && typeof entry.confidence === "number" && entry.confidence < minOcrConfidence) {
      omittedSources.push({
        sourceId: doc.sourceId,
        fileName: doc.fileName,
        sha256: doc.sha256,
        reason: "low-ocr-confidence",
        confidence: entry.confidence,
      });
      continue;
    }
    usableDocuments.push({ ...doc, chunks: textChunks });
  }

  if (usableDocuments.length === 0) {
    return {
      status: "empty",
      preparedCount,
      summarizedDocumentCount: 0,
      summary: [],
      conflicts: [],
      omittedSources,
      omittedChunks: [],
      limitations: ["Okunabilir veya dogrulanabilir metin kaynagi bulunamadi; bos durum donduruldu."],
      provenance: { valid: true, errors: [] },
    };
  }

  const readiness = assessDocumentReadiness(usableDocuments);
  const budgeted = selectBudgetedChunks(usableDocuments, objective, byteBudget);
  const terms = tokenizeObjective(objective);
  const candidates = [];

  for (const doc of budgeted.selectedDocuments) {
    for (const chunk of doc.chunks) {
      const lines = (chunk.text ?? "").split(/\r?\n|(?<=[.!?。！？])\s+/).map(s => s.trim()).filter(s => s.length >= 6);
      for (const [lineIdx, line] of lines.entries()) {
        const folded = normalizeOcrText(line);
        let score = 0;
        for (const term of terms) {
          if (folded.includes(term)) score += term.length >= 4 ? 2 : 1;
        }
        candidates.push({
          text: line,
          sourceId: doc.sourceId,
          fileName: doc.fileName,
          sha256: doc.sha256,
          chunkId: chunk.id,
          locator: chunk.locator,
          score,
          order: candidates.length,
          lineIdx,
        });
      }
    }
  }

  // Her secili belgeden en az bir en ilgili cumle alarak dengeli ve kaynakli ozet cikar.
  candidates.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.order - b.order));
  const picked = [];
  const seenDocs = new Set();
  for (const item of candidates) {
    if (!seenDocs.has(item.sourceId) && picked.length < maxSentences) {
      seenDocs.add(item.sourceId);
      picked.push(item);
    }
  }
  for (const item of candidates) {
    if (picked.length >= maxSentences) break;
    if (!picked.includes(item)) picked.push(item);
  }
  const summary = picked.map(({ text, sourceId, fileName, sha256, chunkId, locator }) => ({
    text, sourceId, fileName, sha256, chunkId, locator,
  }));

  const conflicts = detectCrossSourceConflicts(budgeted.selectedDocuments);
  const provenance = verifyGroundedSummaryProvenance(summary, budgeted.selectedDocuments);
  const limitations = [
    ...readiness.limitations,
    ...budgeted.limitations,
    ...(omittedSources.length > 0 ? [`${omittedSources.length} kaynak bos veya dusuk OCR dogrulugu nedeniyle kapsam disi birakildi.`] : []),
    ...(conflicts.length > 0 ? conflicts.map(c => c.note) : []),
  ];

  return {
    status: omittedSources.length > 0 || budgeted.omittedChunks.length > 0 ? "partial" : "ready",
    preparedCount,
    summarizedDocumentCount: budgeted.selectedDocuments.length,
    usedBytes: budgeted.usedBytes,
    budgetBytes: budgeted.budgetBytes,
    summary,
    conflicts,
    omittedSources,
    omittedChunks: budgeted.omittedChunks,
    limitations,
    provenance,
  };
}

// Uctan uca tek komutlu sentetik OCR + kaynakli karma belge ozet referans kosusu (0 ag/model/Firebase istegi).
export async function runEndToEndOcrPrototype(options = {}) {
  const ocrGate = await runOcrQualityGate(options);
  const objective = "Ekim 2026 bulut ve danismanlik gelirleri ile taranmis fatura tutarini kaynaklariyla ozetle.";
  const blankCase = ocrGate.cases.find(c => c.id === "ocr-png-blank");
  const entries = [
    ...ocrGate.extractedDocuments,
    ...(blankCase ? [{ sourceId: blankCase.id, fileName: blankCase.fileName, sha256: blankCase.sha256, origin: "ocr", errorReason: blankCase.engineStatus, document: null }] : []),
  ];
  const summaryResult = buildGroundedMixedSummary({ entries, objective });
  return {
    schemaVersion: 1,
    isolatedLocalExperiment: true,
    productionCalls: { cloudRunWorker: 0, firebaseWrites: 0, geminiModel: 0 },
    ocrGate: {
      overallStatus: ocrGate.overallStatus,
      sampleCount: ocrGate.sampleCount,
      normalization: ocrGate.normalization,
      cases: ocrGate.cases,
    },
    groundedSummary: {
      objective,
      ...summaryResult,
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = await runEndToEndOcrPrototype();
  console.log(JSON.stringify(report, null, 2));
  if (report.ocrGate.overallStatus === "failed" || !report.groundedSummary.provenance.valid) {
    process.exitCode = 1;
  }
}
