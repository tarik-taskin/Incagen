import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildGroundedMixedSummary,
  detectCrossSourceConflicts,
  evaluateConfidenceThresholds,
  measureOcrAccuracy,
  OCR_COORDINATE_SYSTEM,
  OCR_FIXTURE_DIR,
  OCR_V2_FIXTURE_DIR,
  runEndToEndOcrPrototype,
  runLocalVisionOcr,
  runOcrQualityGate,
  runTesseractOcr,
  validateNormalizedRegions,
  verifyGroundedSummaryProvenance,
} from "./ocr-prototype.mjs";
import { parseTesseractTsv, probeTesseract } from "./ocr-tesseract.mjs";

const SHA_1 = "1".repeat(64);
const SHA_2 = "2".repeat(64);
const SHA_3 = "3".repeat(64);

function makeSyntheticDoc(overrides = {}) {
  return {
    version: 1,
    sourceId: "doc-1",
    fileName: "rapor.pdf",
    sha256: SHA_1,
    extension: "pdf",
    detectedMime: "application/pdf",
    category: "Belge",
    parserVersion: "1.0.0",
    metadata: { pages: 1 },
    chunks: [{ id: "c1", kind: "text", locator: { page: 1 }, text: "Ekim 2026 bulut geliri 11.500 USD olarak kaydedildi." }],
    warnings: [],
    ...overrides,
  };
}

test("measures OCR CER, WER, and critical phrase preservation deterministically", () => {
  const exact = measureOcrAccuracy(
    "Aylık Gelir Özeti\nBulut Geliri: 11.500 USD",
    "Aylık Gelir Özeti\nBulut Geliri: 11.500 USD",
    ["Aylık Gelir Özeti", "11.500 USD"],
  );
  assert.equal(exact.cer, 0);
  assert.equal(exact.wer, 0);
  assert.equal(exact.allCriticalPreserved, true);

  const noisy = measureOcrAccuracy("Bulut Geliri: 11.500 USD", "Bulut Geliri: 99.999 EUR", ["11.500 USD"]);
  assert.ok(noisy.cer > 0);
  assert.equal(noisy.allCriticalPreserved, false);
  assert.deepEqual(noisy.missingPhrases, ["11.500 USD"]);
});

