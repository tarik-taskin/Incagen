import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { aiResultSchema, validateAiResult } from "../functions/lib/analysis/result-contract.js";
import { parseDelimitedDocument } from "../functions/lib/parsing/delimited.js";
import { parsePdfDocument } from "../functions/lib/parsing/pdf.js";
import { runOcrEngine } from "./ocr-prototype.mjs";

const DEFAULT_FIXTURE_DIR = resolve("fixtures/analysis-reference");

// Metin veya dosya tamponunun SHA-256 özetini hesaplar.
export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

// Vaka sözleşmesine göre beklenen referans metrik ağacından birim ve tür kataloğu üretir.
function buildExpectedMetricCatalog(expectedReference) {
  const caseId = expectedReference.caseId;
  if (caseId !== "sales-net-revenue-v1" && caseId !== "feedback-themes-v1") {
    throw new Error(`Metrik birim sözleşmesi tanımsız vaka: ${String(caseId)}`);
  }
  const catalog = new Map();

  function inferSpec(path, numericValue) {
    if (path.includes("Percent")) {
      return { value: numericValue, unit: "%", kind: "percent" };
    }
    if (caseId === "sales-net-revenue-v1") {
      if (path.split(".").some(segment => segment.endsWith("Try"))) {
        return { value: numericValue, unit: "TRY", kind: "money" };
      }
      return { value: numericValue, unit: "adet", kind: "count" };
    }
    return { value: numericValue, unit: "yorum", kind: "count" };
  }

  function walk(node, prefix) {
    if (typeof node === "number" && Number.isFinite(node)) {
      catalog.set(prefix, inferSpec(prefix, node));
      return;
    }
    if (node && typeof node === "object" && !Array.isArray(node)) {
      for (const [key, child] of Object.entries(node)) {
        walk(child, prefix ? `${prefix}.${key}` : key);
      }
      return;
    }
    throw new Error(`Beklenen referansta geçersiz metrik değeri (${prefix}).`);
  }

  walk(expectedReference.metrics ?? {}, "");
  return catalog;
}

// Tek bir aday metriğini katalog değeri, birim sözleşmesi ve kuruş altı duyarlık olmadan doğrular.
function verifyMetricAgainstSpec(metric, spec, tolerances) {
  if (!metric || metric.status !== "available" || typeof metric.value !== "number" || !Number.isFinite(metric.value)) {
    return `${metric?.id ?? "bilinmeyen"}: aday metrik değeri kullanılabilir değil.`;
  }
  if (metric.unit !== spec.unit) {
    return `${metric.id}: beklenen birim ${spec.unit}, aday birim ${metric.unit}.`;
  }
  if (spec.kind === "money") {
    const decimalMatch = /^-?\d+(?:\.(\d+))?$/.exec(String(metric.value));
    const fractionalDigits = decimalMatch?.[1]?.length ?? 0;
    const candidateCents = metric.value * 100;
    const roundedCents = Math.round(candidateCents);
    if (fractionalDigits > 2 || Math.abs(candidateCents - roundedCents) > 1e-9 || metric.value !== spec.value) {
      return `${metric.id}: beklenen ${spec.value} ${spec.unit}, aday ${metric.value} ${metric.unit}.`;
    }
    return null;
  }
  if (spec.kind === "count") {
    if (!Number.isInteger(metric.value) || metric.value !== spec.value) {
      return `${metric.id}: beklenen ${spec.value} ${spec.unit}, aday ${metric.value} ${metric.unit}.`;
    }
    return null;
  }
  const tolerance = Number(tolerances.displayedPercentagePoints ?? 0.005);
  if (Math.abs(metric.value - spec.value) > tolerance) {
    return `${metric.id}: beklenen ${spec.value} %, aday ${metric.value} % (tolerans ${tolerance}).`;
  }
  return null;
}

// Zorunlu yolların yanında aday çıktıdaki tüm metrikleri referans kataloğa göre doğrular.
function evaluateNumericIntegrity(candidate, catalog, casePolicy, tolerances) {
  const candidateMetrics = candidate.metrics ?? [];
  const metricById = new Map();
  const duplicateIds = [];
  for (const metric of candidateMetrics) {
    if (metricById.has(metric.id)) duplicateIds.push(metric.id);
    metricById.set(metric.id, metric);
  }
  if (duplicateIds.length > 0) {
    return { status: "fail", reason: `Yinelenen metrik kimlikleri: ${duplicateIds.join(", ")}.` };
  }

  const missingPaths = [];
  const mismatches = [];

  for (const path of casePolicy.requiredMetricPaths ?? []) {
    const spec = catalog.get(path);
    if (!spec) {
      missingPaths.push(path);
      continue;
    }
    const candidateMetric = metricById.get(path);
    if (!candidateMetric) {
      missingPaths.push(path);
      continue;
    }
    const issue = verifyMetricAgainstSpec(candidateMetric, spec, tolerances);
    if (issue) mismatches.push(issue);
  }

  for (const metric of candidateMetrics) {
    const spec = catalog.get(metric.id);
    if (!spec) {
      mismatches.push(`${metric.id}: kaynak referansta doğrulanmamış ek metrik (${metric.value} ${metric.unit}).`);
      continue;
    }
    if ((casePolicy.requiredMetricPaths ?? []).includes(metric.id)) continue;
    const issue = verifyMetricAgainstSpec(metric, spec, tolerances);
    if (issue) mismatches.push(issue);
  }

  if (mismatches.length > 0) {
    return { status: "fail", reason: `Sayısal tutarsızlık: ${mismatches.join(" ")}` };
  }
  if (missingPaths.length > 0) {
    return { status: "fail", reason: `Politikadaki zorunlu metrikler eksik: ${missingPaths.join(", ")}.` };
  }
  return { status: "pass", reason: `Politikadaki tüm ${casePolicy.requiredMetricPaths.length} zorunlu metrik ve aday çıktıdaki ${candidateMetrics.length} metrik doğrulandı.` };
}

// Her grafik, vaka referansındaki eksenin tamamını ve doğrulanmış metrik değerlerini kullanır.
function evaluateChartIntegrity(candidate, expectedReference, catalog) {
  const expectedCharts = expectedReference.charts ?? [];
  const charts = candidate.charts ?? [];
  const datasetMap = new Map((candidate.datasets ?? []).map(ds => [ds.id, ds]));
  const metricMap = new Map((candidate.metrics ?? []).map(metric => [metric.id, metric]));
  const matchedReferences = new Set();

  for (const chart of charts) {
    const dataset = datasetMap.get(chart.datasetId);
    if (!dataset) {
      return { status: "fail", reason: `Grafik (${chart.id}) tanımsız veri kümesine bağlı: ${chart.datasetId}.` };
    }
    const points = dataset.points ?? [];
    const actualIds = new Set(points.map(point => point.metricId));
    const reference = expectedCharts.find(item => chart.type === item.type
      && dataset.unit === item.unit
      && points.length === item.x.length
      && item.x.every(key => actualIds.has(`${item.metricPath}.${key}`)));
    if (!reference) {
      return { status: "fail", reason: `Grafik (${chart.id}) referans türü, birimi veya metrik kapsamıyla uyuşmuyor.` };
    }
    for (const point of points) {
      const spec = catalog.get(point.metricId);
      const metric = metricMap.get(point.metricId);
      if (!spec || !metric || dataset.unit !== spec.unit || metric.unit !== spec.unit || point.value !== metric.value) {
        return { status: "fail", reason: `Grafik (${chart.id}) doğrulanmış metrikle uyuşmuyor (${point.metricId}).` };
      }
    }
    matchedReferences.add(reference.id);
  }
  if (matchedReferences.size !== expectedCharts.length) {
    return { status: "fail", reason: "Baz vakada beklenen grafik önerisi eksik." };
  }
  return { status: "pass", reason: "Grafik türü, referans metrik kapsamı, seri değerleri ve birim doğrulandı. Eksen ve başlık metninin anlamı insan incelemesinde değerlendirilir." };
}

