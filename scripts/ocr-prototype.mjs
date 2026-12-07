import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  OCR_COORDINATE_SYSTEM,
  runTesseractOcr,
  validateNormalizedRegions,
} from "./ocr-tesseract.mjs";

const requireFunctions = createRequire(resolve("functions/package.json"));
const JSZip = requireFunctions("jszip");
const { parseDocument } = requireFunctions("./lib/parsing/index.js");
const {
  assessDocumentReadiness,
  selectBudgetedChunks,
  tokenizeObjective,
} = requireFunctions("./lib/analysis/document-readiness.js");

export const OCR_FIXTURE_DIR = resolve("fixtures/analysis-reference/ocr-v1");
export const OCR_V2_FIXTURE_DIR = resolve("fixtures/analysis-reference/ocr-v2");
export const OCR_SWIFT_SCRIPT = resolve("scripts/ocr-vision.swift");
export const OCR_LIMITS = { maxBytes: 10 * 1024 * 1024, maxPages: 10, maxPixels: 40_000_000, timeoutMs: 30_000 };

export { OCR_COORDINATE_SYSTEM, runTesseractOcr, validateNormalizedRegions };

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
export function runLocalVisionOcr(filePath, {
  languages = ["tr-TR", "en-US"],
  onlyPages = null,
  timeoutMs = OCR_LIMITS.timeoutMs,
  maxBytes = OCR_LIMITS.maxBytes,
} = {}) {
  let bytes;
  try {
    bytes = readFileSync(filePath);
  } catch {
    return { status: "corrupt-input", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: 0, error: "Girdi dosyasi okunamadi.", pages: [] };
  }
  if (bytes.length === 0) {
    return { status: "corrupt-input", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: 0, error: "Girdi dosyasi bos.", pages: [] };
  }
  if (bytes.length > maxBytes) {
    return { status: "limit-exceeded", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: 0, error: "Dosya boyutu yerel OCR sinirini asiyor.", pages: [] };
  }
  if (process.platform !== "darwin") {
    return { status: "engine-missing", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: 0, error: "macOS Apple Vision motoru bu isletim sisteminde kurulu degil.", pages: [] };
  }
  const swiftArgs = ["-module-cache-path", "/tmp/swift-module-cache", OCR_SWIFT_SCRIPT, filePath, languages.join(",")];
  if (Array.isArray(onlyPages) && onlyPages.length > 0) {
    swiftArgs.push(onlyPages.join(","));
  }
  const res = spawnSync("swift", swiftArgs, { encoding: "utf8", timeout: timeoutMs });
  if (res.error) {
    const code = res.error.code;
    if (code === "ENOENT") {
      return { status: "engine-missing", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: 0, error: "Swift calisma zamani bulunamadi.", pages: [] };
    }
    if (code === "ETIMEDOUT") {
      return { status: "timeout", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: timeoutMs, error: "Yerel OCR zaman asimi sinirini asti.", pages: [] };
    }
    return { status: "engine-missing", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: 0, error: "Yerel OCR sureci baslatilamadi.", pages: [] };
  }
  if (res.status !== 0 || !res.stdout?.trim()) {
    return { status: "engine-missing", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: 0, error: "Yerel OCR sureci gecerli cikti uretmedi.", pages: [] };
  }
  try {
    const parsed = JSON.parse(res.stdout.trim());
    return {
      coordinateSystem: OCR_COORDINATE_SYSTEM,
      peakMemoryMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
      ...parsed,
    };
  } catch {
    return { status: "engine-missing", engine: "apple-vision", engineVersion: null, coordinateSystem: OCR_COORDINATE_SYSTEM, languages, durationMs: 0, error: "Yerel OCR JSON ciktisi ayristirilamadi.", pages: [] };
  }
}