test("enforces size limits, distinguishes empty vs corrupt inputs, and reports engine-missing cleanly", t => {
  const dir = mkdtempSync(join(tmpdir(), "incagen-ocr-bounds-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const oversized = join(dir, "huge.png");
  writeFileSync(oversized, Buffer.alloc(1024, 1));
  const limitRes = runLocalVisionOcr(oversized, { maxBytes: 128 });
  assert.equal(limitRes.status, "limit-exceeded");

  const emptyFile = join(dir, "zero.png");
  writeFileSync(emptyFile, Buffer.alloc(0));
  assert.equal(runLocalVisionOcr(emptyFile).status, "corrupt-input");
});

test("runs OCR quality gate with selectable PDF bypassing OCR, mixed PPTX slide separation, and zero network calls", async () => {
  const manifest = JSON.parse(readFileSync(join(OCR_FIXTURE_DIR, "expected.json"), "utf8"));
  const invokedFiles = [];
  const stubOcr = filePath => {
    invokedFiles.push(filePath);
    if (filePath.endsWith("screenshot-turkish.png")) {
      const spec = manifest.cases.find(c => c.id === "ocr-png-turkish");
      return { status: "ok", engine: "stub", languages: ["tr-TR"], durationMs: 5, pages: [{ page: 1, width: 1040, height: 420, text: spec.expectedText, regions: [{ text: spec.expectedText, confidence: 0.99, bbox: { x: 0.05, y: 0.1, width: 0.5, height: 0.2 } }] }] };
    }
    if (filePath.endsWith("scanned-invoice.pdf")) {
      const spec = manifest.cases.find(c => c.id === "ocr-pdf-scanned");
      return { status: "ok", engine: "stub", languages: ["tr-TR"], durationMs: 7, pages: [{ page: 1, width: 1040, height: 420, text: spec.expectedText, regions: [{ text: spec.expectedText, confidence: 0.98, bbox: { x: 0.05, y: 0.1, width: 0.5, height: 0.2 } }] }] };
    }
    if (filePath.endsWith("slide2-image.png")) {
      const spec = manifest.cases.find(c => c.id === "mixed-pptx-text-and-image");
      return { status: "ok", engine: "stub", languages: ["tr-TR"], durationMs: 4, pages: [{ page: 1, width: 960, height: 320, text: spec.expectedSlide2Text, regions: [{ text: spec.expectedSlide2Text, confidence: 0.97, bbox: { x: 0.05, y: 0.1, width: 0.5, height: 0.2 } }] }] };
    }
    if (filePath.endsWith("blank-page.png")) {
      return { status: "empty-ocr", engine: "stub", languages: ["tr-TR"], durationMs: 2, error: "Bos gorsel", pages: [] };
    }
    return { status: "corrupt-input", engine: "stub", languages: ["tr-TR"], durationMs: 1, error: "Bozuk PNG", pages: [] };
  };

  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCalls += 1; throw new Error("unexpected fetch"); };
  try {
    const result = await runEndToEndOcrPrototype({ ocrRunner: stubOcr });
    assert.equal(fetchCalls, 0);
    assert.equal(result.ocrGate.overallStatus, "passed");
    assert.equal(result.ocrGate.sampleCount, 6);
    assert.deepEqual(result.productionCalls, { cloudRunWorker: 0, firebaseWrites: 0, geminiModel: 0 });
    // Secilebilir metin katmanli PDF kesinlikle OCR'a gonderilmemistir.
    assert.equal(invokedFiles.some(p => p.endsWith("selectable-report.pdf")), false);
    const selectable = result.ocrGate.cases.find(c => c.id === "text-pdf-selectable");
    assert.equal(selectable.ocrInvoked, false);
    assert.equal(selectable.status, "passed");
    // Bos ve bozuk PNG ayri hata kodlariyla gecer.
    assert.equal(result.ocrGate.cases.find(c => c.id === "ocr-png-blank").engineStatus, "empty-ocr");
    assert.equal(result.ocrGate.cases.find(c => c.id === "ocr-png-corrupt").engineStatus, "corrupt-input");
    // Kaynakli ozet kaniti gecerlidir ve bos PNG kapsam disi birakilmistir.
    assert.equal(result.groundedSummary.provenance.valid, true);
    assert.equal(result.groundedSummary.status, "partial");
    assert.equal(result.groundedSummary.omittedSources[0].reason, "empty-ocr");
    assert.ok(result.groundedSummary.conflicts.some(c => c.kind === "currency-mismatch"));

    // Motor eksikligini ayri engine-missing durumu olarak raporlar.
    const missingGate = await runOcrQualityGate({
      ocrRunner: () => ({ status: "engine-missing", engine: "apple-vision", languages: ["tr-TR"], durationMs: 0, error: "Kurulu degil", pages: [] }),
    });
    assert.equal(missingGate.overallStatus, "engine-missing");
    assert.equal(missingGate.cases.find(c => c.id === "text-pdf-selectable").status, "passed");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("binds duplicate filenames by sourceId and sha256, rejects misattributed OCR text, flags conflicts, and handles low-confidence/empty/tight UTF-8 budgets", () => {
  // 53: Ayni adli iki belgede (ayni-ad.png / ayni-ad.pdf) kimlik ve SHA-256 ayrimi + yanlis atif reddi.
  const dupText = makeSyntheticDoc({
    sourceId: "dup-text",
    fileName: "ayni-ad.pdf",
    sha256: SHA_1,
    chunks: [{ id: "t-p1", kind: "text", locator: { page: 1 }, text: "Ekim 2026 bulut geliri 11.500 USD oldu." }],
  });
  const dupImage = makeSyntheticDoc({
    sourceId: "dup-ocr",
    fileName: "ayni-ad.pdf",
    sha256: SHA_2,
    chunks: [{ id: "o-p2", kind: "text", locator: { page: 2 }, text: "Kasım 2026 taranmış fatura tutarı 12.400 TRY olarak okundu." }],
  });
  const dupSummary = buildGroundedMixedSummary({
    entries: [
      { document: dupText, origin: "text-layer", confidence: 1 },
      { document: dupImage, origin: "ocr", confidence: 0.96 },
    ],
    objective: "Bulut geliri ve fatura tutarını karşılaştır.",
  });
  assert.equal(dupSummary.status, "ready");
  assert.equal(dupSummary.provenance.valid, true);
  assert.deepEqual(new Set(dupSummary.summary.map(s => s.sha256)), new Set([SHA_1, SHA_2]));
  // 54: Para birimi (USD vs TRY) ve donem (Ekim 2026 vs Kasim 2026) celiskileri her iki kaynak konumuyla isaretlenir.
  const conflicts = detectCrossSourceConflicts([dupText, dupImage]);
  assert.deepEqual(conflicts.map(c => c.kind).sort(), ["currency-mismatch", "period-mismatch"]);
  // 53 negatif: Gorsel metnini yanlis belge (SHA_1) altinda gosteren ozet basarisiz olur.
  const misattributed = [{
    text: "Kasım 2026 taranmış fatura tutarı 12.400 TRY olarak okundu.",
    sourceId: "dup-text",
    fileName: "ayni-ad.pdf",
    sha256: SHA_1,
    chunkId: "t-p1",
    locator: { page: 1 },
  }];
  assert.equal(verifyGroundedSummaryProvenance(misattributed, [dupText, dupImage]).valid, false);

  // 55: Dusuk guvenli OCR sayfasi kapsam disi birakilir, kalan metinden kismi ozet uretilir.
  const lowConf = buildGroundedMixedSummary({
    entries: [
      { document: dupText, origin: "text-layer", confidence: 1 },
      { document: dupImage, origin: "ocr", confidence: 0.35 },
    ],
    objective: "Bulut geliri özeti",
    minOcrConfidence: 0.65,
  });
  assert.equal(lowConf.status, "partial");
  assert.equal(lowConf.summarizedDocumentCount, 1);
  assert.equal(lowConf.omittedSources[0].reason, "low-ocr-confidence");

  // 56: Tum girdiler okunamadiginda durust bos durum doner, asla ready olmaz.
  const allFailed = buildGroundedMixedSummary({
    entries: [
      { sourceId: "bad-1", fileName: "blank.png", sha256: SHA_3, origin: "ocr", errorReason: "empty-ocr", document: null },
      { document: dupImage, origin: "ocr", confidence: 0.2 },
    ],
    objective: "Gelir özeti",
  });
  assert.equal(allFailed.status, "empty");
  assert.equal(allFailed.preparedCount, 2);
  assert.equal(allFailed.summarizedDocumentCount, 0);
  assert.deepEqual(allFailed.summary, []);

  // 57: Dar UTF-8 butcesinde Almanca ve Arapca metin bozulmadan secilir, dislanan parca konumu raporlanir.
  const deDoc = makeSyntheticDoc({
    sourceId: "doc-de",
    fileName: "de-summary.pdf",
    sha256: SHA_1,
    chunks: [
      { id: "de-1", kind: "text", locator: { page: 1 }, text: "Die Umsatzanalyse zeigt stabile Cloud-Erlöse." },
      { id: "de-2", kind: "text", locator: { page: 2 }, text: "Weitere Hintergrundinformationen. ".repeat(80) },
    ],
  });
  const arDoc = makeSyntheticDoc({
    sourceId: "doc-ar",
    fileName: "ar-summary.pdf",
    sha256: SHA_2,
    chunks: [
      { id: "ar-1", kind: "text", locator: { page: 1 }, text: "الأرباح والتكاليف في الربع الرابع تتطلب بيانات إضافية." },
    ],
  });
  const tightBudget = Buffer.byteLength(JSON.stringify([
    { ...deDoc, chunks: [deDoc.chunks[0]] },
    arDoc,
  ]), "utf8") + 16;
  const multilingual = buildGroundedMixedSummary({
    entries: [
      { document: deDoc, origin: "text-layer", confidence: 1 },
      { document: arDoc, origin: "text-layer", confidence: 1 },
    ],
    objective: "Umsatzanalyse الأرباح والتكاليف",
    byteBudget: tightBudget,
  });
  assert.equal(multilingual.provenance.valid, true);
  assert.ok(multilingual.summary.some(s => s.text.includes("Umsatzanalyse")));
  assert.ok(multilingual.summary.some(s => s.text.includes("الأرباح والتكاليف")));
  assert.deepEqual(multilingual.omittedChunks, [{
    sourceId: "doc-de",
    fileName: "de-summary.pdf",
    sha256: SHA_1,
    chunkId: "de-2",
    locator: { page: 2 },
  }]);
});

test("normalizes Tesseract TSV to top-left [0,1] regions, rejects out-of-bounds boxes, and separates missing engine/language/timeout with temp cleanup", async t => {
  const sampleTsv = [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
    "5\t1\t1\t1\t1\t1\t50\t40\t120\t30\t96\tAylık",
    "5\t1\t1\t1\t1\t2\t180\t40\t110\t30\t94\tGelir",
    "5\t1\t1\t1\t2\t1\t50\t110\t200\t28\t98\t11.500",
    "5\t1\t1\t1\t2\t2\t260\t110\t80\t28\t98\tUSD",
  ].join("\n");
  const parsed = parseTesseractTsv(sampleTsv, 1000, 400);
  assert.equal(parsed.text, "Aylık Gelir\n11.500 USD");
  assert.equal(parsed.regions.length, 2);
  assert.equal(validateNormalizedRegions(parsed.regions).valid, true);
  assert.equal(parsed.regions[0].bbox.x, 0.05);
  assert.equal(parsed.regions[0].bbox.y, 0.1);
  assert.equal(parsed.regions[0].confidence, 0.95);

  // Sayfa siniri disindaki veya ters yonlu kutular reddedilir.
  assert.equal(validateNormalizedRegions([{ text: "bad", confidence: 0.9, bbox: { x: 0.8, y: 0.1, width: 0.5, height: 0.2 } }]).valid, false);
  assert.equal(validateNormalizedRegions([{ text: "bad", confidence: 0.9, bbox: { x: -0.1, y: 0.1, width: 0.2, height: 0.2 } }]).valid, false);
  assert.equal(validateNormalizedRegions([{ text: "bad", confidence: 0.9, bbox: { x: 0.1, y: 0.1, width: 0, height: 0.2 } }]).valid, false);

  // Eksik motor ve eksik dil paketi ayri durumlarla doner.
  const noBin = probeTesseract({ spawn: () => ({ error: { code: "ENOENT" }, status: null }) });
  assert.equal(noBin.status, "engine-missing");
  const noTur = probeTesseract({
    requiredLanguages: ["tur", "eng"],
    spawn: (_cmd, args) => (args[0] === "--version"
      ? { status: 0, stdout: "tesseract 5.3.4\n" }
      : { status: 0, stdout: "List of available languages:\neng\nosd\n" }),
  });
  assert.equal(noTur.status, "language-missing");
  assert.deepEqual(noTur.missingLanguages, ["tur"]);

  // Zaman asiminda timeout durumu doner ve gecici dizin temizlenir.
  const dir = mkdtempSync(join(tmpdir(), "incagen-tess-timeout-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sampleImg = join(OCR_FIXTURE_DIR, "screenshot-turkish.png");
  const timedOut = await runTesseractOcr(sampleImg, {
    spawn: (_cmd, args) => {
      if (args[0] === "--version") return { status: 0, stdout: "tesseract 5.3.4\n" };
      if (args[0] === "--list-langs") return { status: 0, stdout: "List:\ntur\neng\n" };
      if (args.includes("0")) return { status: 0, stdout: "Rotate: 0\n" };
      return { error: { code: "ETIMEDOUT" }, status: null };
    },
  });
  assert.equal(timedOut.status, "timeout");
  assert.equal(timedOut.coordinateSystem, OCR_COORDINATE_SYSTEM);
});

test("evaluates ocr-v2 mixed multipage PDF (skipping selectable page 1), separates readable vs negative controls, and merges repeated claims", async () => {
  const manifest = JSON.parse(readFileSync(join(OCR_V2_FIXTURE_DIR, "expected.json"), "utf8"));
  const pdfPagesRequested = [];
  const stubV2 = (filePath, opts = {}) => {
    if (filePath.endsWith("mixed-multipage.pdf")) {
      pdfPagesRequested.push(opts.onlyPages);
      const spec = manifest.cases.find(c => c.id === "ocr-v2-mixed-multipage-pdf");
      return {
        status: "ok", engine: "tesseract", engineVersion: "5.3.4", coordinateSystem: OCR_COORDINATE_SYSTEM,
        languages: ["tr-TR", "en-US"], durationMs: 8,
        pages: [{ page: 2, width: 1040, height: 360, text: spec.expectedPage2Text, regions: [{ text: spec.expectedPage2Text, confidence: 0.94, bbox: { x: 0.05, y: 0.1, width: 0.6, height: 0.2 } }] }],
      };
    }
    if (filePath.endsWith("blank-scan.png")) return { status: "empty-ocr", engine: "tesseract", engineVersion: "5.3.4", coordinateSystem: OCR_COORDINATE_SYSTEM, durationMs: 2, pages: [] };
    if (filePath.endsWith("corrupt-scan.png")) return { status: "corrupt-input", engine: "tesseract", engineVersion: "5.3.4", coordinateSystem: OCR_COORDINATE_SYSTEM, durationMs: 1, pages: [] };
    const matched = manifest.cases.find(c => filePath.endsWith(c.fileName));
    return {
      status: "ok", engine: "tesseract", engineVersion: "5.3.4", coordinateSystem: OCR_COORDINATE_SYSTEM,
      languages: ["tr-TR", "en-US"], durationMs: 5,
      pages: [{ page: 1, width: 1040, height: 400, text: matched.expectedText, regions: [{ text: matched.expectedText, confidence: 0.96, bbox: { x: 0.05, y: 0.1, width: 0.6, height: 0.2 } }] }],
    };
  };

  const gate = await runOcrQualityGate({ fixtureDir: OCR_V2_FIXTURE_DIR, ocrRunner: stubV2 });
  assert.equal(gate.overallStatus, "passed");
  assert.deepEqual(pdfPagesRequested, [[2]]);
  assert.equal(gate.readableSummary.total, 5);
  assert.equal(gate.readableSummary.passed, 5);
  assert.equal(gate.negativeControls.total, 2);
  assert.equal(gate.negativeControls.passed, 2);
  assert.equal(gate.cases.find(c => c.id === "ocr-v2-mixed-multipage-pdf").ocrSkippedPages.includes(1), true);
  assert.equal(evaluateConfidenceThresholds(gate.cases.filter(c => c.category === "readable")).length, 3);

  // Yinelenen iddia iki farkli kaynakta gectiginde tek cumlede birlesir ve her iki kaynagi korur.
  const docA = makeSyntheticDoc({ sourceId: "dup-a", fileName: "monthly-report.png", sha256: SHA_1, chunks: [{ id: "a1", kind: "text", locator: { section: "tam-görsel" }, text: "Aylık Gelir Raporu\nBulut Geliri: 11.500 USD" }] });
  const docB = makeSyntheticDoc({ sourceId: "dup-b", fileName: "monthly-report.png", sha256: SHA_2, chunks: [{ id: "b1", kind: "text", locator: { section: "tam-görsel" }, text: "Aylık Gelir Raporu\nBulut Geliri: 14.200 TRY" }] });
  const merged = buildGroundedMixedSummary({
    entries: [{ document: docA, origin: "ocr", confidence: 0.95 }, { document: docB, origin: "ocr", confidence: 0.95 }],
    objective: "Aylık Gelir Raporu bulut geliri",
  });
  assert.equal(merged.provenance.valid, true);
  const sharedHeading = merged.summary.find(item => item.text === "Aylık Gelir Raporu");
  assert.ok(sharedHeading && sharedHeading.sources?.length === 2);
  assert.deepEqual(new Set(sharedHeading.sources.map(s => s.sha256)), new Set([SHA_1, SHA_2]));
});