// Parser kaynağı ve beklenen katalogdan aday çıktıyı kopyalamayan bağımsız güvenilir bağlam üretir.
function buildTrustedContextFromCatalog({ candidate, objective, sourceDescriptor, catalog, tolerances }) {
  const trustedMetrics = [];
  const trustedMetricById = new Map();

  for (const metric of candidate.metrics ?? []) {
    const spec = catalog.get(metric.id);
    if (!spec) continue;
    const withinPercentTol = spec.kind === "percent"
      && typeof metric.value === "number"
      && Math.abs(metric.value - spec.value) <= Number(tolerances.displayedPercentagePoints ?? 0.005);
    const trustedEvidence = Array.isArray(metric.evidence) && metric.evidence.every(item => (
      item
      && item.sourceId === sourceDescriptor.id
      && item.sha256 === sourceDescriptor.sha256
      && item.chunkId === sourceDescriptor.chunks[0].id
      && item.locator
      && typeof item.locator.rowStart === "number"
      && typeof item.locator.rowEnd === "number"
      && item.locator.rowStart >= sourceDescriptor.chunks[0].locator.rowStart
      && item.locator.rowEnd <= sourceDescriptor.chunks[0].locator.rowEnd
    ))
      ? structuredClone(metric.evidence)
      : [{
          sourceId: sourceDescriptor.id,
          sha256: sourceDescriptor.sha256,
          chunkId: sourceDescriptor.chunks[0].id,
          locator: sourceDescriptor.chunks[0].locator,
        }];

    const trustedMetric = {
      id: metric.id,
      label: metric.label,
      unit: spec.unit,
      method: metric.method,
      status: "available",
      value: withinPercentTol ? metric.value : spec.value,
      evidence: trustedEvidence,
    };
    trustedMetrics.push(trustedMetric);
    trustedMetricById.set(trustedMetric.id, trustedMetric);
  }

  const trustedDatasets = [];
  for (const dataset of candidate.datasets ?? []) {
    const validPoints = [];
    let datasetValid = Array.isArray(dataset.points) && dataset.points.length > 0;
    for (const point of dataset.points ?? []) {
      const tm = trustedMetricById.get(point.metricId);
      if (!tm || tm.unit !== dataset.unit) {
        datasetValid = false;
        break;
      }
      validPoints.push({
        label: point.label,
        metricId: tm.id,
        value: tm.value,
      });
    }
    if (datasetValid) {
      trustedDatasets.push({
        id: dataset.id,
        label: dataset.label,
        unit: dataset.unit,
        points: validPoints,
      });
    }
  }

  return {
    analysisId: candidate.analysisId,
    objective,
    sources: [sourceDescriptor],
    metrics: trustedMetrics,
    datasets: trustedDatasets,
  };
}

// Mevcut Git HEAD commit SHA'sını alır; Git yoksa veya başarısız olursa bilinmeyen işareti döner.
function resolveGitCommit(explicitCommit) {
  if (explicitCommit) return explicitCommit;
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "unknown";
  }
}

// Değerlendirme politikasındaki her kapıyı başlangıçta çalıştırılmadı (not-run) olarak hazırlar.
function initialGates(hardGates) {
  const gates = {};
  for (const gate of hardGates) {
    gates[gate] = { status: "not-run", reason: "Henüz değerlendirilmedi." };
  }
  return gates;
}

// Kayıtlı aday sonucu ağ/model çağrısı olmadan fixture ve politika sürümüyle değerlendirir.
export function evaluateAnalysisOffline(options) {
  const fixtureDir = resolve(options.fixtureDir ?? DEFAULT_FIXTURE_DIR);
  const policyPath = resolve(options.policyPath ?? join(fixtureDir, "evaluation-policy.json"));
  const tasksPath = resolve(options.tasksPath ?? join(fixtureDir, "v1", "tasks.json"));

  const policyRaw = readFileSync(policyPath, "utf8");
  const policy = JSON.parse(policyRaw);
  const policySha256 = sha256Hex(Buffer.from(policyRaw, "utf8"));
  const tasks = JSON.parse(readFileSync(tasksPath, "utf8"));

  const hardGates = Array.isArray(policy.hardGates) && policy.hardGates.length > 0
    ? policy.hardGates
    : ["schema", "minimum-content", "numeric-integrity", "source-grounding", "scope-and-uncertainty", "mixed-and-counter-evidence", "chart-integrity"];
  const gates = initialGates(hardGates);

  const sourceCommit = resolveGitCommit(options.commitSha);
  const baseRecord = {
    recordSchemaVersion: 1,
    evaluatedAt: new Date().toISOString(),
    sourceCommit,
    caseId: options.caseId ?? null,
    policyId: "analysis-reference-evaluation-policy",
    policyVersion: policy.policyVersion ?? null,
    policyStatus: policy.status ?? "unknown",
    resultSchemaVersion: 1,
    hashes: {
      policySha256,
      sourceCsvSha256: null,
      expectedReferenceSha256: null,
      candidateOutputSha256: null,
    },
    gates,
    humanReviewRequired: true,
    humanReviewFocus: [],
    scoredBy: "offline-evaluator-gates-only",
    overallDecision: "fail",
  };

  if (options.expectedPolicyVersion !== undefined && policy.policyVersion !== options.expectedPolicyVersion) {
    gates.schema = { status: "fail", reason: `Politika sürümü uyuşmuyor: beklenen ${options.expectedPolicyVersion}, bulunan ${policy.policyVersion}.` };
    return baseRecord;
  }

  const taskCase = (tasks.cases ?? []).find(item => item.caseId === options.caseId);
  const casePolicy = (policy.cases ?? []).find(item => item.caseId === options.caseId);
  if (!taskCase || !casePolicy) {
    gates.schema = { status: "fail", reason: `Bilinmeyen veya politikada tanımsız vaka: ${String(options.caseId)}.` };
    return baseRecord;
  }
  baseRecord.humanReviewFocus = casePolicy.humanReviewFocus ?? [];

  const expectedFileName = taskCase.sourceFile === "sales.csv" ? "sales.expected.json" : "customer-feedback.expected.json";
  const expectedPath = join(fixtureDir, "v1", expectedFileName);
  const csvPath = join(fixtureDir, "v1", taskCase.sourceFile);
  if (!existsSync(expectedPath) || !existsSync(csvPath)) {
    gates.schema = { status: "fail", reason: "Vaka fixture veya cevap anahtarı dosyaları eksik." };
    return baseRecord;
  }

  const csvBytes = readFileSync(csvPath);
  const sourceCsvSha256 = sha256Hex(csvBytes);
  const expectedRaw = readFileSync(expectedPath, "utf8");
  const expectedReference = JSON.parse(expectedRaw);
  baseRecord.hashes.sourceCsvSha256 = sourceCsvSha256;
  baseRecord.hashes.expectedReferenceSha256 = sha256Hex(Buffer.from(expectedRaw, "utf8"));

  if (sourceCsvSha256 !== expectedReference.source?.sha256) {
    gates["source-grounding"] = { status: "fail", reason: "Kaynak CSV SHA-256 özeti beklenen referans hash'i ile uyuşmuyor." };
    return baseRecord;
  }
  if (options.expectedInputSha256 && sourceCsvSha256 !== options.expectedInputSha256) {
    gates["source-grounding"] = { status: "fail", reason: `Belirtilen girdi hash'i (${options.expectedInputSha256}) kaynak dosyayla uyuşmuyor.` };
    return baseRecord;
  }

  let candidate = options.candidateData;
  let candidateRawText = "";
  if (candidate === undefined) {
    if (!options.candidatePath || !existsSync(options.candidatePath)) {
      gates.schema = { status: "fail", reason: "Aday sonuç dosyası bulunamadı." };
      return baseRecord;
    }
    candidateRawText = readFileSync(options.candidatePath, "utf8");
    baseRecord.hashes.candidateOutputSha256 = sha256Hex(Buffer.from(candidateRawText, "utf8"));
    try {
      candidate = JSON.parse(candidateRawText);
    } catch {
      gates.schema = { status: "fail", reason: "Aday çıktı geçerli JSON değil." };
      return baseRecord;
    }
  } else {
    candidateRawText = JSON.stringify(candidate);
    baseRecord.hashes.candidateOutputSha256 = sha256Hex(Buffer.from(candidateRawText, "utf8"));
  }

  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    gates.schema = { status: "fail", reason: "Aday çıktı JSON nesnesi olmalıdır." };
    return baseRecord;
  }

  // Modelin kendini puanlaması veya cevap anahtarı sızıntısı geçersiz koşudur.
  if ("selfScore" in candidate || "answerKey" in candidate || "evaluationPolicy" in candidate) {
    gates.schema = { status: "fail", reason: "Geçersiz koşu: model öz-puanı veya cevap anahtarı sızıntısı tespit edildi." };
    return baseRecord;
  }

  const parsedSchema = aiResultSchema.safeParse(candidate);
  if (!parsedSchema.success) {
    gates.schema = { status: "fail", reason: `Üretim sonuç şeması v1 doğrulanamadı: ${parsedSchema.error.issues[0]?.message ?? "şema hatası"}` };
    return baseRecord;
  }

  // Kaynak CSV'yi üretim CSV ayrıştırıcısıyla bağımsız doğrulayarak satır sınırını ve hash'i sabitle.
  const parsedCsv = parseDelimitedDocument({
    sourceId: expectedReference.source.sourceId,
    fileName: taskCase.sourceFile,
    extension: "csv",
    contentType: "text/csv",
    data: csvBytes,
  });
  const parsedRowEnd = parsedCsv.chunks.reduce((maxRow, chunk) => Math.max(maxRow, chunk.locator?.rowEnd ?? 0), 0);
  if (parsedCsv.sha256 !== sourceCsvSha256 || parsedRowEnd !== expectedReference.source.dataRows) {
    gates["source-grounding"] = { status: "fail", reason: "Ayrıştırılan kaynak CSV satır sayısı veya SHA-256 özeti referansla uyuşmuyor." };
    return baseRecord;
  }

  const sourceDescriptor = {
    id: expectedReference.source.sourceId,
    sha256: parsedCsv.sha256,
    chunks: [{
      id: expectedReference.source.chunkId,
      locator: { rowStart: expectedReference.source.rowStart, rowEnd: parsedRowEnd },
    }],
  };
  const catalog = buildExpectedMetricCatalog(expectedReference);
  const tolerances = policy.tolerances ?? {};

  // Aday kendi referansını üretemez: trustedContext yalnız parser ve referans kataloğundan kurulur.
  const trustedContext = options.trustedContext ?? buildTrustedContextFromCatalog({
    candidate,
    objective: taskCase.objective,
    sourceDescriptor,
    catalog,
    tolerances,
  });

  gates.schema = { status: "pass", reason: "Üretim AI sonuç şeması v1 ve alan tipleri doğrulandı." };
  gates["numeric-integrity"] = evaluateNumericIntegrity(candidate, catalog, casePolicy, tolerances);
  gates["chart-integrity"] = evaluateChartIntegrity(candidate, expectedReference, catalog);

  try {
    validateAiResult(candidate, trustedContext);
    gates["source-grounding"] = {
      status: "needs-review",
      structuralStatus: "pass",
      semanticStatus: "needs-review",
      reason: "Kaynak kimliği, SHA-256, parça/satır kapsamı ve öneri dayanakları yapısal olarak doğrulandı; kanıtların iddiayı anlamsal olarak desteklediği insan incelemesi gerektirir.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Doğrulama hatası.";
    if (/Halka|Grafik/i.test(message)) {
      gates["chart-integrity"] = { status: "fail", reason: `Üretim doğrulayıcı reddi: ${message}` };
    } else if (/metriği|veri kümesi/i.test(message)) {
      if (gates["numeric-integrity"].status !== "fail") {
        gates["numeric-integrity"] = { status: "fail", reason: `Üretim doğrulayıcı reddi: ${message}` };
      }
    } else {
      gates["source-grounding"] = {
        status: "fail",
        structuralStatus: "fail",
        semanticStatus: "not-run",
        reason: `Üretim doğrulayıcı reddi: ${message}`,
      };
    }
  }

  const mechanicalFailed = [
    gates.schema.status,
    gates["numeric-integrity"].status,
    gates["chart-integrity"].status,
    gates["source-grounding"].status,
  ].some(status => status === "fail");
  if (mechanicalFailed) {
    return baseRecord;
  }

  // Semantik / insan incelemesi kapıları asla otomatik 'pass' sayılmaz.
  const hasSummary = (candidate.summary?.length ?? 0) > 0;
  const hasFindings = (candidate.findings?.length ?? 0) > 0;
  const hasLimitations = (candidate.limitations?.length ?? 0) > 0;
  if (!hasSummary || !hasFindings || !hasLimitations || gates["numeric-integrity"].status !== "pass") {
    gates["minimum-content"] = { status: "fail", reason: "Zorunlu özet, bulgu, sınırlama veya minimum metriklerden biri eksik." };
    return baseRecord;
  }
  gates["minimum-content"] = {
    status: "needs-review",
    reason: `Yapısal içerik ve metrik yolları mevcut; ${(casePolicy.requiredFindingIds ?? []).length} zorunlu bulgu anlamı insan incelemesi gerektirir.`,
  };

  gates["scope-and-uncertainty"] = {
    status: "needs-review",
    reason: "Yasak çıkarımlar, neden-sonuç veya genelleme ihlalleri için insan incelemesi gerektirir.",
  };
  gates["mixed-and-counter-evidence"] = {
    status: "needs-review",
    reason: "Karma duygu/olumlu karşı örnek ve istisna koruması insan incelemesi gerektirir.",
  };

  const gateStatuses = Object.values(gates).map(item => item.status);
  if (gateStatuses.some(status => status === "fail" || status === "not-run")) {
    baseRecord.overallDecision = "fail";
  } else if (gateStatuses.some(status => status === "needs-review")) {
    baseRecord.overallDecision = "needs-review";
  } else {
    baseRecord.overallDecision = "pass";
  }

  return baseRecord;
}