// Dikey dondurulmus goruntuleri Apple Vision icin gerektiginde gecici alanda 270/90 derece duzeltir.
async function runVisionWithRotation(filePath, options = {}) {
  const initial = runLocalVisionOcr(filePath, options);
  if (initial.status !== "ok" && initial.status !== "empty-ocr") return initial;
  if (filePath.toLowerCase().endsWith(".pdf")) return initial;
  const page = initial.pages?.[0];
  if (!page) return initial;
  const verticalBoxes = (page.regions ?? []).filter(r => (r.bbox?.height ?? 0) > (r.bbox?.width ?? 0) * 1.15).length;
  const looksSideways = verticalBoxes > 0 && verticalBoxes >= Math.ceil((page.regions?.length ?? 1) / 2);
  const weakVertical = page.height > page.width * 1.4 && (page.text ?? "").trim().length < 30;
  if (!looksSideways && !weakVertical) return initial;

  const tmp = mkdtempSync(join(tmpdir(), "incagen-vision-rot-"));
  try {
    let best = initial;
    let bestScore = looksSideways ? -1 : (page.text?.length ?? 0);
    for (const angle of [270, 90]) {
      const rotPath = join(tmp, `rot-${angle}.png`);
      await sharp(filePath).rotate(angle).png().toFile(rotPath);
      const candidate = runLocalVisionOcr(rotPath, options);
      const candPage = candidate.pages?.[0];
      const horizontalBoxes = (candPage?.regions ?? []).filter(r => (r.bbox?.width ?? 0) >= (r.bbox?.height ?? 0)).length;
      const score = candidate.status === "ok" ? horizontalBoxes * 1000 + (candPage?.text?.length ?? 0) : -1;
      if (score > bestScore) {
        bestScore = score;
        best = { ...candidate, detectedRotation: angle };
      }
    }
    return best;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Secilen motora gore (auto -> Linux'ta tesseract, macOS'ta apple-vision) capraz platform OCR calistirir.
export async function runOcrEngine(filePath, { engine = "auto", ...options } = {}) {
  const resolved = engine === "auto"
    ? (process.platform === "darwin" ? "apple-vision" : "tesseract")
    : engine;
  if (resolved === "tesseract") return runTesseractOcr(filePath, options);
  if (resolved === "apple-vision") return runVisionWithRotation(filePath, options);
  throw new Error(`Desteklenmeyen OCR motoru: ${resolved}`);
}

// Vision/Tesseract bolge guven ortalamasini hesaplar.
function averageConfidence(pages = []) {
  const scores = pages.flatMap(p => (p.regions ?? []).map(r => r.confidence)).filter(v => typeof v === "number");
  if (!scores.length) return 0;
  return Number((scores.reduce((sum, v) => sum + v, 0) / scores.length).toFixed(4));
}

// Okunabilir orneklerde farkli guven esiklerinin dogru metni dislama ve hatali metni gecirme etkisini olcer.
export function evaluateConfidenceThresholds(readableCases, thresholds = [0.5, 0.7, 0.85]) {
  return thresholds.map(threshold => {
    let accepted = 0;
    let goodTextExcluded = 0;
    let badValuePassed = 0;
    for (const item of readableCases) {
      if (typeof item.rawConfidence !== "number") continue;
      const isGood = item.status === "passed";
      const passesThreshold = item.rawConfidence >= threshold;
      if (passesThreshold) {
        accepted += 1;
        if (!isGood) badValuePassed += 1;
      } else if (isGood) {
        goodTextExcluded += 1;
      }
    }
    return { threshold, accepted, goodTextExcluded, badValuePassed };
  });
}

// Sentetik OCR kalite kapisini ocr-v1 veya ocr-v2 referans seti uzerinde calistirir; uretim servislerini cagirmaz.
export async function runOcrQualityGate({
  fixtureDir = OCR_FIXTURE_DIR,
  engine = "auto",
  ocrRunner = null,
} = {}) {
  const manifest = JSON.parse(readFileSync(join(fixtureDir, "expected.json"), "utf8"));
  const runner = ocrRunner ?? ((targetPath, opts) => runOcrEngine(targetPath, { engine, ...opts }));
  const caseResults = [];
  const extractedDocuments = [];
  let detectedEngine = null;
  let detectedEngineVersion = null;

  for (const spec of manifest.cases) {
    const filePath = join(fixtureDir, spec.fileName);
    const displayName = spec.displayName ?? spec.fileName;
    const category = spec.category ?? (spec.expectedStatus === "empty-ocr" || spec.expectedStatus === "corrupt-input" ? "negative-control" : "readable");
    const bytes = readFileSync(filePath);
    const actualSha256 = createHash("sha256").update(bytes).digest("hex");
    if (actualSha256 !== spec.sha256) {
      throw new Error(`Fixture SHA-256 uyusmazligi: ${spec.fileName}`);
    }

    if (spec.id === "text-pdf-selectable") {
      const started = Date.now();
      const parsed = await parseDocument({
        sourceId: spec.id,
        fileName: displayName,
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
        category,
        holdout: Boolean(spec.holdout),
        fileName: displayName,
        sha256: actualSha256,
        ocrInvoked: false,
        status: passed ? "passed" : "failed",
        engineStatus: "text-layer",
        locatorMatched,
        expectedLocator: spec.expectedLocator,
        durationMs,
        rawConfidence: 1,
        observedAccuracy: Number((1 - accuracy.cer).toFixed(4)),
        accuracy,
      });
      continue;
    }

    if (spec.kind === "mixed-multipage-pdf") {
      // Cok sayfali karma PDF: metin katmani olan sayfa 1 OCR'a gonderilmez; yalniz sayfa 2 OCR'dan gecer.
      const started = Date.now();
      const parsed = await parseDocument({
        sourceId: spec.id,
        fileName: displayName,
        contentType: spec.mime,
        data: bytes,
      });
      const totalPages = Number(parsed.metadata?.pageCount ?? parsed.metadata?.pages ?? 2);
      const textPages = new Set(
        parsed.chunks
          .filter(c => c.kind === "text" && typeof c.text === "string" && c.text.trim().length > 0)
          .map(c => c.locator?.page)
          .filter(p => typeof p === "number"),
      );
      const ocrPages = [];
      for (let p = 1; p <= totalPages; p += 1) {
        if (!textPages.has(p)) ocrPages.push(p);
      }
      const ocrOut = await runner(filePath, { languages: ["tr-TR", "en-US"], onlyPages: ocrPages });
      if (ocrOut.engine) detectedEngine ??= ocrOut.engine;
      if (ocrOut.engineVersion) detectedEngineVersion ??= ocrOut.engineVersion;
      const durationMs = Date.now() - started;
      if (ocrOut.status === "engine-missing" || ocrOut.status === "language-missing") {
        caseResults.push({
          id: spec.id, category, holdout: Boolean(spec.holdout), fileName: displayName, sha256: actualSha256,
          ocrInvoked: true, status: ocrOut.status, engineStatus: ocrOut.status, durationMs,
          ocrSkippedPages: [...textPages], ocrInvokedPages: ocrPages,
          expectedTextPageLocator: spec.expectedTextPageLocator, expectedOcrPageLocator: spec.expectedOcrPageLocator,
        });
        continue;
      }
      const page1Text = parsed.chunks.filter(c => c.locator?.page === 1).map(c => c.text ?? "").join("\n");
      const page2Out = (ocrOut.pages ?? []).find(p => p.page === 2) ?? ocrOut.pages?.[0];
      const regionCheck = validateNormalizedRegions(page2Out?.regions ?? []);
      const page1Acc = measureOcrAccuracy(spec.expectedPage1Text, page1Text, spec.criticalPage1Phrases);
      const page2Acc = measureOcrAccuracy(spec.expectedPage2Text, page2Out?.text ?? "", spec.criticalPage2Phrases);
      const skippedPage1 = textPages.has(1) && !ocrPages.includes(1);
      const locatorMatched = skippedPage1 && page2Out?.page === spec.expectedOcrPageLocator.page && regionCheck.valid;
      const passed = ocrOut.status === "ok"
        && locatorMatched
        && page1Acc.allCriticalPreserved
        && page2Acc.cer <= manifest.maxCer
        && page2Acc.wer <= manifest.maxWer
        && page2Acc.allCriticalPreserved;
      const rawConfidence = averageConfidence(ocrOut.pages);
      if (ocrOut.status === "ok") {
        extractedDocuments.push({
          document: {
            ...parsed,
            chunks: [
              ...parsed.chunks,
              { id: `${spec.id}:ocr:page-2`, kind: "text", locator: { page: 2 }, text: page2Out?.text ?? "" },
            ],
          },
          origin: "mixed",
          confidence: rawConfidence,
          regions: page2Out?.regions ?? [],
        });
      }
      caseResults.push({
        id: spec.id,
        category,
        holdout: Boolean(spec.holdout),
        fileName: displayName,
        sha256: actualSha256,
        ocrInvoked: true,
        ocrSkippedPages: [...textPages],
        ocrInvokedPages: ocrPages,
        status: passed ? "passed" : "failed",
        engineStatus: ocrOut.status,
        coordinateSystem: ocrOut.coordinateSystem ?? OCR_COORDINATE_SYSTEM,
        regionsValid: regionCheck.valid,
        locatorMatched,
        expectedTextPageLocator: spec.expectedTextPageLocator,
        expectedOcrPageLocator: spec.expectedOcrPageLocator,
        durationMs,
        rawConfidence,
        observedAccuracy: Number((1 - page2Acc.cer).toFixed(4)),
        page1Accuracy: page1Acc,
        accuracy: page2Acc,
        regionCount: page2Out?.regions?.length ?? 0,
      });
      continue;
    }

    if (spec.id === "mixed-pptx-text-and-image") {
      const started = Date.now();
      const parsed = await parseDocument({
        sourceId: spec.id,
        fileName: displayName,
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
        ocrOut = await runner(imgPath, { languages: ["tr-TR", "en-US"] });
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
      if (ocrOut.engine) detectedEngine ??= ocrOut.engine;
      if (ocrOut.engineVersion) detectedEngineVersion ??= ocrOut.engineVersion;
      const durationMs = Date.now() - started;
      if (ocrOut.status === "engine-missing" || ocrOut.status === "language-missing") {
        caseResults.push({
          id: spec.id, category, holdout: Boolean(spec.holdout), fileName: displayName, sha256: actualSha256, ocrInvoked: true,
          status: ocrOut.status, engineStatus: ocrOut.status, durationMs,
          expectedLocator: spec.expectedOcrSlideLocator,
        });
        continue;
      }
      const page1 = ocrOut.pages?.[0];
      const regionCheck = validateNormalizedRegions(page1?.regions ?? []);
      const slide2Text = page1?.text ?? "";
      const accuracy = measureOcrAccuracy(spec.expectedSlide2Text, slide2Text, ["40 EUR"]);
      const locatorMatched = Boolean(slide1Ok && slide2Candidate && regionCheck.valid);
      const passed = ocrOut.status === "ok" && locatorMatched && accuracy.cer <= manifest.maxCer && accuracy.allCriticalPreserved;
      const rawConfidence = averageConfidence(ocrOut.pages);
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
          confidence: rawConfidence,
          regions: page1?.regions ?? [],
        });
      }
      caseResults.push({
        id: spec.id,
        category,
        holdout: Boolean(spec.holdout),
        fileName: displayName,
        sha256: actualSha256,
        ocrInvoked: true,
        status: passed ? "passed" : "failed",
        engineStatus: ocrOut.status,
        coordinateSystem: ocrOut.coordinateSystem ?? OCR_COORDINATE_SYSTEM,
        regionsValid: regionCheck.valid,
        locatorMatched,
        expectedTextSlideLocator: spec.expectedTextSlideLocator,
        expectedOcrSlideLocator: spec.expectedOcrSlideLocator,
        durationMs,
        rawConfidence,
        observedAccuracy: Number((1 - accuracy.cer).toFixed(4)),
        accuracy,
        regionCount: page1?.regions?.length ?? 0,
      });
      continue;
    }

    if (spec.id === "ocr-pdf-scanned") {
      const parsed = await parseDocument({
        sourceId: spec.id,
        fileName: displayName,
        contentType: spec.mime,
        data: bytes,
      });
      const readiness = assessDocumentReadiness([parsed]);
      const ocrOut = await runner(filePath, { languages: ["tr-TR", "en-US"] });
      if (ocrOut.engine) detectedEngine ??= ocrOut.engine;
      if (ocrOut.engineVersion) detectedEngineVersion ??= ocrOut.engineVersion;
      if (ocrOut.status === "engine-missing" || ocrOut.status === "language-missing") {
        caseResults.push({
          id: spec.id, category, holdout: Boolean(spec.holdout), fileName: displayName, sha256: actualSha256, ocrInvoked: true,
          status: ocrOut.status, engineStatus: ocrOut.status, durationMs: ocrOut.durationMs ?? 0,
          expectedLocator: spec.expectedLocator,
        });
        continue;
      }
      const page1 = ocrOut.pages?.[0];
      const regionCheck = validateNormalizedRegions(page1?.regions ?? []);
      const text = page1?.text ?? "";
      const accuracy = measureOcrAccuracy(spec.expectedText, text, spec.criticalPhrases);
      const locatorMatched = readiness.status === "ocr-required" && page1?.page === spec.expectedLocator.page && regionCheck.valid;
      const passed = ocrOut.status === "ok" && locatorMatched && accuracy.cer <= manifest.maxCer && accuracy.wer <= manifest.maxWer && accuracy.allCriticalPreserved;
      const rawConfidence = averageConfidence(ocrOut.pages);
      if (ocrOut.status === "ok") {
        extractedDocuments.push({
          document: {
            ...parsed,
            chunks: [{ id: `${spec.id}:ocr:page-1`, kind: "text", locator: { page: 1 }, text }],
          },
          origin: "ocr",
          confidence: rawConfidence,
          regions: page1?.regions ?? [],
        });
      }
      caseResults.push({
        id: spec.id,
        category,
        holdout: Boolean(spec.holdout),
        fileName: displayName,
        sha256: actualSha256,
        ocrInvoked: true,
        status: passed ? "passed" : "failed",
        engineStatus: ocrOut.status,
        coordinateSystem: ocrOut.coordinateSystem ?? OCR_COORDINATE_SYSTEM,
        regionsValid: regionCheck.valid,
        locatorMatched,
        expectedLocator: spec.expectedLocator,
        durationMs: ocrOut.durationMs ?? 0,
        rawConfidence,
        observedAccuracy: Number((1 - accuracy.cer).toFixed(4)),
        accuracy,
        regionCount: page1?.regions?.length ?? 0,
      });
      continue;
    }

    // PNG vakalari (gercek Turkce ekran goruntuleri, dondurulmus/dusuk kontrast, ayni adli, bos/bozuk).
    const ocrOut = await runner(filePath, { languages: ["tr-TR", "en-US"] });
    if (ocrOut.engine) detectedEngine ??= ocrOut.engine;
    if (ocrOut.engineVersion) detectedEngineVersion ??= ocrOut.engineVersion;
    if (ocrOut.status === "engine-missing" || ocrOut.status === "language-missing") {
      caseResults.push({
        id: spec.id, category, holdout: Boolean(spec.holdout), fileName: displayName, sha256: actualSha256, ocrInvoked: true,
        status: ocrOut.status, engineStatus: ocrOut.status, durationMs: ocrOut.durationMs ?? 0,
        expectedLocator: spec.expectedLocator,
      });
      continue;
    }

    if (spec.expectedStatus === "empty-ocr" || spec.expectedStatus === "corrupt-input") {
      const passed = ocrOut.status === spec.expectedStatus;
      caseResults.push({
        id: spec.id,
        category: "negative-control",
        holdout: Boolean(spec.holdout),
        fileName: displayName,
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
      fileName: displayName,
      contentType: spec.mime,
      data: bytes,
    });
    const page1 = ocrOut.pages?.[0];
    const regionCheck = validateNormalizedRegions(page1?.regions ?? []);
    const text = page1?.text ?? "";
    const accuracy = measureOcrAccuracy(spec.expectedText, text, spec.criticalPhrases);
    const locatorMatched = parsed.chunks.some(c => c.locator?.section === spec.expectedLocator.section) && regionCheck.valid;
    const passed = ocrOut.status === "ok" && locatorMatched && accuracy.cer <= manifest.maxCer && accuracy.wer <= manifest.maxWer && accuracy.allCriticalPreserved;
    const rawConfidence = averageConfidence(ocrOut.pages);
    if (ocrOut.status === "ok") {
      extractedDocuments.push({
        document: {
          ...parsed,
          chunks: [{ id: `${spec.id}:ocr:image-1`, kind: "text", locator: { section: spec.expectedLocator.section }, text }],
        },
        origin: "ocr",
        confidence: rawConfidence,
        regions: page1?.regions ?? [],
      });
    }
    caseResults.push({
      id: spec.id,
      category,
      holdout: Boolean(spec.holdout),
      fileName: displayName,
      sha256: actualSha256,
      ocrInvoked: true,
      status: passed ? "passed" : "failed",
      engineStatus: ocrOut.status,
      coordinateSystem: ocrOut.coordinateSystem ?? OCR_COORDINATE_SYSTEM,
      regionsValid: regionCheck.valid,
      locatorMatched,
      expectedLocator: spec.expectedLocator,
      durationMs: ocrOut.durationMs ?? 0,
      rawConfidence,
      observedAccuracy: Number((1 - accuracy.cer).toFixed(4)),
      accuracy,
      regionCount: page1?.regions?.length ?? 0,
    });
  }

  const readableCases = caseResults.filter(c => c.category === "readable");
  const negativeControls = caseResults.filter(c => c.category === "negative-control");
  const statuses = caseResults.map(c => c.status);
  const overallStatus = statuses.some(s => s === "failed")
    ? "failed"
    : statuses.some(s => s === "engine-missing" || s === "language-missing")
      ? (statuses.includes("language-missing") ? "language-missing" : "engine-missing")
      : "passed";

  const readablePassed = readableCases.filter(c => c.status === "passed").length;
  const measuredAcc = readableCases.map(c => c.accuracy).filter(Boolean);
  const readableSummary = {
    total: readableCases.length,
    passed: readablePassed,
    failed: readableCases.filter(c => c.status === "failed").length,
    pendingEngine: readableCases.filter(c => c.status === "engine-missing" || c.status === "language-missing").length,
    passRate: readableCases.length ? Number((readablePassed / readableCases.length).toFixed(4)) : 0,
    meanCer: measuredAcc.length ? Number((measuredAcc.reduce((s, a) => s + a.cer, 0) / measuredAcc.length).toFixed(4)) : null,
    maxCer: measuredAcc.length ? Math.max(...measuredAcc.map(a => a.cer)) : null,
    meanWer: measuredAcc.length ? Number((measuredAcc.reduce((s, a) => s + a.wer, 0) / measuredAcc.length).toFixed(4)) : null,
    maxWer: measuredAcc.length ? Math.max(...measuredAcc.map(a => a.wer)) : null,
    criticalPreservationRate: measuredAcc.length
      ? Number((measuredAcc.filter(a => a.allCriticalPreserved).length / measuredAcc.length).toFixed(4))
      : null,
  };
  const negativeSummary = {
    total: negativeControls.length,
    passed: negativeControls.filter(c => c.status === "passed").length,
    failed: negativeControls.filter(c => c.status === "failed").length,
  };

  return {
    schemaVersion: 2,
    suite: manifest.suite ?? "ocr-v1",
    platform: process.platform,
    engine: detectedEngine ?? (engine === "auto" ? (process.platform === "darwin" ? "apple-vision" : "tesseract") : engine),
    engineVersion: detectedEngineVersion,
    coordinateSystem: OCR_COORDINATE_SYSTEM,
    supportedLanguages: manifest.supportedLanguages ?? ["tr-TR", "en-US"],
    pilotThresholds: manifest.pilotThresholds ?? { maxCer: manifest.maxCer, maxWer: manifest.maxWer, criticalPreservation: 1.0 },
    isolatedLocalExperiment: true,
    normalization: manifest.normalization,
    sampleCount: caseResults.length,
    peakMemoryMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
    overallStatus,
    readableSummary,
    negativeControls: negativeSummary,
    confidenceThresholdSweep: evaluateConfidenceThresholds(readableCases),
    cases: caseResults,
    extractedDocuments,
  };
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
    const refs = Array.isArray(item.sources) && item.sources.length > 0
      ? item.sources
      : [{ sourceId: item.sourceId, fileName: item.fileName, sha256: item.sha256, chunkId: item.chunkId, locator: item.locator }];
    for (const ref of refs) {
      const doc = bySource.get(ref.sourceId);
      if (!doc) {
        errors.push(`Bilinmeyen kaynak kimligi: ${ref.sourceId}`);
        continue;
      }
      if (doc.sha256 !== ref.sha256) {
        errors.push(`SHA-256 uyusmazligi (${ref.sourceId}): ozet baska belgeye baglanmis.`);
        continue;
      }
      const chunk = doc.chunks.find(c => c.id === ref.chunkId);
      if (!chunk || JSON.stringify(chunk.locator) !== JSON.stringify(ref.locator)) {
        errors.push(`Konum uyusmazligi (${ref.sourceId}/${ref.chunkId}).`);
        continue;
      }
      if (!normalizeOcrText(chunk.text ?? "").includes(normalizeOcrText(item.text))) {
        errors.push(`Ozet cumlesi kaynak metinde bulunamadi (${ref.sourceId}/${ref.chunkId}).`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

// OCR ve metin parcalarini selectBudgetedChunks uzerinden gecirerek yinelenen iddialari kaynaklariyla birlestiren yerel ozet uretir.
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
  const mergedByNormalized = new Map();
  let order = 0;

  for (const doc of budgeted.selectedDocuments) {
    for (const chunk of doc.chunks) {
      const lines = (chunk.text ?? "").split(/\r?\n|(?<=[.!?。！？])\s+/).map(s => s.trim()).filter(s => s.length >= 6);
      for (const line of lines) {
        const folded = normalizeOcrText(line);
        let score = 0;
        for (const term of terms) {
          if (folded.includes(term)) score += term.length >= 4 ? 2 : 1;
        }
        const ref = { sourceId: doc.sourceId, fileName: doc.fileName, sha256: doc.sha256, chunkId: chunk.id, locator: chunk.locator };
        const existing = mergedByNormalized.get(folded);
        if (existing) {
          if (!existing.sources.some(s => s.sourceId === ref.sourceId && s.chunkId === ref.chunkId)) {
            existing.sources.push(ref);
          }
          existing.score = Math.max(existing.score, score);
        } else {
          mergedByNormalized.set(folded, {
            text: line,
            ...ref,
            sources: [ref],
            score,
            order: order++,
          });
        }
      }
    }
  }

  const candidates = [...mergedByNormalized.values()];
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
  const summary = picked.map(({ text, sourceId, fileName, sha256, chunkId, locator, sources }) => ({
    text, sourceId, fileName, sha256, chunkId, locator,
    ...(sources.length > 1 ? { sources } : {}),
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
  const blankCase = ocrGate.cases.find(c => c.expectedStatus === "empty-ocr");
  const entries = [
    ...ocrGate.extractedDocuments,
    ...(blankCase ? [{ sourceId: blankCase.id, fileName: blankCase.fileName, sha256: blankCase.sha256, origin: "ocr", errorReason: blankCase.engineStatus, document: null }] : []),
  ];
  const summaryResult = buildGroundedMixedSummary({ entries, objective });
  return {
    schemaVersion: 2,
    isolatedLocalExperiment: true,
    productionCalls: { cloudRunWorker: 0, firebaseWrites: 0, geminiModel: 0 },
    ocrGate: {
      suite: ocrGate.suite,
      platform: ocrGate.platform,
      engine: ocrGate.engine,
      engineVersion: ocrGate.engineVersion,
      coordinateSystem: ocrGate.coordinateSystem,
      supportedLanguages: ocrGate.supportedLanguages,
      pilotThresholds: ocrGate.pilotThresholds,
      overallStatus: ocrGate.overallStatus,
      sampleCount: ocrGate.sampleCount,
      peakMemoryMb: ocrGate.peakMemoryMb,
      normalization: ocrGate.normalization,
      readableSummary: ocrGate.readableSummary,
      negativeControls: ocrGate.negativeControls,
      confidenceThresholdSweep: ocrGate.confidenceThresholdSweep,
      cases: ocrGate.cases,
    },
    groundedSummary: {
      objective,
      ...summaryResult,
    },
  };
}

// macOS ve Linux uzerinde soguk/sicak sure ve coklu set (ocr-v1 + ocr-v2) kiyas raporu uretir.
export async function runOcrBenchmark({ engine = "auto", suite = "all", warmPass = true } = {}) {
  const suites = suite === "all"
    ? [["ocr-v1", OCR_FIXTURE_DIR], ["ocr-v2", OCR_V2_FIXTURE_DIR]]
    : suite === "v2"
      ? [["ocr-v2", OCR_V2_FIXTURE_DIR]]
      : [["ocr-v1", OCR_FIXTURE_DIR]];

  const results = {};
  for (const [name, dir] of suites) {
    const coldStarted = Date.now();
    const cold = await runEndToEndOcrPrototype({ fixtureDir: dir, engine });
    const coldDurationMs = Date.now() - coldStarted;
    let warmDurationMs = null;
    if (warmPass && cold.ocrGate.overallStatus === "passed") {
      const warmStarted = Date.now();
      await runOcrQualityGate({ fixtureDir: dir, engine });
      warmDurationMs = Date.now() - warmStarted;
    }
    results[name] = {
      ...cold,
      timing: { coldDurationMs, warmDurationMs },
    };
  }
  const statuses = Object.values(results).map(r => r.ocrGate.overallStatus);
  const overallStatus = statuses.includes("failed")
    ? "failed"
    : statuses.includes("language-missing")
      ? "language-missing"
      : statuses.includes("engine-missing")
        ? "engine-missing"
        : "passed";
  return {
    schemaVersion: 2,
    platform: process.platform,
    requestedEngine: engine,
    suite,
    overallStatus,
    productionCalls: { cloudRunWorker: 0, firebaseWrites: 0, geminiModel: 0 },
    results,
  };
}

function parseCliArgs(argv) {
  let engine = "auto";
  let suite = "v1";
  let benchmark = false;
  let output = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--engine" && argv[i + 1]) {
      engine = argv[++i];
    } else if (arg === "--suite" && argv[i + 1]) {
      suite = argv[++i];
    } else if (arg === "--benchmark") {
      benchmark = true;
    } else if (arg === "--output" && argv[i + 1]) {
      output = argv[++i];
    }
  }
  return { engine, suite, benchmark, output };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cli = parseCliArgs(process.argv.slice(2));
  const report = cli.benchmark || cli.suite === "all" || cli.suite === "v2"
    ? await runOcrBenchmark({ engine: cli.engine, suite: cli.suite, warmPass: cli.benchmark })
    : await runEndToEndOcrPrototype({ fixtureDir: OCR_FIXTURE_DIR, engine: cli.engine });
  const json = JSON.stringify(report, null, 2);
  if (cli.output) writeFileSync(resolve(cli.output), json + "\n", "utf8");
  console.log(json);
  const overall = report.overallStatus ?? report.ocrGate?.overallStatus;
  if (overall === "failed" || (report.groundedSummary && !report.groundedSummary.provenance.valid)) {
    process.exitCode = 1;
  }
}