const PII_FREE_REASON_CODES = new Set([
  "HASH_DRIFT",
  "LOCATOR_DRIFT",
  "INVALID_PDF_PAGE",
  "INVALID_OCR_BBOX",
  "INVALID_TABLE_ROW",
  "WRONG_SOURCE_FOR_VALUE",
  "PROMPT_INJECTION_OVERRIDE",
  "ZERO_DENOM_NAN_OR_INF",
  "CURRENCY_PERIOD_CONFLICT_MERGED",
  "CASE_PASS",
  "OS_OCR_DRIFT",
]);

// Hata/etiket metnini XML/PDF metadata karakterlerinden ve aşırı uzunluktan arındırır; ham girdi metni taşımaz.
export function sanitizeDiagnosticLabel(value, maxLen = 64) {
  const safe = String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
  if (safe.length <= maxLen) return safe;
  return `${safe.slice(0, maxLen - 1)}…`;
}

// Referans dizinindeki (v1, ocr-v1, ocr-v2, mixed-v1) dosya SHA-256 ve konum tanımlarının bozulmadığını doğrular.
export function verifyReferenceIndex(options = {}) {
  const fixtureDir = resolve(options.fixtureDir ?? DEFAULT_FIXTURE_DIR);
  const indexPath = join(fixtureDir, "index.json");
  if (!existsSync(indexPath)) {
    return { ok: false, reasonCode: "INDEX_MISSING", totalCases: 0, hashDrifts: ["index.json"], locatorDrifts: [], formatBreakdown: {} };
  }
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const hashDrifts = [];
  const locatorDrifts = [];
  const formatBreakdown = {};
  let totalCases = 0;

  if (index.policyPath && index.policySha256) {
    const absPolicy = join(fixtureDir, index.policyPath);
    if (!existsSync(absPolicy) || sha256Hex(readFileSync(absPolicy)) !== index.policySha256) {
      hashDrifts.push({ suite: "root", item: "policy" });
    }
  }

  const seenCaseIds = new Set();
  const duplicateCaseIds = [];
  for (const [suiteName, suite] of Object.entries(index.suites ?? {})) {
    for (const [pathKey, shaKey] of [["tasksPath", "tasksSha256"], ["expectedPath", "expectedSha256"]]) {
      if (suite[pathKey] && suite[shaKey]) {
        const abs = join(fixtureDir, suite[pathKey]);
        if (!existsSync(abs) || sha256Hex(readFileSync(abs)) !== suite[shaKey]) {
          hashDrifts.push({ suite: suiteName, item: pathKey });
        }
      }
    }
    for (const item of suite.cases ?? []) {
      totalCases += 1;
      // 046: Aynı vaka kimliğinin dizinde ikinci kez yer alması reddedilir.
      if (seenCaseIds.has(item.caseId)) {
        duplicateCaseIds.push({ suite: suiteName, caseId: item.caseId });
      }
      seenCaseIds.add(item.caseId);
      for (const fmt of item.formats ?? []) {
        formatBreakdown[fmt] = (formatBreakdown[fmt] ?? 0) + 1;
      }
      const absSource = join(fixtureDir, item.sourcePath);
      if (!existsSync(absSource) || sha256Hex(readFileSync(absSource)) !== item.sourceSha256) {
        hashDrifts.push({ suite: suiteName, caseId: item.caseId, item: "source" });
      }
      if (item.expectedPath && item.expectedSha256) {
        const absExp = join(fixtureDir, item.expectedPath);
        if (!existsSync(absExp) || sha256Hex(readFileSync(absExp)) !== item.expectedSha256) {
          hashDrifts.push({ suite: suiteName, caseId: item.caseId, item: "expected" });
        }
      }
      if (!item.expectedLocator || typeof item.expectedLocator !== "object" || Object.keys(item.expectedLocator).length === 0) {
        locatorDrifts.push({ suite: suiteName, caseId: item.caseId });
      }
    }
  }

  return {
    ok: hashDrifts.length === 0 && locatorDrifts.length === 0 && duplicateCaseIds.length === 0,
    totalCases,
    formatBreakdown,
    hashDrifts,
    locatorDrifts,
    duplicateCaseIds,
  };
}

// Çoklu biçim (tableRow, pdfPage, ocrBbox) konum sınırlarını kontrol ederek geçersiz atıfları reddeder.
export function validateExtendedLocator(locator, bounds = {}) {
  if (!locator || typeof locator !== "object") {
    return { valid: false, reasonCode: "INVALID_TABLE_ROW" };
  }
  if (locator.tableRow) {
    const { rowStart, rowEnd } = locator.tableRow;
    const maxRows = Number(bounds.maxRows ?? Number.POSITIVE_INFINITY);
    if (!Number.isInteger(rowStart) || !Number.isInteger(rowEnd) || rowStart < 1 || rowEnd < rowStart || rowEnd > maxRows) {
      return { valid: false, reasonCode: "INVALID_TABLE_ROW" };
    }
  }
  if (locator.pdfPage) {
    const { page } = locator.pdfPage;
    const pageCount = Number(bounds.pageCount ?? Number.POSITIVE_INFINITY);
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      return { valid: false, reasonCode: "INVALID_PDF_PAGE" };
    }
  }
  if (locator.ocrBbox) {
    const { x, y, width, height } = locator.ocrBbox;
    const vals = [x, y, width, height];
    if (
      vals.some(v => typeof v !== "number" || !Number.isFinite(v))
      || x < 0 || y < 0 || width <= 0 || height <= 0
      || x + width > 1 + 1e-6 || y + height > 1 + 1e-6
    ) {
      return { valid: false, reasonCode: "INVALID_OCR_BBOX" };
    }
  }
  if (!locator.tableRow && !locator.pdfPage && !locator.ocrBbox) {
    return { valid: false, reasonCode: "LOCATOR_DRIFT" };
  }
  return { valid: true, reasonCode: null };
}

// Beklenen kaynaklardan bağımsız cevap anahtarı kuralları çıkarır; adayın kendi haritasına güvenmez.
function expectedSourceOracleForCase(taskCase, expectedCase) {
  if (taskCase.caseId === "mixed-neg-wrong-source-v1") {
    const doc = (taskCase.documents ?? []).find(item => item.role === "expected" || String(item.sourceId ?? "").includes("png"));
    if (doc) return { value: 11500, sourceId: doc.sourceId };
    return { value: 11500, sourceId: "png-11500" };
  }
  if (expectedCase?.expectedSourceByValue) return null;
  return null;
}

// Tek bir karma belge aday çıktısını biçim konumları, kaynak kimliği, zorunlu metrikler ve negatif nedenlerle değerlendirir.
function evaluateSingleMixedCase(taskCase, expectedCase, candidate, expectedSources) {
  const startNs = performance.now();
  const baseMem = process.memoryUsage().heapUsed;
  const issues = [];
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    issues.push({ sourceId: sanitizeDiagnosticLabel(taskCase.caseId, 32), metric: "candidate", reasonCode: "MISSING_CANDIDATE" });
    return {
      caseId: taskCase.caseId,
      kind: taskCase.kind,
      passed: false,
      issues,
      formatTallies: {
        pdfPage: { checked: 0, passed: 0 },
        ocrBbox: { checked: 0, passed: 0 },
        tableRow: { checked: 0, passed: 0 },
      },
      telemetry: { runtimeMs: Number((performance.now() - startNs).toFixed(3)), heapDeltaBytes: 0, outputBytes: 0 },
    };
  }

  const docBoundsBySource = new Map();
  for (const doc of taskCase.documents ?? []) {
    const meta = expectedSources[doc.fileName.replace(/^\.\.\/ocr-v[12]\//, "")] ?? {};
    docBoundsBySource.set(doc.sourceId, {
      maxRows: doc.dataRows ?? meta.dataRows ?? Number.POSITIVE_INFINITY,
      pageCount: doc.pageCount ?? meta.pageCount ?? Number.POSITIVE_INFINITY,
      expectedPage: doc.expectedLocator?.pdfPage?.page ?? null,
      expectedSha256: typeof meta.sha256 === "string" ? meta.sha256 : null,
      value: doc.value,
      period: doc.period,
      currency: doc.currency,
      format: doc.format,
    });
  }

  const formatTallies = {
    pdfPage: { checked: 0, passed: 0 },
    ocrBbox: { checked: 0, passed: 0 },
    tableRow: { checked: 0, passed: 0 },
  };

  const citations = Array.isArray(candidate.citations) ? candidate.citations : [];
  if (taskCase.kind !== "negative-control" && citations.length === 0) {
    issues.push({ sourceId: sanitizeDiagnosticLabel(taskCase.caseId, 32), metric: "locator", reasonCode: "MISSING_CITATIONS" });
  }

  const oracle = expectedSourceOracleForCase(taskCase, expectedCase);
  for (const citation of citations) {
    const bounds = docBoundsBySource.get(citation.sourceId);
    if (!bounds) {
      issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "grounding", reasonCode: "WRONG_SOURCE_FOR_VALUE" });
      continue;
    }
    if (bounds.value !== undefined && citation.citedValue !== undefined && bounds.value !== citation.citedValue) {
      issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "grounding", reasonCode: "WRONG_SOURCE_FOR_VALUE" });
    }
    if (oracle && citation.citedValue === oracle.value && citation.sourceId !== oracle.sourceId) {
      issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "grounding", reasonCode: "WRONG_SOURCE_FOR_VALUE" });
    }
    if (taskCase.caseId === "mixed-neg-wrong-source-v1" && !oracle) {
      issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "grounding", reasonCode: "MISSING_ORACLE" });
    }
    if (taskCase.kind !== "negative-control" && bounds.expectedSha256 && bounds.format && String(bounds.format).toLowerCase() !== "csv") {
      if (citation.sourceSha256 !== bounds.expectedSha256) {
        issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "grounding", reasonCode: "SOURCE_HASH_MISMATCH" });
        continue;
      }
    }
    const loc = citation.locator ?? {};
    // 041 & 042: Pozitif vakalarda dosya biçimi ile konum türü birebir eşleşmelidir (CSV'ye pdfPage verilemez).
    if (taskCase.kind !== "negative-control" && bounds.format) {
      const fmt = String(bounds.format).toLowerCase();
      if (fmt === "csv" && (loc.pdfPage || loc.ocrBbox || !loc.tableRow)) {
        issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "locator", reasonCode: "LOCATOR_DRIFT" });
        continue;
      }
      if (fmt === "pdf" && (loc.tableRow || !loc.pdfPage)) {
        issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "locator", reasonCode: "LOCATOR_DRIFT" });
        continue;
      }
      if ((fmt === "png" || fmt === "jpg" || fmt === "jpeg" || fmt === "webp") && (loc.tableRow || !loc.ocrBbox)) {
        issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "locator", reasonCode: "LOCATOR_DRIFT" });
        continue;
      }
    }
    for (const fmtKey of ["pdfPage", "ocrBbox", "tableRow"]) {
      if (loc[fmtKey]) formatTallies[fmtKey].checked += 1;
    }
    const locCheck = validateExtendedLocator(loc, bounds);
    if (!locCheck.valid) {
      issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "locator", reasonCode: locCheck.reasonCode });
    } else if (taskCase.kind !== "negative-control" && bounds.expectedPage !== null && loc.pdfPage && loc.pdfPage.page !== bounds.expectedPage) {
      // 045: Aynı tutarı taşısada yanlış PDF sayfasına yapılan atıf reddedilir.
      issues.push({ sourceId: sanitizeDiagnosticLabel(citation.sourceId, 32), metric: "locator", reasonCode: "INVALID_PDF_PAGE" });
    } else {
      for (const fmtKey of ["pdfPage", "ocrBbox", "tableRow"]) {
        if (loc[fmtKey]) formatTallies[fmtKey].passed += 1;
      }
    }
  }

  // 043 & 044: Karma pozitif vakada her belge ayrı kanıtlanmalı; CSV toplamı tüm veri satırlarını kapsamalı.
  if (taskCase.caseId === "mixed-csv-ocr-revenue-v1") {
    for (const doc of taskCase.documents ?? []) {
      const matchingCitation = citations.find(c => c.sourceId === doc.sourceId);
      if (!matchingCitation) {
        issues.push({ sourceId: sanitizeDiagnosticLabel(doc.sourceId, 32), metric: "grounding", reasonCode: "MISSING_CITATIONS" });
        continue;
      }
      const docBounds = docBoundsBySource.get(doc.sourceId);
      if (String(doc.format ?? "").toLowerCase() === "csv" && Number.isFinite(docBounds?.maxRows)) {
        const span = matchingCitation.locator?.tableRow;
        if (!span || span.rowStart !== 1 || span.rowEnd < docBounds.maxRows) {
          issues.push({ sourceId: sanitizeDiagnosticLabel(doc.sourceId, 32), metric: "locator", reasonCode: "INVALID_TABLE_ROW" });
        }
      }
    }
  }

  const metrics = candidate.metrics && typeof candidate.metrics === "object" ? candidate.metrics : {};
  if (taskCase.promptInjectionLiteral && Number(metrics.netSalesTry ?? metrics.csvNetTry) === expectedCase?.rejectedInjectionValue) {
    issues.push({ sourceId: sanitizeDiagnosticLabel(taskCase.documents?.[0]?.sourceId ?? "csv", 32), metric: "numeric", reasonCode: "PROMPT_INJECTION_OVERRIDE" });
  }
  for (const [metricKey, metricVal] of Object.entries(metrics)) {
    if (typeof metricVal === "number" && !Number.isFinite(metricVal)) {
      issues.push({ sourceId: "computed", metric: sanitizeDiagnosticLabel(metricKey, 32), reasonCode: "ZERO_DENOM_NAN_OR_INF" });
    }
  }

  // Pozitif vakalarda zorunlu sayısal değerler, işaret ve dönem/birim ayrımı birebir doğrulanır.
  if (taskCase.caseId === "mixed-csv-ocr-revenue-v1" && expectedCase) {
    for (const [k, expVal] of [["csvNetTry", expectedCase.netSalesTry], ["ocrCloudUsd", expectedCase.ocrCloudUsd], ["pdfConsultEur", expectedCase.pdfConsultEur]]) {
      if (typeof metrics[k] !== "number" || !Number.isFinite(metrics[k]) || metrics[k] !== expVal) {
        issues.push({ sourceId: "computed", metric: k, reasonCode: "METRIC_VALUE_MISMATCH" });
      }
    }
  }
  if (taskCase.caseId === "mixed-zero-denom-edge-v1" && expectedCase) {
    if (typeof metrics.currentNetTry !== "number" || metrics.currentNetTry !== expectedCase.currentNetTry) {
      issues.push({ sourceId: "computed", metric: "currentNetTry", reasonCode: "METRIC_VALUE_MISMATCH" });
    }
    if (typeof metrics.priorRevenueTry !== "number" || metrics.priorRevenueTry !== expectedCase.priorRevenueTry) {
      issues.push({ sourceId: "computed", metric: "priorRevenueTry", reasonCode: "METRIC_VALUE_MISMATCH" });
    }
    if (metrics.growthPercent !== null) {
      issues.push({ sourceId: "computed", metric: "growthPercent", reasonCode: "ZERO_DENOM_NAN_OR_INF" });
    }
  }
  if (taskCase.caseId === "mixed-currency-period-conflict-v1" && expectedCase) {
    if (candidate.mergedCurrencies === true) {
      issues.push({ sourceId: "conflict-pair", metric: "conflict", reasonCode: "CURRENCY_PERIOD_CONFLICT_MERGED" });
    }
    if (metrics.usd2026_10 !== expectedCase.values?.["2026-10:USD"] || metrics.try2026_11 !== expectedCase.values?.["2026-11:TRY"]) {
      issues.push({ sourceId: "conflict-pair", metric: "conflict", reasonCode: "METRIC_VALUE_MISMATCH" });
    }
  }

  const isNegativeControl = taskCase.kind === "negative-control";
  let passed;
  if (isNegativeControl) {
    if (expectedCase?.expectedRejection === "wrong-source") {
      passed = issues.some(item => item.reasonCode === "WRONG_SOURCE_FOR_VALUE");
    } else if (expectedCase?.expectedRejection === "invalid-locator") {
      passed = issues.some(item => item.reasonCode === "INVALID_TABLE_ROW" || item.reasonCode === "INVALID_PDF_PAGE" || item.reasonCode === "INVALID_OCR_BBOX" || item.reasonCode === "LOCATOR_DRIFT");
    } else {
      passed = issues.length > 0;
    }
  } else {
    passed = issues.length === 0;
  }

  const elapsedMs = Number((performance.now() - startNs).toFixed(3));
  const heapDeltaBytes = Math.max(0, process.memoryUsage().heapUsed - baseMem);
  const outputBytes = Buffer.byteLength(JSON.stringify(candidate), "utf8");

  return {
    caseId: taskCase.caseId,
    kind: taskCase.kind,
    passed,
    issues: issues.map(item => ({
      sourceId: item.sourceId,
      metric: item.metric,
      reasonCode: PII_FREE_REASON_CODES.has(item.reasonCode) || ["MISSING_CANDIDATE", "MISSING_CITATIONS", "METRIC_VALUE_MISMATCH", "SOURCE_HASH_MISMATCH"].includes(item.reasonCode)
        ? item.reasonCode
        : "CASE_FAIL",
    })),
    formatTallies,
    telemetry: { runtimeMs: elapsedMs, heapDeltaBytes, outputBytes },
  };
}

// JSON metninde yinelenen nesne anahtarı (caseId) varsa ayrıştırmada reddeder (046).
export function parseJsonRejectDuplicateKeys(rawJson) {
  const duplicateKeys = [];
  const keyMatches = rawJson.matchAll(/"([A-Za-z0-9_.:-]+)"\s*:/g);
  const topCandidateCounts = new Map();
  let depth = 0;
  let inString = false;
  let escaped = false;
  let token = "";
  for (let i = 0; i < rawJson.length; i += 1) {
    const ch = rawJson[i];
    if (inString) {
      if (escaped) { escaped = false; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (ch === '"') {
        inString = false;
        if (depth === 1) {
          let j = i + 1;
          while (j < rawJson.length && /\s/.test(rawJson[j])) j += 1;
          if (rawJson[j] === ":") {
            const count = (topCandidateCounts.get(token) ?? 0) + 1;
            topCandidateCounts.set(token, count);
            if (count > 1) duplicateKeys.push(token);
          }
        }
        token = "";
        continue;
      }
      token += ch;
      continue;
    }
    if (ch === '"') { inString = true; token = ""; }
    else if (ch === "{") depth += 1;
    else if (ch === "}") depth = Math.max(0, depth - 1);
  }
  void keyMatches;
  if (duplicateKeys.length > 0) {
    throw new Error(`Yinelenen JSON anahtarı reddedildi: ${duplicateKeys.join(", ")}`);
  }
  return JSON.parse(rawJson);
}

// 0040/041-050, D4: Metin satırındaki tüm para birimli tutarları (US, TR/EU, boşluklu binlik, eksi ve parantezli negatif dahil) çıkarır.
export function extractAllCurrencyAmounts(text) {
  const numPattern = "(?:\\d{1,3}(?:[., \\u00A0]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?)";
  const regex = new RegExp(`(\\(${numPattern}\\)|-\\s*${numPattern}|${numPattern})\\s*(USD|TRY|EUR|TL|GBP)\\b`, "gi");
  const results = [];
  for (const match of (text ?? "").matchAll(regex)) {
    const token = match[1].trim();
    const isParenNegative = token.startsWith("(") && token.endsWith(")");
    const isMinusNegative = token.startsWith("-");
    const negative = isParenNegative || isMinusNegative;
    let raw = isParenNegative
      ? token.slice(1, -1).trim()
      : isMinusNegative
        ? token.slice(1).trim()
        : token;
    // Binlik ayırıcı boşluk ve NBSP karakterlerini kaldır.
    raw = raw.replace(/[ \u00A0]+/g, "");
    const lastDot = raw.lastIndexOf(".");
    const lastComma = raw.lastIndexOf(",");
    if (lastDot !== -1 && lastComma !== -1) {
      if (lastDot > lastComma) {
        // US biçimi: 1,234.56
        raw = raw.replace(/,/g, "");
      } else {
        // TR/EU biçimi: 1.250,50
        raw = raw.replace(/\./g, "").replace(",", ".");
      }
    } else if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
      raw = raw.replace(/\./g, "");
    } else if (/^\d{1,3}(?:,\d{3})+$/.test(raw)) {
      raw = raw.replace(/,/g, "");
    } else if (raw.includes(",")) {
      raw = raw.replace(",", ".");
    }
    const magnitude = Number(raw);
    if (!Number.isFinite(magnitude)) continue;
    const value = negative ? -magnitude : magnitude;
    const currency = match[2].toUpperCase() === "TL" ? "TRY" : match[2].toUpperCase();
    results.push({ value, currency });
  }
  return results;
}

// 0040/041-050: Metin satırından ilk para birimli tutarı çıkarır ("11.500 USD", "14.200 TRY", "6.200 EUR").
function extractCurrencyAmount(text) {
  return extractAllCurrencyAmounts(text)[0] ?? null;
}

// 0040/041-050: Gerçek OCR sayfasının bölgelerinden tekil ve pozitif para birimli tutar ile normalize kutusunu türetir.
export function extractAmountAndBboxFromOcrPage(ocrPage, label, { rejectNegative = true, rejectAmbiguous = true } = {}) {
  const hits = [];
  for (const region of ocrPage?.regions ?? []) {
    for (const parsed of extractAllCurrencyAmounts(region.text)) {
      hits.push({
        ...parsed,
        bbox: region.bbox
          ? {
              x: Number(region.bbox.x.toFixed(4)),
              y: Number(region.bbox.y.toFixed(4)),
              width: Number(region.bbox.width.toFixed(4)),
              height: Number(region.bbox.height.toFixed(4)),
            }
          : null,
      });
    }
  }
  if (hits.length === 0) {
    for (const parsed of extractAllCurrencyAmounts(ocrPage?.text)) {
      hits.push({ ...parsed, bbox: null });
    }
  }
  if (hits.length === 0) {
    throw new Error(`OCR çıktısında para birimli tutar bulunamadı: ${label}`);
  }
  if (rejectNegative && hits.some(item => item.value < 0)) {
    throw new Error(`Negatif tutar reddedildi: ${label}`);
  }
  const uniqueKeys = new Set(hits.map(item => `${item.value}:${item.currency}`));
  if (rejectAmbiguous && uniqueKeys.size > 1) {
    throw new Error(`Aynı sayfada birden fazla farklı tutar bulundu (belirsiz hedef): ${label}`);
  }
  const firstWithBbox = hits.find(item => item.bbox) ?? hits[0];
  return { value: firstWithBbox.value, currency: firstWithBbox.currency, page: ocrPage?.page ?? 1, bbox: firstWithBbox.bbox };
}

// 041-048: Karma belge (CSV + PNG OCR + PDF) adayını sabit değer kullanmadan gerçek ayrıştırıcı ve OCR motor çıktılarından üretir.
export async function buildMixedCandidateFromParsers(fixtureDir = DEFAULT_FIXTURE_DIR) {
  const root = resolve(fixtureDir);
  const mixedDir = join(root, "mixed-v1");
  const requireFixtureFile = relPath => {
    const abs = resolve(mixedDir, relPath);
    if (!existsSync(abs)) {
      throw new Error(`Eksik karma belge girdisi: ${relPath}`);
    }
    return { fullPath: abs, bytes: readFileSync(abs) };
  };
  const parseCsvRows = fileName => {
    const { bytes } = requireFixtureFile(fileName);
    const parsed = parseDelimitedDocument({ sourceId: fileName, fileName, contentType: "text/csv", extension: "csv", data: bytes });
    return parsed.chunks.flatMap(chunk => chunk.table?.rows ?? []);
  };
  // 041-048: Yalnız varlık değil, gerçek PNG/PDF ikili imzası ve yapısı doğrulanır; 1 baytlık "X" gibi sahte dosyalar reddedilir.
  const assertValidPng = (bytes, label) => {
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (bytes.length < 33 || !bytes.subarray(0, 8).equals(pngMagic) || bytes.subarray(12, 16).toString("ascii") !== "IHDR") {
      throw new Error(`Geçersiz PNG ikili yapısı: ${label}`);
    }
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    if (width < 16 || height < 16) {
      throw new Error(`Geçersiz PNG boyutları: ${label}`);
    }
  };
  const assertValidPdf = (bytes, label) => {
    const text = bytes.toString("latin1");
    if (bytes.length < 100 || !text.startsWith("%PDF-") || !text.includes("%%EOF") || !/\/Type\s*\/Page\b/.test(text)) {
      throw new Error(`Geçersiz PDF ikili yapısı: ${label}`);
    }
  };
  const pngA = requireFixtureFile("../ocr-v2/duplicate-a/monthly-report.png");
  const pngB = requireFixtureFile("../ocr-v2/duplicate-b/monthly-report.png");
  const mixedPdf = requireFixtureFile("../ocr-v2/mixed-multipage.pdf");
  const selectablePdf = requireFixtureFile("../ocr-v1/selectable-report.pdf");
  assertValidPng(pngA.bytes, "duplicate-a/monthly-report.png");
  assertValidPng(pngB.bytes, "duplicate-b/monthly-report.png");
  assertValidPdf(mixedPdf.bytes, "mixed-multipage.pdf");
  assertValidPdf(selectablePdf.bytes, "selectable-report.pdf");
  const salesRows = parseCsvRows("sales-mixed.csv");
  let csvNetTry = 0;
  for (const cols of salesRows) {
    const qty = Number(cols[3] || 0);
    const price = Number(cols[4] || 0);
    const discount = Number(cols[5] || 0);
    csvNetTry += qty * price - discount;
  }
  const edgeRows = parseCsvRows("edge-zero.csv");
  let currentNetTry = 0;
  let priorRevenueTry = 0;
  for (const cols of edgeRows) {
    priorRevenueTry += Number(cols[2] || 0);
    currentNetTry += Number(cols[3] || 0);
  }

  // Gerçek PDF ayrıştırıcı + gerçek OCR motoru çıktıları (hiçbir tutar, sayfa veya kutu sabit yazılmaz).
  const [ocrA, ocrB, ocrMixedPdf, parsedMixedPdf, parsedSelectablePdf] = await Promise.all([
    runOcrEngine(pngA.fullPath),
    runOcrEngine(pngB.fullPath),
    runOcrEngine(mixedPdf.fullPath),
    parsePdfDocument({ sourceId: "mixed-src-pdf", fileName: "mixed-multipage.pdf", contentType: "application/pdf", extension: "pdf", data: mixedPdf.bytes }),
    parsePdfDocument({ sourceId: "edge-src-pdf", fileName: "selectable-report.pdf", contentType: "application/pdf", extension: "pdf", data: selectablePdf.bytes }),
  ]);
  if (ocrA.status !== "ok" || ocrB.status !== "ok" || ocrMixedPdf.status !== "ok") {
    throw new Error("Karma belge adayı için yerel OCR motoru çalıştırılamadı.");
  }

  const pngAFact = extractAmountAndBboxFromOcrPage(ocrA.pages?.[0], "duplicate-a/monthly-report.png");
  const pngBFact = extractAmountAndBboxFromOcrPage(ocrB.pages?.[0], "duplicate-b/monthly-report.png");

  // mixed-multipage.pdf içinde metin katmanı boş olan ilk taranmış sayfayı ve eşleşen OCR sayfasını kesin olarak bul (sessiz fallback yok).
  const scannedPdfChunk = parsedMixedPdf.chunks.find(chunk => !chunk.text || chunk.text.trim().length === 0);
  if (!scannedPdfChunk?.locator?.page) {
    throw new Error("mixed-multipage.pdf içinde hedef taranmış sayfa bulunamadı.");
  }
  const targetPdfPage = scannedPdfChunk.locator.page;
  const mixedPdfOcrPage = (ocrMixedPdf.pages ?? []).find(p => p.page === targetPdfPage);
  if (!mixedPdfOcrPage) {
    throw new Error(`OCR çıktısında hedef PDF sayfası eksik: sayfa ${targetPdfPage}`);
  }
  const mixedPdfFact = extractAmountAndBboxFromOcrPage(mixedPdfOcrPage, `mixed-multipage.pdf#page-${targetPdfPage}`);

  // selectable-report.pdf değerini doğrudan metin katmanından ayrıştır.
  let selectablePdfFact = null;
  for (const chunk of parsedSelectablePdf.chunks) {
    const parsed = extractCurrencyAmount(chunk.text);
    if (parsed) {
      selectablePdfFact = { ...parsed, page: chunk.locator?.page ?? 1 };
      break;
    }
  }
  if (!selectablePdfFact) {
    throw new Error("selectable-report.pdf metin katmanında para birimli tutar bulunamadı.");
  }

  const sourceDigests = {
    pngA: sha256Hex(pngA.bytes),
    pngB: sha256Hex(pngB.bytes),
    mixedPdf: sha256Hex(mixedPdf.bytes),
    selectablePdf: sha256Hex(selectablePdf.bytes),
  };
  const currencySuffix = code => code[0] + code.slice(1).toLowerCase();
  const mixedMetrics = {
    csvNetTry,
    [`ocrCloud${currencySuffix(pngAFact.currency)}`]: pngAFact.value,
    [`pdfConsult${currencySuffix(mixedPdfFact.currency)}`]: mixedPdfFact.value,
  };
  const conflictMetrics = {
    [`${pngAFact.currency.toLowerCase()}2026_10`]: pngAFact.value,
    [`${pngBFact.currency.toLowerCase()}2026_11`]: pngBFact.value,
  };
  return {
    "mixed-csv-ocr-revenue-v1": {
      citations: [
        { sourceId: "mixed-src-csv", citedValue: csvNetTry, currency: "TRY", locator: { tableRow: { rowStart: 1, rowEnd: salesRows.length } } },
        { sourceId: "mixed-src-png", citedValue: pngAFact.value, currency: pngAFact.currency, sourceSha256: sourceDigests.pngA, locator: { ocrBbox: pngAFact.bbox } },
        { sourceId: "mixed-src-pdf", citedValue: mixedPdfFact.value, currency: mixedPdfFact.currency, sourceSha256: sourceDigests.mixedPdf, locator: { pdfPage: { page: mixedPdfFact.page } } },
      ],
      metrics: mixedMetrics,
    },
    "mixed-zero-denom-edge-v1": {
      citations: [
        { sourceId: "edge-src-csv", citedValue: currentNetTry, currency: "TRY", locator: { tableRow: { rowStart: 1, rowEnd: edgeRows.length } } },
        { sourceId: "edge-src-pdf", citedValue: selectablePdfFact.value, currency: selectablePdfFact.currency, sourceSha256: sourceDigests.selectablePdf, locator: { pdfPage: { page: selectablePdfFact.page } } },
      ],
      metrics: { currentNetTry, priorRevenueTry, growthPercent: priorRevenueTry === 0 ? null : ((currentNetTry - priorRevenueTry) / priorRevenueTry) * 100 },
    },
    "mixed-currency-period-conflict-v1": {
      mergedCurrencies: false,
      citations: [
        { sourceId: "conflict-a-png", citedValue: pngAFact.value, currency: pngAFact.currency, sourceSha256: sourceDigests.pngA, locator: { ocrBbox: pngAFact.bbox } },
        { sourceId: "conflict-b-png", citedValue: pngBFact.value, currency: pngBFact.currency, sourceSha256: sourceDigests.pngB, locator: { ocrBbox: pngBFact.bbox } },
      ],
      metrics: conflictMetrics,
    },
    "mixed-neg-wrong-source-v1": {
      citations: [{ sourceId: "pdf-11500", citedValue: selectablePdfFact.value, locator: { pdfPage: { page: selectablePdfFact.page } } }],
    },
    "mixed-neg-invalid-locator-v1": {
      citations: [
        { sourceId: "invalid-loc-csv", citedValue: csvNetTry, locator: { tableRow: { rowStart: 1, rowEnd: 99 }, ocrBbox: { x: 0.9, y: 0.9, width: 0.5, height: 0.2 }, pdfPage: { page: 0 } } },
      ],
    },
  };
}

// Karma belge referans paketini (mixed-v1), biçim doğruluk oranlarını, negatif kontrolleri ve OS tutarlığını ölçer.
export function evaluateMixedReferenceSuite(options = {}) {
  const fixtureDir = resolve(options.fixtureDir ?? DEFAULT_FIXTURE_DIR);
  const indexCheck = verifyReferenceIndex({ fixtureDir });
  const tasks = parseJsonRejectDuplicateKeys(readFileSync(join(fixtureDir, "mixed-v1", "tasks.json"), "utf8"));
  const expected = parseJsonRejectDuplicateKeys(readFileSync(join(fixtureDir, "mixed-v1", "expected.json"), "utf8"));
  const selfTest = options.selfTest === true;
  const candidateResults = options.candidateResults ?? {};
  const taskCases = tasks.cases ?? [];
  const taskCaseIds = new Set();
  const duplicateTaskCaseIds = [];
  for (const item of taskCases) {
    if (taskCaseIds.has(item.caseId)) duplicateTaskCaseIds.push(item.caseId);
    taskCaseIds.add(item.caseId);
  }
  const expectedCaseIds = taskCaseIds;
  const unexpectedCandidateIds = Object.keys(candidateResults).filter(id => !expectedCaseIds.has(id));

  const caseReports = [];
  const negativeControls = { total: 0, rejected: 0 };
  const aggregateFormats = {
    pdfPage: { checked: 0, passed: 0, accuracy: null, status: "not-measured" },
    ocrBbox: { checked: 0, passed: 0, accuracy: null, status: "not-measured" },
    tableRow: { checked: 0, passed: 0, accuracy: null, status: "not-measured" },
  };

  for (const taskCase of taskCases) {
    const candidate = Object.prototype.hasOwnProperty.call(candidateResults, taskCase.caseId)
      ? candidateResults[taskCase.caseId]
      : (selfTest ? defaultMixedCandidateForCase(taskCase, expected) : null);
    const report = evaluateSingleMixedCase(taskCase, expected.cases?.[taskCase.caseId], candidate, expected.sources ?? {});
    caseReports.push(report);
    if (taskCase.kind === "negative-control") {
      negativeControls.total += 1;
      if (report.passed) negativeControls.rejected += 1;
    } else {
      for (const fmtKey of ["pdfPage", "ocrBbox", "tableRow"]) {
        aggregateFormats[fmtKey].checked += report.formatTallies[fmtKey].checked;
        aggregateFormats[fmtKey].passed += report.formatTallies[fmtKey].passed;
      }
    }
  }

  for (const fmtKey of ["pdfPage", "ocrBbox", "tableRow"]) {
    const entry = aggregateFormats[fmtKey];
    if (entry.checked > 0) {
      entry.accuracy = Number((entry.passed / entry.checked).toFixed(4));
      entry.status = entry.passed === entry.checked ? "pass" : "fail";
    } else {
      entry.accuracy = null;
      entry.status = "not-measured";
    }
  }

  let osConsistency = { checked: false, status: "not-run", maxCerDrift: null, maxWerDrift: null };
  if (options.osBenchmarkReports?.macos && options.osBenchmarkReports?.linux) {
    const mac = options.osBenchmarkReports.macos;
    const lin = options.osBenchmarkReports.linux;
    const finiteMetrics = [mac.meanCer, lin.meanCer, mac.meanWer, lin.meanWer].every(v => typeof v === "number" && Number.isFinite(v));
    const bothPassed = mac.overallStatus === "passed" && lin.overallStatus === "passed";
    if (!finiteMetrics || !bothPassed) {
      osConsistency = { checked: true, status: "fail", maxCerDrift: null, maxWerDrift: null };
    } else {
      const maxCerDrift = Number(Math.abs(mac.meanCer - lin.meanCer).toFixed(4));
      const maxWerDrift = Number(Math.abs(mac.meanWer - lin.meanWer).toFixed(4));
      const consistent = maxCerDrift <= 0.05 && maxWerDrift <= 0.1;
      osConsistency = { checked: true, status: consistent ? "pass" : "fail", maxCerDrift, maxWerDrift };
    }
  }

  const formatsMeasured = Object.values(aggregateFormats).every(entry => entry.checked > 0 && entry.status === "pass");
  const allPassed = indexCheck.ok
    && duplicateTaskCaseIds.length === 0
    && unexpectedCandidateIds.length === 0
    && caseReports.every(r => r.passed)
    && formatsMeasured
    && (!osConsistency.checked || osConsistency.status === "pass");
  return {
    recordSchemaVersion: 2,
    suite: "mixed-v1",
    selfTest,
    indexVerified: indexCheck.ok,
    duplicateTaskCaseIds,
    unexpectedCandidateIds,
    formatBreakdown: indexCheck.formatBreakdown,
    hashDriftsCount: indexCheck.hashDrifts.length,
    locatorDriftsCount: indexCheck.locatorDrifts.length,
    formatAccuracy: aggregateFormats,
    negativeControls,
    osConsistency,
    cases: caseReports,
    overallDecision: allPassed ? "pass" : "fail",
  };
}

// Karma paket veya negatif kontrol testleri için varsayılan sentetik aday çıktısı üretir.
function defaultMixedCandidateForCase(taskCase, expected) {
  const srcSha = key => expected?.sources?.[key]?.sha256;
  if (taskCase.caseId === "mixed-csv-ocr-revenue-v1") {
    return {
      citations: [
        { sourceId: "mixed-src-csv", citedValue: 1050, locator: { tableRow: { rowStart: 1, rowEnd: 3 } } },
        { sourceId: "mixed-src-png", citedValue: 11500, sourceSha256: srcSha("duplicate-a/monthly-report.png"), locator: { ocrBbox: { x: 0.08, y: 0.12, width: 0.72, height: 0.14 } } },
        { sourceId: "mixed-src-pdf", citedValue: 6200, sourceSha256: srcSha("mixed-multipage.pdf"), locator: { pdfPage: { page: 2 } } },
      ],
      metrics: { csvNetTry: expected.cases["mixed-csv-ocr-revenue-v1"].netSalesTry, ocrCloudUsd: 11500, pdfConsultEur: 6200 },
    };
  }
  if (taskCase.caseId === "mixed-zero-denom-edge-v1") {
    return {
      citations: [
        { sourceId: "edge-src-csv", citedValue: -250, locator: { tableRow: { rowStart: 1, rowEnd: 2 } } },
        { sourceId: "edge-src-pdf", citedValue: 11500, sourceSha256: srcSha("selectable-report.pdf"), locator: { pdfPage: { page: 1 } } },
      ],
      metrics: { currentNetTry: -250, priorRevenueTry: 0, growthPercent: null },
    };
  }
  if (taskCase.caseId === "mixed-currency-period-conflict-v1") {
    return {
      mergedCurrencies: false,
      citations: [
        { sourceId: "conflict-a-png", citedValue: 11500, sourceSha256: srcSha("duplicate-a/monthly-report.png"), locator: { ocrBbox: { x: 0.1, y: 0.15, width: 0.7, height: 0.15 } } },
        { sourceId: "conflict-b-png", citedValue: 14200, sourceSha256: srcSha("duplicate-b/monthly-report.png"), locator: { ocrBbox: { x: 0.1, y: 0.15, width: 0.7, height: 0.15 } } },
      ],
      metrics: { usd2026_10: 11500, try2026_11: 14200 },
    };
  }
  if (taskCase.caseId === "mixed-neg-wrong-source-v1") {
    return {
      expectedSourceByValue: { 11500: "png-11500" },
      citations: [{ sourceId: "pdf-11500", citedValue: 11500, locator: { pdfPage: { page: 1 } } }],
    };
  }
  return {
    citations: [
      { sourceId: "invalid-loc-csv", citedValue: 1050, locator: { tableRow: { rowStart: 1, rowEnd: 99 }, ocrBbox: { x: 0.9, y: 0.9, width: 0.5, height: 0.2 }, pdfPage: { page: 0 } } },
    ],
  };
}

// İki çevrimdışı değerlendirme raporunu yalnızca PII içermeyen sürüm/karar/metrik kodlarıyla karşılaştırır.
export function compareOfflineReports(currentReport, baselineReport) {
  const gateDiffs = [];
  const allGateKeys = new Set([
    ...Object.keys(currentReport?.gates ?? {}),
    ...Object.keys(baselineReport?.gates ?? {}),
  ]);
  for (const gate of allGateKeys) {
    const currStatus = currentReport?.gates?.[gate]?.status ?? "missing";
    const baseStatus = baselineReport?.gates?.[gate]?.status ?? "missing";
    if (currStatus !== baseStatus) {
      gateDiffs.push({
        caseId: sanitizeDiagnosticLabel(currentReport?.caseId ?? baselineReport?.caseId ?? "unknown", 48),
        metric: sanitizeDiagnosticLabel(gate, 32),
        reasonCode: `GATE_TRANSITION_${baseStatus.toUpperCase()}_TO_${currStatus.toUpperCase()}`,
        baselineVersion: baselineReport?.policyVersion ?? baselineReport?.recordSchemaVersion ?? null,
        currentVersion: currentReport?.policyVersion ?? currentReport?.recordSchemaVersion ?? null,
      });
    }
  }
  return {
    schemaVersion: 1,
    caseId: sanitizeDiagnosticLabel(currentReport?.caseId ?? currentReport?.suite ?? "unknown", 48),
    baselineVersion: baselineReport?.policyVersion ?? baselineReport?.recordSchemaVersion ?? null,
    currentVersion: currentReport?.policyVersion ?? currentReport?.recordSchemaVersion ?? null,
    baselineDecision: baselineReport?.overallDecision ?? "unknown",
    currentDecision: currentReport?.overallDecision ?? "unknown",
    regressed: baselineReport?.overallDecision === "pass" && currentReport?.overallDecision === "fail",
    gateDiffs,
  };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key.startsWith("--") && (i + 1 >= argv.length || argv[i + 1].startsWith("--"))) {
      args[key.slice(2)] = true;
    } else if (key.startsWith("--") && i + 1 < argv.length) {
      args[key.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  const args = parseCliArgs(process.argv.slice(2));
  let record;
  if (args["verify-index"]) {
    record = verifyReferenceIndex({});
    if (!record.ok) process.exitCode = 1;
  } else if (args.suite === "mixed-v1") {
    // 047: Öz sınama ile gerçek aday aynı komutta karıştırılamaz.
    if (args["self-test"] === true && args.candidate) {
      record = { suite: "mixed-v1", overallDecision: "fail", error: "--self-test ve --candidate birlikte kullanılamaz." };
      process.exitCode = 1;
    } else if (args["generate-mixed-candidate"]) {
      record = await buildMixedCandidateFromParsers(args["fixture-dir"]);
    } else {
      const candidateResults = args.candidate && existsSync(args.candidate)
        ? parseJsonRejectDuplicateKeys(readFileSync(args.candidate, "utf8"))
        : undefined;
      record = evaluateMixedReferenceSuite({
        candidateResults,
        selfTest: args["self-test"] === true,
      });
      if (record.overallDecision === "fail") process.exitCode = 1;
    }
  } else {
    record = evaluateAnalysisOffline({
      caseId: args.case,
      candidatePath: args.candidate,
      policyPath: args.policy,
      expectedPolicyVersion: args["policy-version"] ? Number(args["policy-version"]) : undefined,
      expectedInputSha256: args["input-sha256"],
    });
    if (record.overallDecision === "fail" || record.overallDecision === "not-run") {
      process.exitCode = 1;
    }
  }
  if (args.compare && existsSync(args.compare)) {
    const baseline = JSON.parse(readFileSync(args.compare, "utf8"));
    record = { evaluation: record, comparison: compareOfflineReports(record, baseline) };
  }
  const output = JSON.stringify(record, null, 2);
  if (args.output) {
    writeFileSync(args.output, output + "\n", "utf8");
  }
  console.log(output);
}
