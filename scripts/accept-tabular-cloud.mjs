import assert from "node:assert/strict";
import { createAcceptanceJournal, createTabularAcceptanceEmail, writePrivateJson } from "./acceptance-resources.mjs";
import { tabularFixture, tabularFixtureContract } from "./tabular-synthetic-fixtures.mjs";
import { runReleaseVerification, verifyGitStatus } from "./verify-release.mjs";
import { callerIdentity, closedBackendPlan, cloudRequest, inspectClosedEnvironment, revisionScope, selectedFunctions } from "./closed-backend.mjs";
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID, createHash } from "node:crypto";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, getDoc, doc } from "firebase/firestore";
import { getStorage, ref, uploadBytes } from "firebase/storage";
import { getFunctions, httpsCallable } from "firebase/functions";
import { chromium } from "@playwright/test";
const PROJECT = "incagen-eeef4";
const ACCEPTANCE_MODEL = "gemini-3.8-flash";
const fullCaseSpecs = [
  { ordinal: 1, locale: "tr", format: "csv" },
  { ordinal: 2, locale: "en", format: "xlsx" },
  { ordinal: 3, locale: "de", format: "csv" },
  { ordinal: 4, locale: "es", format: "xlsx" },
  { ordinal: 6, locale: "ar", format: "xlsx" },
];
const locales = fullCaseSpecs.map(({ locale }) => locale);
const closedFormats = ["csv", "xlsx"];
const analysisFailures = new Set(["invalid-data", "invalid-number-format", "currency-precision", "invalid-measure", "invalid-group", "empty-table", "row-limit", "scope-limit", "configuration", "provider", "provider-busy", "provider-rate-limit", "validation", "timeout"]);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const catalogs = new Map();

// İndirilen dosyayı arayüzün dili yerine saklanan raporun diline ve bağımsız sentetik cevaba bağlar.
export function assertSyntheticMarkdown(markdown, input, locale, aggregateLabel) {
  assert.ok(locales.includes(locale), "Markdown report locale is unsupported.");
  if (!catalogs.has(locale)) {
    catalogs.set(locale, JSON.parse(readFileSync(new URL(`../src/i18n/locales/${locale}.json`, import.meta.url), "utf8")));
  }
  const catalog = catalogs.get(locale);
  assert.ok(markdown.startsWith(`# ${catalog["Analiz raporu"]}\n`), "Markdown report language differs.");
  const metricsStart = markdown.indexOf(`\n## ${catalog["Rapor metrikleri"]}\n\n`);
  const metricsEnd = markdown.indexOf(`\n## ${catalog["Bulgular"]}\n`, metricsStart);
  assert.ok(metricsStart >= 0 && metricsEnd > metricsStart, "Markdown metrics section is missing.");
  const aggregatePrefix = `- \` ${aggregateLabel} \` · ${input.total} · \` ${input.selection.unit} \` (`;
  assert.ok(typeof aggregateLabel === "string" && aggregateLabel.length > 0
    && markdown.slice(metricsStart, metricsEnd).split("\n").some(line => line.startsWith(aggregatePrefix)),
  "Markdown aggregate or unit differs.");
  const marker = `\n## ${catalog["Kaynaklar"]}\n\n`;
  const sourceStart = markdown.lastIndexOf(marker);
  assert.ok(sourceStart > metricsEnd, "Markdown sources section is missing.");
  const lines = markdown.slice(sourceStart + marker.length).trim().split("\n");
  const locationPrefix = `\` ${input.name} \` · ${input.selection.sheet ? `\` ${input.selection.sheet} \` · ` : ""}${catalog["Dosya satırı"]} `;
  const seen = new Set();
  const rows = new Set();
  for (const [index, line] of lines.entries()) {
    const prefix = `${index + 1}. ${locationPrefix}`;
    assert.ok(line.startsWith(prefix), "Markdown source file or worksheet differs.");
    const match = /^(\d+)(?:–(\d+))?$/.exec(line.slice(prefix.length));
    assert.ok(match && !seen.has(match[0]), "Markdown source range is invalid or repeated.");
    seen.add(match[0]);
    const first = Number(match[1]), last = Number(match[2] ?? match[1]);
    assert.ok(first >= 2 && last >= first && last <= input.rows + 1, "Markdown physical source row is outside the selected table.");
    for (let row = first; row <= last; row += 1) rows.add(row);
  }
  assert.equal(rows.size, input.rows, "Markdown physical source coverage is incomplete.");
}

// Kapalı, ön kontrol ve ücretli kabul ayrı opt-in gerektirir. Ücretli koşu yalnız yerel arayüz veya dağıtım önizlemesini kabul eder.
export function configuration(mode, env = process.env, readEnvFile = () => readFileSync(".env.cloud-preview.local", "utf8")) {
  assert.ok(["closed", "preflight-synthetic", "smoke", "full"].includes(mode), "Unexpected acceptance mode.");
  const readOnlyMode = mode === "closed" || mode === "preflight-synthetic";
  const optIn = readOnlyMode ? env.INCAGEN_CLOUD_CLOSED_ACCEPTANCE : env.INCAGEN_LIVE_MODEL_ACCEPTANCE;
  assert.equal(optIn, "1", "Explicit opt-in required for the selected acceptance mode.");
  assert.ok(!env.FUNCTIONS_EMULATOR && !env.FIRESTORE_EMULATOR_HOST && !env.FIREBASE_AUTH_EMULATOR_HOST
    && !env.FIREBASE_STORAGE_EMULATOR_HOST && !env.STORAGE_EMULATOR_HOST, "Cloud acceptance cannot use emulator configuration.");
  const synthetic = mode === "preflight-synthetic" || env.INCAGEN_ACCEPTANCE_ROUTE === "synthetic";
  assert.ok(env.INCAGEN_ACCEPTANCE_ROUTE === undefined || (env.INCAGEN_ACCEPTANCE_ROUTE === "synthetic" && mode !== "closed"), "Unexpected acceptance route.");
  const url = new URL(env.INCAGEN_ACCEPTANCE_URL || "");
  const local = url.protocol === "http:" && url.hostname === "127.0.0.1";
  const deployed = url.protocol === "https:" && !url.port && (/^[a-f0-9]+--incagen\.netlify\.app$/.test(url.hostname)
    || ((readOnlyMode || synthetic) && url.hostname === "incagen.netlify.app"));
  assert.ok((local || deployed) && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash,
    "Unexpected acceptance URL.");
  if (synthetic) assert.equal(url.origin, "https://incagen.netlify.app", "Synthetic report acceptance requires production package parity.");
  const values = Object.fromEntries(readEnvFile().split(/\r?\n/).filter(line => /^VITE_FIREBASE_/.test(line)).map(line => { const at = line.indexOf("="); return [line.slice(0, at), line.slice(at + 1).trim().replace(/^['"]|['"]$/g, "")]; }));
  assert.equal(values.VITE_FIREBASE_PROJECT_ID, PROJECT);
  const smokeEvidenceDir = mode === "full" && typeof env.INCAGEN_SMOKE_EVIDENCE_DIR === "string" && env.INCAGEN_SMOKE_EVIDENCE_DIR.trim()
    ? env.INCAGEN_SMOKE_EVIDENCE_DIR.trim() : undefined;
  return {
    url: url.origin,
    ...(synthetic ? { synthetic } : {}),
    ...(smokeEvidenceDir ? { smokeEvidenceDir } : {}),
    firebase: { apiKey: values.VITE_FIREBASE_API_KEY, authDomain: values.VITE_FIREBASE_AUTH_DOMAIN, projectId: PROJECT, storageBucket: values.VITE_FIREBASE_STORAGE_BUCKET, appId: values.VITE_FIREBASE_APP_ID },
  };
}

// CLI bayraklarını ve isteğe bağlı --smoke-evidence dizinini kesin biçimde ayrıştırır; geçersiz bayrak ücretli moda düşmez.
export function parseAcceptanceArgs(args) {
  let mode;
  let smokeEvidenceDir;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--verify-closed" || arg === "--preflight-synthetic" || arg === "--smoke") {
      if (mode !== undefined) throw new Error("Yalnız --smoke, --verify-closed veya --preflight-synthetic bayraklarından biri kullanılabilir.");
      mode = arg === "--verify-closed" ? "closed" : arg === "--preflight-synthetic" ? "preflight-synthetic" : "smoke";
    } else if (arg === "--smoke-evidence") {
      const value = args[index + 1];
      if (smokeEvidenceDir !== undefined || !value?.trim() || value.startsWith("--")) {
        throw new Error("Geçerli bir --smoke-evidence kanıt dizini belirtilmelidir.");
      }
      smokeEvidenceDir = value.trim();
      index += 1;
    } else if (arg.startsWith("--smoke-evidence=")) {
      const value = arg.slice("--smoke-evidence=".length).trim();
      if (smokeEvidenceDir !== undefined || !value) {
        throw new Error("Geçerli bir --smoke-evidence kanıt dizini belirtilmelidir.");
      }
      smokeEvidenceDir = value;
    } else {
      throw new Error("Yalnız --smoke, --verify-closed, --preflight-synthetic veya tam koşu için --smoke-evidence <dizin> kullanılabilir.");
    }
  }
  const resolvedMode = mode ?? "full";
  if (smokeEvidenceDir !== undefined && resolvedMode !== "full") {
    throw new Error("--smoke-evidence yalnızca tam kabul (full) koşusu ile kullanılabilir.");
  }
  return { mode: resolvedMode, smokeEvidenceDir };
}

// CLI modu seçilen azami vaka sayısını belirler. Geçersiz bayrak ücretli moda düşmez.
export function acceptanceMode(args) {
  return parseAcceptanceArgs(args).mode;
}

// Sentetik tam koşudan önce aynı tam SHA'da, synthetic-report yolunda başarılı ve temizliği doğrulanmış smoke kanıtını zorunlu kılar.
export function verifyPriorSyntheticSmokeEvidence(smokeEvidenceDir, gitCommit) {
  assert.ok(typeof smokeEvidenceDir === "string" && smokeEvidenceDir.trim().length > 0,
    "Sentetik tam koşu için aynı SHA’da doğrulanmış smoke kanıtı (--smoke-evidence) gereklidir.");
  const evidence = verifyAcceptanceEvidence(smokeEvidenceDir.trim(), { expectedCommit: gitCommit });
  assert.equal(evidence.verified, true, `Önceki smoke kanıtı doğrulanamadı: ${(evidence.errors ?? []).join(" ")}`);
  assert.equal(evidence.status, "verified", "Önceki smoke kanıtı geçerli değil.");
  assert.equal(evidence.mode, "smoke", "Önceki kanıt smoke moduna ait olmalıdır.");
  assert.equal(evidence.route, "synthetic-report", "Önceki smoke kanıtı synthetic-report yoluna ait olmalıdır.");
  assert.equal(evidence.gitCommit, gitCommit, "Önceki smoke kanıtı güncel tam SHA ile eşleşmelidir.");
  return {
    smokeEvidenceDir: smokeEvidenceDir.trim(),
    gitCommit,
    mode: evidence.mode,
    route: evidence.route,
    verified: true,
  };
}

// Sentetik smoke ve tam koşu deneme sayılarını uygulama kotalarıyla eşleştirir; otomatik tekrar kapalıdır.
export function syntheticQuotaPlan(mode, { dailyPerUser, dailyGlobal } = { dailyPerUser: 2, dailyGlobal: 12 }) {
  assert.ok(["smoke", "full"].includes(mode), "Unexpected synthetic quota mode.");
  const smokeAttempts = 1;
  const fullAttempts = fullCaseSpecs.length;
  const attempts = mode === "smoke" ? smokeAttempts : fullAttempts;
  const combinedAttempts = smokeAttempts + fullAttempts;
  assert.ok(combinedAttempts <= dailyGlobal, "Synthetic sequence exceeds daily global cap.");
  return {
    mode,
    attempts,
    attemptsPerAccount: 1,
    dailyPerUser,
    dailyGlobal,
    combinedSmokeAndFullAttempts: combinedAttempts,
    requiresPriorSmokeClean: mode === "full",
    autoRetry: false,
  };
}

// Aynı sağlayıcı günü ve eski sayaçlar üzerinden ücretli koşunun tamamına boşluk olup olmadığını okur.
export async function verifySyntheticQuotaCapacity(mode, { request = cloudRequest(), now = Date.now() } = {}) {
  const [{ geminiQuotaDay, legacyProviderQuotaDays, providerBackoffPath }, { AI_JOB_LIMITS }] = await Promise.all([
    import("../functions/lib/analysis/provider-calendar.js"), import("../functions/lib/analysis/tabular-contract.js"),
  ]);
  const { attempts, dailyGlobal } = syntheticQuotaPlan(mode, AI_JOB_LIMITS);
  const day = geminiQuotaDay(now);
  const counters = [`pacific-${day}`, ...legacyProviderQuotaDays(day)];
  const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
  const readField = async (path, field) => {
    const data = await request(`${base}/${path}?mask.fieldPaths=${field}`).catch(error => {
      if (error.message === "Google Cloud isteği reddedildi (HTTP 404).") return {};
      throw error;
    });
    assert.ok(data && typeof data === "object" && !Array.isArray(data), "Sağlayıcı kota kaydı geçersiz.");
    const value = data.fields?.[field];
    if (value === undefined) return undefined;
    if (typeof value?.integerValue === "string" && /^-?\d+$/.test(value.integerValue)) return Number(value.integerValue);
    return typeof value?.doubleValue === "number" ? value.doubleValue : NaN;
  };
  const [counts, retryAfter] = await Promise.all([
    Promise.all(counters.map(async id => {
      const count = await readField(`internalAnalysisQuotas/${id}`, "count") ?? 0;
      assert.ok(Number.isSafeInteger(count) && count >= 0, "Sağlayıcı kota sayacı geçersiz.");
      return count;
    })),
    readField(providerBackoffPath, "retryAfter"),
  ]);
  const remaining = Math.max(0, dailyGlobal - counts.reduce((total, count) => total + count, 0));
  if (remaining < attempts) {
    const error = new Error("Bu sağlayıcı gününde koşunun tamamına yeterli kapasite yok.");
    error.code = "provider-day-capacity";
    error.quota = { day, remaining, required: attempts };
    throw error;
  }
  assert.ok(retryAfter === undefined || Number.isSafeInteger(retryAfter), "Sağlayıcı bekleme kaydı geçersiz.");
  if (retryAfter !== undefined && retryAfter > now) {
    throw Object.assign(new Error("Sağlayıcı bekleme süresi dolmadan kabul koşusu başlatılamaz."), { code: "provider-backoff", retryAfter });
  }
  return { day, remaining, required: attempts };
}

// Canlı kabul, aynı erişim kuralını salt okunur istekle doğrular. Yanlış durum gerçek modele ilerlemez.
export async function checkAdmission(mode, access, request, checkStart) {
  assert.ok(["closed", "smoke", "full"].includes(mode), "Unexpected acceptance mode.");
  const closed = mode === "closed";
  assert.equal(access, closed ? "closed" : "available", "Catalog access does not match acceptance mode.");
  const check = () => checkStart({ ...request, checkOnly: true });
  if (closed) {
    await assert.rejects(check, { code: "functions/failed-precondition", details: { analysisFailure: "configuration" } });
    return;
  }
  assert.deepEqual(await check(), { id: request.id, status: "available", checkOnly: true });
}

// Kaynak baytlarını ve bağımsız beklenen sayfa, grup, metrik ve fiziksel satırları üretir.
export async function fixture(kind) {
  return tabularFixture(kind);
}

// Kapalı canlı provada hazırlanabilirlik ve gerçek satır numaraları aynı CSV ile doğrulanır.
function closedCsvFixture() {
  return { name: "acceptance-whitespace.csv", type: "text/csv", objective: "Bölgelere göre seçilen tutarı inceleyin.",
    bytes: Buffer.from('\uFEFF \t\r\u00a0\r"Region;\rName";\u0085Amount\u0085\rNorth;120\r  \rSouth;80\r'),
    selection: { sheet: null, aggregation: "sum", valueColumn: 1, groupColumn: null, numberFormat: "plain", unit: "USD" },
    previews: [{ sheet: null, columns: ["Region;\nName", "Amount"], nonEmptyRows: 2, values: [["North", "120"], [null, null], ["South", "80"]], fileLines: [5, 6, 7] }] };
}

// Katalogda yalnız gerçek kaynak, beklenen sayfalar ve fiziksel örnek satırları kabul edilir.
export function verifyPreparedCatalog(catalog, input) {
  assert.ok(Array.isArray(catalog.tables) && catalog.tables.length === input.previews.length, "Unexpected prepared tables.");
  for (const expected of input.previews) {
    const table = catalog.tables.find(item => item.sheet === expected.sheet);
    assert.ok(table && !table.unavailableReason, "Expected table was not prepared.");
    assert.equal(table.sourceId, "file-0");
    assert.equal(table.fileName, input.name);
    assert.deepEqual(table.columns, expected.columns);
    assert.equal(table.rows, expected.values.length);
    assert.equal(table.nonEmptyRows, expected.nonEmptyRows ?? table.rows);
    assert.equal(table.sampleRowNumbering, "file-line");
    assert.deepEqual(table.sampleRows, expected.values.map((values, index) => ({ row: expected.fileLines?.[index] ?? index + 2, values })));
  }
}

// Yalnız testte üretilen oturumla callable çağırır; model için otomatik tekrar yoktur.
async function call(account, name, body) {
  try { return await httpsCallable(getFunctions(account.app, "europe-west1"), name, { timeout: 190000 })(body); }
  catch (error) {
    console.log(JSON.stringify({ callable: name, code: error?.code || "unknown", ...(analysisFailures.has(error?.details?.analysisFailure) ? { analysisFailure: error.details.analysisFailure } : {}) }));
    throw error;
  }
}

// Kaynak aralıklarını seçilen sayfada gerçekten var olan fiziksel satırlara çözer.
function evidenceRows(evidence, source, expected) {
  assert.ok(Array.isArray(evidence) && evidence.length > 0, "Missing source evidence.");
  const rows = new Set();
  for (const anchor of evidence) {
    assert.equal(anchor.sha256, source.sha256);
    assert.equal(anchor.sourceId, source.sourceId);
    assert.equal(anchor.locator.sheet ?? null, expected.selection.sheet);
    assert.ok(typeof anchor.chunkId === "string" && anchor.chunkId.length > 0, "Missing source chunk.");
    const chunk = source.chunks?.find(item => item.id === anchor.chunkId);
    if (source.chunks) assert.ok(chunk, "Unknown source chunk.");
    const { rowStart, rowEnd } = anchor.locator;
    assert.ok(Number.isInteger(rowStart) && Number.isInteger(rowEnd) && rowStart <= rowEnd
      && rowStart >= 2 && rowEnd <= expected.rows + 1
      && (!chunk || (rowStart >= chunk.locator.rowStart && rowEnd <= chunk.locator.rowEnd)), "Invalid source rows.");
    for (let row = rowStart; row <= rowEnd; row++) rows.add(row);
  }
  return [...rows].sort((a, b) => a - b);
}

// Başarılı sonuçta seçim, hesap, grafik ve kaynak bağlantıları bağımsız cevap anahtarına uyar.
export function checkResult(artifact, record, expected, id, locale) {
  const job = record.ai;
  assert.equal(job.model, ACCEPTANCE_MODEL);
  assert.equal(job.status, "completed");
  assert.equal(job.attempts, 1);
  assert.deepEqual(job.selection, expected.selection);
  const { promptTokens, outputTokens, totalTokens } = job.usage ?? {};
  assert.ok([promptTokens, outputTokens, totalTokens].every(n => Number.isSafeInteger(n) && n > 0), "Missing model usage.");
  assert.equal(promptTokens + outputTokens, totalTokens, "Inconsistent usage.");
  assert.ok([job.durationMs, job.pythonMs, job.modelMs].every(n => Number.isFinite(n) && n > 0), "Missing measured duration.");
  assert.ok(job.pythonMs + job.modelMs <= job.durationMs, "Inconsistent durations.");

  const { result, scope, sources } = artifact;
  assert.equal(artifact.version, 1);
  assert.equal(artifact.locale, locale);
  assert.equal(result.analysisId, id);
  assert.deepEqual(scope, {
    selection: expected.selection, sheet: expected.selection.sheet, measure: expected.measure,
    group: expected.group, rows: expected.rows, emptyRows: 0, groups: expected.points.length,
  });
  assert.equal(sources.length, 1);
  const [source] = sources;
  assert.equal(source.sourceId, "file-0");
  assert.equal(source.sha256, createHash("sha256").update(expected.bytes).digest("hex"));
  assert.ok(source.chunks.length > 0 && source.chunks.every(chunk => (chunk.locator.sheet ?? null) === expected.selection.sheet));
  assertSyntheticReport(result, source, expected);
}

// Canlı ve saklanan raporun hesap, grup, grafik ve dayanakları aynı cevap anahtarını kullanır.
function assertSyntheticReport(result, source, expected) {
  const metrics = new Map(result.metrics.map(metric => [metric.id, metric]));
  assert.equal(metrics.size, result.metrics.length, "Duplicate metric identity.");
  const allRows = Array.from({ length: expected.rows }, (_, i) => i + 2);
  const rows = metrics.get("rows"), aggregate = metrics.get("aggregate");
  assert.equal(rows.value, expected.rows);
  assert.equal(rows.unit, "count");
  assert.equal(aggregate.value, expected.total);
  assert.equal(aggregate.unit, expected.selection.unit);
  assert.deepEqual(evidenceRows(rows.evidence, source, expected), allRows);
  assert.deepEqual(evidenceRows(aggregate.evidence, source, expected), allRows);

  assert.equal(result.datasets.length, 1);
  const [dataset] = result.datasets;
  assert.equal(dataset.unit, expected.selection.unit);
  assert.deepEqual(dataset.points.map(item => [item.label, item.value]), expected.points);
  assert.equal(result.charts.length, 1);
  assert.equal(result.charts[0].type, "horizontal-bar");
  assert.equal(result.charts[0].datasetId, dataset.id);
  assert.equal(metrics.size, dataset.points.length + 2);
  assert.equal(new Set(dataset.points.map(point => point.metricId)).size, dataset.points.length, "Duplicate group metric.");
  for (const point of dataset.points) {
    assert.ok(point.metricId !== "rows" && point.metricId !== "aggregate", "Invalid group metric identity.");
    const metric = metrics.get(point.metricId);
    assert.equal(metric.label, point.label);
    assert.equal(metric.value, point.value);
    assert.equal(metric.unit, dataset.unit);
    assert.deepEqual(evidenceRows(metric.evidence, source, expected), expected.groupRows[point.label]);
  }
  assert.ok(result.summary.length > 0 && result.findings.length > 0);
  for (const statement of [...result.summary, ...result.findings.flatMap(item => item.statements)]) {
    assert.ok(!/\p{N}/u.test(statement.text));
    assert.ok(statement.metricIds.length > 0 && statement.metricIds.every(metricId => metrics.has(metricId)));
    const metricRows = new Set(statement.metricIds.flatMap(metricId => evidenceRows(metrics.get(metricId).evidence, source, expected)));
    assert.deepEqual(evidenceRows(statement.evidence, source, expected), [...metricRows].sort((a, b) => a - b));
  }
  assert.ok(result.limitations.length >= 4);
}

const SHA256_HEX = /^[a-f0-9]{64}$/;
const GIT_SHA = /^[a-f0-9]{40}$/;
const ISO_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;
const SECRET_LEAK_PATTERN = /(Bearer\s+[A-Za-z0-9._-]+|AIza[0-9A-Za-z_-]{20,}|ya29\.[0-9A-Za-z_-]{15,}|ghp_[0-9A-Za-z]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|"(?:apiKey|password|secret|token)"\s*:|\b(?:apiKey|password|secret|token)\s*=|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i;
const MAX_EVIDENCE_FILE_BYTES = 1024 * 1024;
const exactUtf8 = new TextDecoder("utf-8", { fatal: true });

// Mod bazında beklenen benzersiz kabul vaka kimliklerini, dillerini ve formatlarını döner.
export function expectedAcceptanceCases(mode) {
  if (mode === "closed") return [];
  if (mode === "smoke") {
    return [{ caseId: "smoke:1:tr:synthetic-service-csv-v1", locale: "tr", format: "csv" }];
  }
  if (mode === "full") {
    return fullCaseSpecs.map(({ ordinal, locale, format }) => {
      const cid = format === "csv" ? "synthetic-service-csv-v1" : "synthetic-service-xlsx-v1";
      return { caseId: `full:${ordinal}:${locale}:${cid}`, locale, format };
    });
  }
  throw new Error(`Bilinmeyen kabul modu: ${String(mode)}`);
}

// Tam koşuda EN ve AR XLSX'i önce sınar; desteklenen vakaların kimliklerini değiştirmez.
export function scheduledAcceptanceCases(mode) {
  const cases = expectedAcceptanceCases(mode);
  if (mode !== "full") return cases;
  const order = [
    ["en", "xlsx"],
    ["ar", "xlsx"],
    ["de", "csv"],
    ["tr", "csv"],
    ["es", "xlsx"],
  ];
  const scheduled = order.map(([locale, format]) => {
    const found = cases.find(spec => spec.locale === locale && spec.format === format);
    assert.ok(found, `${locale}/${format} kabul vakası eksik.`);
    return found;
  });
  return scheduled;
}

// Geçerli ISO-8601 inceleme tarihini takvim sınırlarıyla (ör. 2026-02-30 hariç) doğrular.
function isValidIsoReviewTimestamp(value) {
  if (typeof value !== "string" || value.trim() !== value) return false;
  const match = ISO_TIMESTAMP.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (hour > 23 || minute > 59 || second > 59 || month < 1 || month > 12 || day < 1) return false;
  const dateCheck = new Date(Date.UTC(year, month - 1, day));
  return dateCheck.getUTCFullYear() === year && dateCheck.getUTCMonth() === month - 1 && dateCheck.getUTCDate() === day;
}

// Canlı kanıtın revizyonunu temiz çalışma ağacından, sentetik kaynak oluşturmadan önce alır.
export function resolveAcceptanceGitCommit({ cwd } = {}) {
  const { commit } = verifyGitStatus({ cwd });
  assert.ok(GIT_SHA.test(commit), "Canlı kabul için tam Git SHA gerekli.");
  return commit;
}

// Sentetik kabul raporunu koşuya özel kanıt dizinine yazar ve tam SHA-256 özetini döner.
export function writeVerifiedReportFile(outputDirectory, fileName, reportResult) {
  const target = join(outputDirectory, fileName);
  const serialized = JSON.stringify(reportResult, null, 2) + "\n";
  writePrivateJson(target, reportResult);
  return {
    reportFile: fileName,
    reportSha256: createHash("sha256").update(serialized, "utf8").digest("hex"),
  };
}

const NARRATIVE_REJECTION_REASONS = new Set([
  "invalid-json", "invalid-structure", "number-in-prose", "unsupported-performance", "aggregation-mismatch",
  "unsupported-completeness", "ambiguous-measure", "translated-worksheet", "unsupported-worksheet", "missing-group-label",
  "ordinal-group-label", "duplicate-metric", "unknown-metric", "evidence-limit", "invalid-result",
]);
const NARRATIVE_FIELD_GROUPS = new Set(["summary", "findings", "recommendations", "limitations"]);

// Kullanım özetine yalnız ölçülmüş backend alanlarını ve doğrulanabilir rapor bağlantısını aktarır.
export function usageRecord({ runId, gitCommit, caseId, locale, format, sourceSha256, reportFile, reportSha256, job, passed, failure }) {
  const validationReason = !passed && typeof job?.validationReason === "string" && NARRATIVE_REJECTION_REASONS.has(job.validationReason)
    ? job.validationReason : undefined;
  const validationField = !passed && typeof job?.validationField === "string" && NARRATIVE_FIELD_GROUPS.has(job.validationField)
    ? job.validationField : undefined;
  return {
    runId,
    ...(gitCommit ? { gitCommit } : {}),
    ...(caseId ? { caseId } : {}),
    locale,
    format,
    ...(sourceSha256 ? { sourceSha256 } : {}),
    ...(passed && reportFile ? { reportFile } : {}),
    ...(passed && reportSha256 ? { reportSha256 } : {}),
    status: passed ? "completed" : "failed",
    model: job?.model, durationMs: job?.durationMs, pythonMs: job?.pythonMs, modelMs: job?.modelMs,
    ...(Number.isSafeInteger(job?.inputBytes) && job.inputBytes > 0 ? { inputBytes: job.inputBytes } : {}),
    usage: job?.usage, ...(passed ? {} : { error: failure }),
    ...(validationReason ? { validationReason } : {}),
    ...(validationField ? { validationField } : {}),
  };
}

const HUMAN_REVIEW_CRITERIA = [
  "sourceRowSupport",
  "observationInterpretationSplit",
  "missingDataLimitation",
  "noUnsupportedCausationOrForecast",
  "recommendationBasis",
  "languageQuality",
];

// Otomatik doğrulamadan ayrı olarak rapor kimliği ve SHA-256 hash'ine bağlı bekleyen insan incelemesi şablonu üretir.
export function createHumanReviewRecord({ reportId, reportSha256, sourceSha256, locale, gitCommit }) {
  return {
    schemaVersion: 1,
    kind: "human-review-decision",
    reportId,
    reportSha256,
    sourceSha256,
    locale,
    gitCommit,
    decision: "pending",
    criteria: Object.fromEntries(HUMAN_REVIEW_CRITERIA.map(key => [key, "pending"])),
    reviewerNote: "",
    reviewedAt: null,
  };
}

// İnsan kararının otomatik doğrulamadan ayrı, geçerli rapor/kaynak hash, commit, dil ve tarihe bağlı olduğunu denetler.
export function validateHumanReviewDecision(record, expectedBinding) {
  if (record?.schemaVersion !== 1 || record.kind !== "human-review-decision") {
    return { valid: false, status: "invalid", reason: "Geçersiz insan inceleme kaydı türü." };
  }
  if (!expectedBinding
    || !record.reportId || record.reportId !== expectedBinding.reportId
    || !SHA256_HEX.test(String(record.reportSha256)) || record.reportSha256 !== expectedBinding.reportSha256
    || !SHA256_HEX.test(String(record.sourceSha256)) || record.sourceSha256 !== expectedBinding.sourceSha256
    || !locales.includes(record.locale) || record.locale !== expectedBinding.locale
    || !GIT_SHA.test(String(record.gitCommit)) || !GIT_SHA.test(String(expectedBinding.gitCommit))
    || record.gitCommit !== expectedBinding.gitCommit) {
    return { valid: false, status: "invalid", reason: "İnsan kararı rapor kimliği, kaynak/sonuç hash, Git commit veya dille eşleşmiyor." };
  }
  if (!["pending", "approved", "rejected"].includes(record.decision)) {
    return { valid: false, status: "invalid", reason: "Geçersiz insan karar durumu." };
  }
  if (typeof record.reviewerNote !== "string" || record.reviewerNote.length > 2000) {
    return { valid: false, status: "invalid", reason: "İnceleme notu en fazla 2000 karakter olmalıdır." };
  }
  for (const key of HUMAN_REVIEW_CRITERIA) {
    if (!["pending", "pass", "fail"].includes(record.criteria?.[key])) {
      return { valid: false, status: "invalid", reason: `Eksik veya geçersiz inceleme ölçütü: ${key}.` };
    }
  }
  if (record.decision === "pending") {
    if (record.reviewedAt !== null) {
      return { valid: false, status: "invalid", reason: "Bekleyen kayıtta tamamlanma tarihi bulunamaz." };
    }
    return { valid: true, status: "pending", approved: false, reason: "Gerçek insan incelemesi henüz beklemede." };
  }
  if (!isValidIsoReviewTimestamp(record.reviewedAt) || HUMAN_REVIEW_CRITERIA.some(key => record.criteria[key] === "pending")) {
    return { valid: false, status: "invalid", reason: "Son karar için altı ölçütü tamamlayın ve geçerli ISO inceleme tarihi girin." };
  }
  const allPass = HUMAN_REVIEW_CRITERIA.every(key => record.criteria[key] === "pass");
  if (record.decision === "approved" && !allPass) {
    return { valid: false, status: "invalid", reason: "Altı ölçütün tamamı pass olduğunda onay verilebilir." };
  }
  if (record.decision === "rejected" && (allPass || !record.reviewerNote.trim())) {
    return { valid: false, status: "invalid", reason: "Ret için en az bir başarısız ölçüt ve açıklama gerekir." };
  }
  return { valid: true, status: record.decision, approved: record.decision === "approved" };
}

// Sentetik kabul raporunun bekleyen insan incelemesi kaydını özel kanıt dizinine yazar.
export function writePendingHumanReviewFile(outputDirectory, fileName, reviewInput) {
  const target = join(outputDirectory, fileName);
  const record = createHumanReviewRecord(reviewInput);
  writePrivateJson(target, record);
  return { humanReviewFile: fileName, record };
}

// Koşu sonunda acceptance.json, runs.json ve insan inceleme dosyalarını yazar; doğrulama başarısızsa acceptance'ı failed işaretler.
export function finalizeAcceptanceEvidence({ outputDirectory, mode, gitCommit, failure, results, reports, cleanupStatus, closedChecks, synthetic }) {
  const expectedCount = expectedAcceptanceCases(mode).length;
  const acceptance = {
    schemaVersion: 2,
    phase: "mechanical-acceptance",
    gitCommit,
    status: failure ? "failed" : "passed",
    mode,
    caseCount: expectedCount,
    completedReportCount: results.filter(run => run.status === "completed").length,
    humanReviewRequired: mode !== "closed",
    ...(synthetic ? { route: "synthetic-report" } : {}),
    cleanup: cleanupStatus,
    reports,
    ...(closedChecks === undefined ? {} : { closedChecks }),
  };
  writePrivateJson(join(outputDirectory, "runs.json"), results);
  writePrivateJson(join(outputDirectory, "acceptance.json"), acceptance);

  const verification = verifyAcceptanceEvidence(outputDirectory, { expectedCommit: gitCommit });
  if (!failure && !verification.verified) {
    const verificationFailure = new Error(`Kabul kanıt doğrulaması başarısız: ${verification.errors.join(" ")}`);
    acceptance.status = "failed";
    writePrivateJson(join(outputDirectory, "acceptance.json"), acceptance);
    return { acceptance, verification, failure: verificationFailure };
  }
  return { acceptance, verification, failure };
}

// Eski kapalı kanıt okunur. Yeni iki format kaydı sıfır maliyet ve fiziksel konum denetimini açıkça bağlar.
function verifyClosedChecks(acceptance) {
  if (acceptance.closedChecks === undefined) return [];
  const checks = acceptance.closedChecks;
  if (acceptance.mode !== "closed" || !Array.isArray(checks) || checks.length !== closedFormats.length
    || closedFormats.some(format => !checks.some(check => check?.format === format
      && typeof check.sourceSha256 === "string" && SHA256_HEX.test(check.sourceSha256)
      && check.sourceRowsVerified === true && check.browserVerified === true
      && check.access === "closed" && check.paidJobReserved === false && check.modelCalls === 0))) {
    throw new Error("Kapalı kanıt CSV/XLSX, tarayıcı, kaynak satırı ve sıfır rezervasyon sözleşmesini karşılamıyor.");
  }
  return checks.map(check => ({ format: check.format, sourceRowsVerified: true, browserVerified: true, modelCalls: 0, paidJobReserved: false }));
}

// Kanıt JSON’unu dosya türü, içerik ve hata güvenliği denetimiyle okur.
export function readEvidenceJson(root, fileName, label) {
  const path = join(root, fileName);
  let bytes;
  let descriptor;
  try {
    if (!lstatSync(path).isFile()) throw new Error();
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(descriptor);
    const { size } = stat;
    if (!stat.isFile() || size > MAX_EVIDENCE_FILE_BYTES) throw new Error();
    const buffer = Buffer.alloc(size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(descriptor, buffer, offset, buffer.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    if (offset !== size) throw new Error();
    bytes = buffer.subarray(0, size);
  } catch {
    throw new Error(`${label} eksik, normal dosya değil veya dosya boyutu geçersiz.`);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
  let text;
  try { text = exactUtf8.decode(bytes); }
  catch { throw new Error(`${label} geçerli UTF-8 değil.`); }
  if (SECRET_LEAK_PATTERN.test(text)) throw new Error(`${label} gizli veri içeriyor.`);
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`${label} geçerli JSON değil.`);
  }
  if (SECRET_LEAK_PATTERN.test(JSON.stringify(value))) throw new Error(`${label} gizli veri içeriyor.`);
  return { bytes, value };
}

// Kanıt girişleri koşu dizininin doğrudan üyesidir. Bir dosya tek bir rol veya vakaya aittir.
function claimEvidenceFile(fileName, reservedFiles) {
  if (typeof fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.json$/.test(fileName)
    || reservedFiles.has(fileName)) return false;
  reservedFiles.add(fileName);
  return true;
}

// Duran koşuda yalnız beklenen vakalara bağlı kayıtları ve tanımlı hata kodlarını gösterir.
function summarizeStoppedAcceptance(acceptance, runs, expectedCases, expectedCommit) {
  if (acceptance.status !== "failed" || expectedCases.length === 0
    || typeof acceptance.gitCommit !== "string" || !GIT_SHA.test(acceptance.gitCommit)
    || (expectedCommit !== undefined && expectedCommit !== acceptance.gitCommit)
    || !["verified", "unverified", "none-created"].includes(acceptance.cleanup)
    || acceptance.caseCount !== expectedCases.length || !Array.isArray(acceptance.reports)
    || !Array.isArray(runs) || runs.length !== acceptance.reports.length || runs.length > expectedCases.length) return null;

  const byRunId = new Map(runs.map(run => [run?.runId, run]));
  if (byRunId.size !== runs.length) return null;
  const expected = new Map(expectedCases.map(spec => [spec.caseId, spec]));
  const seen = new Set();
  const cases = [];
  for (const report of acceptance.reports) {
    const spec = expected.get(report?.caseId);
    const run = byRunId.get(report?.runId);
    if (!spec || seen.has(spec.caseId) || !run || typeof run.runId !== "string" || !run.runId
      || run.gitCommit !== acceptance.gitCommit || report.gitCommit !== acceptance.gitCommit
      || run.caseId !== spec.caseId || run.locale !== spec.locale || report.locale !== spec.locale
      || run.format !== spec.format || report.format !== spec.format || run.status !== report.status
      || !["completed", "failed"].includes(run.status)
      || typeof run.sourceSha256 !== "string" || !SHA256_HEX.test(run.sourceSha256) || report.sourceSha256 !== run.sourceSha256) return null;
    seen.add(spec.caseId);
    const failure = run.status === "failed" && run.error === report.failure
      && (analysisFailures.has(run.error) || ["acceptance-validation", "acceptance-request"].includes(run.error)) ? run.error : null;
    const validationReason = failure === "validation" && run.validationReason === report.validationReason
      && NARRATIVE_REJECTION_REASONS.has(run.validationReason) ? run.validationReason : null;
    const validationField = failure === "validation" && run.validationField === report.validationField
      && NARRATIVE_FIELD_GROUPS.has(run.validationField) ? run.validationField : null;
    cases.push({ ...spec, status: run.status, ...(failure && { failure }), ...(validationReason && { validationReason }), ...(validationField && { validationField }) });
  }

  const completed = cases.filter(item => item.status === "completed").length;
  if (completed !== acceptance.completedReportCount) return null;
  return { gitCommit: acceptance.gitCommit, mode: acceptance.mode, reportedCleanup: acceptance.cleanup,
    expected: expectedCases.length, recordedStarted: cases.length, recordedCompleted: completed,
    recordedFailed: cases.length - completed, unrecorded: expectedCases.length - cases.length, cases };
}

// Koşuyu çevrimdışı doğrular. Bekleyen veya reddedilen insan kararı mekanik bütünlük hatası değildir.
export function verifyAcceptanceEvidence(outputDirectory, options = {}) {
  const root = resolve(outputDirectory);
  const failed = error => ({ verified: false, status: "failed", legacy: false, errors: [error], verifiedReports: [] });
  let acceptance;
  let acceptanceSha256;
  let runs;
  try {
    if (!existsSync(root) || !lstatSync(root).isDirectory()) return failed("Kabul kanıt dizini bulunamadı veya geçersiz.");
    const manifest = readEvidenceJson(root, "acceptance.json", "acceptance.json");
    acceptance = manifest.value;
    acceptanceSha256 = createHash("sha256").update(manifest.bytes).digest("hex");
    if (!acceptance || typeof acceptance !== "object" || Array.isArray(acceptance)) return failed("acceptance.json bir nesne olmalıdır.");
    const legacy = acceptance.schemaVersion === undefined || acceptance.schemaVersion === 1;
    runs = legacy && !existsSync(join(root, "runs.json")) ? [] : readEvidenceJson(root, "runs.json", "runs.json").value;
    if (legacy) {
      return {
        verified: false,
        status: "legacy-unverified",
        legacy: true,
        readOnlySummary: {
          phase: acceptance.phase === "mechanical-acceptance" ? acceptance.phase : null,
          mode: ["closed", "smoke", "full"].includes(acceptance.mode) ? acceptance.mode : null,
          status: ["passed", "failed"].includes(acceptance.status) ? acceptance.status : null,
          completedReportCount: Number.isSafeInteger(acceptance.completedReportCount) ? acceptance.completedReportCount : 0,
          cleanup: ["verified", "unverified", "none-created"].includes(acceptance.cleanup) ? acceptance.cleanup : "unknown",
          runCount: Array.isArray(runs) ? runs.length : 0,
        },
        errors: ["Eski kabul kanıtı yalnızca özet olarak okunabilir."],
        verifiedReports: [],
      };
    }
  } catch (error) {
    return failed(error.message);
  }

  if (acceptance.schemaVersion !== 2 || acceptance.phase !== "mechanical-acceptance") {
    return failed("Kabul kanıtı sürümü veya aşaması desteklenmiyor.");
  }
  if (!["closed", "smoke", "full"].includes(acceptance.mode)) return failed("Geçersiz kabul modu.");
  if (acceptance.route !== undefined && (acceptance.route !== "synthetic-report" || acceptance.mode === "closed")) return failed("Geçersiz kabul yolu.");
  let closedChecks;
  try { closedChecks = verifyClosedChecks(acceptance); }
  catch (error) { return failed(error.message); }
  const expectedCases = expectedAcceptanceCases(acceptance.mode);
  const expectedCount = expectedCases.length;
  const stopped = summarizeStoppedAcceptance(acceptance, runs, expectedCases, options.expectedCommit);
  const errors = [];
  const verifiedReports = [];
  const reviews = [];
  const commitIsValid = typeof acceptance.gitCommit === "string" && GIT_SHA.test(acceptance.gitCommit);
  if (!commitIsValid) errors.push("Geçersiz Git commit SHA.");
  if (options.expectedCommit && acceptance.gitCommit !== options.expectedCommit) errors.push("Git commit beklenen revizyonla eşleşmiyor.");
  if (acceptance.cleanup !== "verified") errors.push("Temizlik doğrulanmadı.");
  if (acceptance.status !== "passed") errors.push("Mekanik kabul koşusu başarısız.");
  if (acceptance.humanReviewRequired !== (acceptance.mode !== "closed")) errors.push("İnsan incelemesi gerekliliği koşu moduyla uyuşmuyor.");
  if (acceptance.caseCount !== expectedCount || acceptance.completedReportCount !== expectedCount) {
    errors.push("Manifestteki vaka veya tamamlanan rapor sayısı koşu moduyla uyuşmuyor.");
  }
  if (!Array.isArray(acceptance.reports) || acceptance.reports.length !== expectedCount
    || !Array.isArray(runs) || runs.length !== expectedCount) {
    errors.push("Rapor ve koşu kayıtlarının sayısı koşu moduyla uyuşmuyor.");
    return { ...failed(errors[0]), errors, ...(stopped ? { stopped } : {}) };
  }

  const runById = new Map(runs.map(run => [run?.runId, run]));
  if (runById.size !== runs.length || runs.some(run => typeof run?.runId !== "string" || !run.runId)) {
    return failed("Eksik veya yinelenen koşu kimliği.");
  }

  const entriesByCase = new Map(acceptance.reports.map(entry => [entry?.caseId, entry]));
  const usedRunIds = new Set();
  const reportIds = new Set();
  const reservedFiles = new Set(["acceptance.json", "runs.json"]);
  for (const spec of expectedCases) {
    const entry = entriesByCase.get(spec.caseId);
    const label = `${spec.locale}/${spec.format}`;
    if (entry?.status !== "completed" || entry.locale !== spec.locale || entry.format !== spec.format) {
      errors.push(`Beklenen vaka kaydı eksik veya geçersiz (${label}).`);
      continue;
    }
    const run = runById.get(entry.runId);
    if (!run || usedRunIds.has(entry.runId) || run.status !== "completed" || run.model !== ACCEPTANCE_MODEL
      || run.gitCommit !== entry.gitCommit || run.caseId !== entry.caseId || run.format !== entry.format || run.locale !== entry.locale
      || run.sourceSha256 !== entry.sourceSha256 || run.reportFile !== entry.reportFile || run.reportSha256 !== entry.reportSha256) {
      errors.push(`Koşu kaydı, model veya rapor bağlantısı geçersiz (${label}).`);
      continue;
    }
    usedRunIds.add(entry.runId);
    if (entry.gitCommit !== acceptance.gitCommit || typeof entry.sourceSha256 !== "string" || !SHA256_HEX.test(entry.sourceSha256)
      || typeof entry.reportSha256 !== "string" || !SHA256_HEX.test(entry.reportSha256)) {
      errors.push(`Rapor revizyonu veya özeti geçersiz (${label}).`);
      continue;
    }
    if (!claimEvidenceFile(entry.reportFile, reservedFiles) || !claimEvidenceFile(entry.humanReviewFile, reservedFiles)) {
      errors.push(`Kanıt dosya adı geçersiz veya tekrar kullanılmış (${label}).`);
      continue;
    }
    try {
      const report = readEvidenceJson(root, entry.reportFile, `Rapor (${label})`);
      if (createHash("sha256").update(report.bytes).digest("hex") !== entry.reportSha256) {
        throw new Error(`Rapor SHA-256 uyuşmuyor (${label}).`);
      }
      try {
        assertSyntheticReport(report.value, { sourceId: "file-0", sha256: entry.sourceSha256 }, tabularFixtureContract(spec.format));
      } catch {
        throw new Error(`Rapor dayanağı veya hesabı beklenen kaynak, sayfa, fiziksel satır ve değerlerle eşleşmiyor (${label}).`);
      }
      const reportId = report.value?.analysisId;
      if (typeof reportId !== "string" || !reportId.trim() || reportId !== entry.reportId || reportIds.has(reportId)) {
        throw new Error(`Rapor kimliği eksik, uyuşmuyor veya tekrar kullanılmış (${label}).`);
      }
      reportIds.add(reportId);
      const review = readEvidenceJson(root, entry.humanReviewFile, `İnsan inceleme kaydı (${label})`);
      const validation = validateHumanReviewDecision(review.value, entry);
      if (!validation.valid) throw new Error(`İnsan inceleme kaydı geçersiz (${label}). ${validation.reason}`);
      verifiedReports.push(entry);
      reviews.push({ caseId: spec.caseId, locale: spec.locale, format: spec.format, reportFile: entry.reportFile,
        reviewFile: entry.humanReviewFile, status: validation.status, reviewedAt: review.value.reviewedAt });
    } catch (error) {
      errors.push(error.message);
    }
  }

  const verified = errors.length === 0;
  return {
    verified,
    ...(stopped ? { stopped } : {}),
    status: verified ? "verified" : "failed",
    legacy: false,
    gitCommit: commitIsValid ? acceptance.gitCommit : null,
    acceptanceSha256: verified ? acceptanceSha256 : null,
    mode: acceptance.mode,
    ...(acceptance.route ? { route: acceptance.route } : {}),
    reportCount: acceptance.reports.length,
    closedChecks,
    verifiedReports,
    reviews,
    runs: verified ? runs : [],
    errors,
  };
}

// Yeni arayüz aynı gerçek kayıtla açılır; okuma/yenileme/kaynak inceleme yeni model çağrısı yapmaz.
async function checkBrowser(account, baseURL, { closed, outputDirectory, format = "csv" }) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    let modelRequests = 0;
    page.on("request", request => {
      if (["/startAnalysis", "/checkGemini"].some(path => new URL(request.url()).pathname.endsWith(path))) modelRequests++;
    });
    await page.goto(baseURL);
    assert.equal(new URL(page.url()).origin, baseURL, "Acceptance site redirected outside the configured origin.");
    await page.getByRole("button", { name: "Analize başla", exact: true }).click();
    assert.equal(new URL(page.url()).origin, baseURL, "Acceptance sign-in redirected outside the configured origin.");
    await page.getByLabel("E-posta", { exact: true }).fill(account.email);
    await page.getByLabel("Parola", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "Giriş yap", exact: true }).click();
    await page.waitForURL(`${baseURL}/app/new-analysis`, { timeout: 30000 });
    if (closed) {
      for (const id of account.ids) {
        await page.goto(`${baseURL}/app/analyses/${id}`);
        await page.getByRole("heading", { name: "Synthetic service analysis", exact: true }).waitFor({ timeout: 30000 });
        await page.getByRole("heading", { name: "Belgelerin içeriği ayrıştırıldı", exact: true }).waitFor({ timeout: 30000 });
        assert.equal(await page.getByRole("heading", { name: "Tablodan net bir özet.", exact: true }).count(), 0);
      }
      assert.equal(modelRequests, 0, "Closed rollout browsing must not start another model call.");
      console.log(JSON.stringify({ browser: "closed-rollout-preserves-preparation", cases: account.ids.length, status: "passed" }));
      return;
    }
    await page.goto(`${baseURL}/app/analyses/${account.ids[0]}`);
    const report = page.getByRole("region", { name: "Analiz raporu", exact: true });
    await report.waitFor({ timeout: 30000 });
    const csv = format === "csv";
    const expectedMetric = csv ? /19\.000,50 USD/ : /40,00 EUR/;
    const input = await fixture(format);
    const label = input.points[0][0];
    assert.match(await report.innerText(), expectedMetric);
    await report.getByText("Veri tablosu", { exact: true }).click();
    await report.getByRole("button", { name: `${label} kaynağı`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: label, exact: true });
    await dialog.waitFor();
    const sourceRows = await dialog.getByRole("table").innerText();
    if (csv) {
      assert.match(sourceRows, /-500\.10/);
      assert.ok(!sourceRows.includes("Consulting"));
    } else {
      assert.match(sourceRows, /\b90\b/);
      assert.ok(!sourceRows.includes("999999"));
      assert.match(await dialog.innerText(), /Services/);
    }
    const downloadEvent = page.waitForEvent("download", { timeout: 30000 });
    await dialog.getByRole("button", { name: "Özgün belgeyi indir", exact: true }).click();
    const download = await downloadEvent;
    assert.equal(download.suggestedFilename(), input.name);
    const expectedHash = account.sourceSha256 ?? createHash("sha256").update(input.bytes).digest("hex");
    assert.equal(createHash("sha256").update(readFileSync(await download.path())).digest("hex"), expectedHash);
    await page.keyboard.press("Escape"); await page.reload(); await report.waitFor({ timeout: 30000 });
    assert.match(await report.innerText(), expectedMetric);
    const markdownDownload = page.waitForEvent("download", { timeout: 30000 });
    await report.getByRole("button", { name: "Raporu indir (.md)", exact: true }).click();
    const markdown = await markdownDownload;
    assert.equal(markdown.suggestedFilename(), "incagen-analysis-report.md");
    assertSyntheticMarkdown(exactUtf8.decode(readFileSync(await markdown.path())), input, account.reportLocale, account.aggregateLabel);
    assert.equal(modelRequests, 0, "Stored report viewing must not start another model call.");
    await page.screenshot({ path: join(outputDirectory, format === "csv" ? "report.png" : "report-xlsx.png"), fullPage: true });
    console.log(JSON.stringify({ browser: "real-source-report-reload", format, modelRequests, status: "passed" }));
  } finally { await browser.close(); }
}

// Sentetik rapor provası beş ucu, özel worker'ı ve kapalı ön yüz paketini aynı SHA ile doğrulamadan hesap oluşturmaz.
export async function verifySyntheticRelease(config, gitCommit, deps = {}) {
  const verifyFront = deps.runReleaseVerification ?? runReleaseVerification;
  const checkBackend = deps.closedBackendPlan ?? closedBackendPlan;
  const request = deps.request ?? cloudRequest();
  const readClosedEnv = deps.readClosedEnv ?? (() => readFileSync(`functions/.env.${PROJECT}`, "utf8"));
  const { workerOrigin } = inspectClosedEnvironment(readClosedEnv());

  const [frontResult, backendResult, diagnosticResult] = await Promise.all([
    Promise.resolve().then(() => verifyFront([`--site-url=${config.url}`], { log: () => {} })).then(
      value => ({ ok: true, value }),
      () => ({ ok: false, reason: "frontend-verification-failed" }),
    ),
    Promise.resolve().then(() => checkBackend(["--live"])).then(
      value => ({ ok: true, value }),
      error => ({ ok: false, reason: /worker/i.test(error?.message ?? "") ? "worker-mismatch" : "backend-verification-failed" }),
    ),
    Promise.resolve().then(() => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/checkGemini`)).then(
      value => ({ ok: true, value }),
      () => ({ ok: false, reason: "diagnostic-read-failed" }),
    ),
  ]);

  const mismatches = [];
  const front = frontResult.ok ? frontResult.value : null;
  const frontOk = Boolean(front?.liveVerified && front.commit === gitCommit && front.mode === "cloud-preview");
  if (!frontOk) mismatches.push({ target: "frontend", code: frontResult.ok ? "frontend-sha-or-mode-mismatch" : frontResult.reason });

  const backend = backendResult.ok ? backendResult.value : null;
  const workerOk = Boolean(backend?.liveVerified && backend.worker?.revision && backend.worker?.digest);
  if (!workerOk) mismatches.push({ target: "worker", code: backendResult.ok ? "worker-mismatch" : backendResult.reason });
  if (backend?.worker && deps.expectedWorkerDigest && backend.worker.digest !== deps.expectedWorkerDigest) {
    mismatches.push({ target: "worker", code: "worker-digest-mismatch" });
  }

  const rawFunctions = Array.isArray(backend?.functions) ? backend.functions : [];
  const seenCounts = new Map();
  for (const endpoint of rawFunctions) {
    const name = typeof endpoint?.name === "string" ? endpoint.name : "";
    seenCounts.set(name, (seenCounts.get(name) ?? 0) + 1);
    if (!selectedFunctions.includes(name)) {
      mismatches.push({ target: name || "unknown", code: "unexpected-function-endpoint" });
    }
  }
  const functionChecks = [];
  if (!backend?.liveVerified) {
    mismatches.push({ target: "functions", code: backendResult.reason ?? "backend-verification-failed" });
  } else {
    for (const name of selectedFunctions) {
      const count = seenCounts.get(name) ?? 0;
      const endpoint = rawFunctions.find(item => item?.name === name);
      if (count === 0) {
        functionChecks.push({ name, revision: null, releaseCommit: null, ok: false });
        mismatches.push({ target: name, code: "missing-function-endpoint" });
        continue;
      }
      if (count > 1) {
        functionChecks.push({ name, revision: endpoint?.revision ?? null, releaseCommit: endpoint?.releaseCommit ?? null, ok: false });
        mismatches.push({ target: name, code: "duplicate-function-endpoint" });
        continue;
      }
      const endpointOk = backend.analysisEnabled === false && endpoint.releaseCommit === gitCommit;
      functionChecks.push({
        name,
        revision: endpoint.revision ?? null,
        releaseCommit: endpoint.releaseCommit ?? null,
        ok: endpointOk,
      });
      if (backend.analysisEnabled !== false) {
        mismatches.push({ target: name, code: "function-analysis-open" });
      } else if (endpoint.releaseCommit !== gitCommit) {
        mismatches.push({ target: name, code: "function-sha-mismatch" });
      }
    }
  }
  const functionsOk = Boolean(
    backend?.liveVerified
    && backend.analysisEnabled === false
    && rawFunctions.length === selectedFunctions.length
    && functionChecks.length === selectedFunctions.length
    && functionChecks.every(item => item.ok)
    && !mismatches.some(item => ["missing-function-endpoint", "duplicate-function-endpoint", "unexpected-function-endpoint", "function-analysis-open", "function-sha-mismatch"].includes(item.code)),
  );

  const diag = diagnosticResult.ok ? diagnosticResult.value : null;
  const service = diag?.serviceConfig;
  const diagEnv = service?.environmentVariables;
  const diagCommit = typeof diagEnv?.INCAGEN_BACKEND_RELEASE_SHA === "string" && /^[a-f0-9]{40}$/.test(diagEnv.INCAGEN_BACKEND_RELEASE_SHA)
    ? diagEnv.INCAGEN_BACKEND_RELEASE_SHA : null;
  const diagConfigOk = Boolean(diag?.state === "ACTIVE" && service?.serviceAccountEmail === callerIdentity
    && service.maxInstanceCount === 1 && service.maxInstanceRequestConcurrency === 1 && service.timeoutSeconds === 330
    && diagEnv?.INCAGEN_TABULAR_ANALYSIS_ENABLED === "false"
    && diagEnv.INCAGEN_PYTHON_WORKER_URL?.replace(/\/$/, "") === workerOrigin
    && !Object.hasOwn(diagEnv, "GEMINI_API_KEY")
    && !service.secretEnvironmentVariables?.some(secret => secret.key === "GEMINI_API_KEY"));
  const diagCommitOk = diagCommit === gitCommit;
  const diagOk = diagConfigOk && diagCommitOk;
  if (!diagOk) {
    mismatches.push({
      target: "checkGemini",
      code: !diagnosticResult.ok ? diagnosticResult.reason : !diagConfigOk ? "diagnostic-config-mismatch" : "diagnostic-sha-mismatch",
    });
  }

  const checks = {
    frontend: { ok: frontOk, url: config.url, mode: front?.mode ?? null, commit: front?.commit ?? null, files: front?.files ?? null },
    worker: { ok: workerOk && !mismatches.some(item => item.target === "worker"), revision: backend?.worker?.revision ?? null, digest: backend?.worker?.digest ?? null },
    functions: { ok: functionsOk, analysisEnabled: backend?.analysisEnabled ?? null, targets: functionChecks },
    diagnostic: { ok: diagOk, name: "checkGemini", revision: service?.revision ?? null, releaseCommit: diagCommit },
  };
  for (const [key, check] of Object.entries(checks)) {
    if (!check.ok && mismatches.length === 0) {
      mismatches.push({ target: key, code: `${key}-check-failed` });
    }
  }
  const allChecksOk = Object.values(checks).every(check => check.ok === true) && mismatches.length === 0;
  const summary = {
    status: allChecksOk ? "ready" : "failed",
    gitCommit,
    checks,
    mismatches,
  };
  if (!allChecksOk) {
    const error = new Error(`Synthetic release preflight mismatch: ${mismatches.map(item => `${item.target}:${item.code}`).join(", ")}`);
    error.preflightReport = summary;
    throw error;
  }
  return summary;
}

// Hesap, yükleme veya model çağrısından önce CLI argümanlarını, yayın eşliğini ve sentetik full için smoke kanıtını doğrular.
export async function prepareAcceptanceRun(args, deps = {}) {
  const { mode, smokeEvidenceDir } = parseAcceptanceArgs(args);
  const config = configuration(mode, deps.env, deps.readEnvFile);
  const gitCommit = (deps.resolveGitCommit ?? resolveAcceptanceGitCommit)();
  const synthetic = config.synthetic === true;
  assert.ok(!(smokeEvidenceDir || config.smokeEvidenceDir) || synthetic,
    "Smoke kanıtı yalnız kapalı üretimdeki sentetik tam koşuyla kullanılabilir.");
  if (mode === "preflight-synthetic") {
    const preflight = await verifySyntheticRelease(config, gitCommit, deps.releaseDeps);
    return { mode, config, gitCommit, synthetic: true, preflight };
  }
  let preflight;
  let smokeGate;
  let quota;
  if (synthetic) {
    if (mode === "full") {
      const quota = syntheticQuotaPlan("full");
      if (quota.requiresPriorSmokeClean) {
        smokeGate = verifyPriorSyntheticSmokeEvidence(smokeEvidenceDir ?? config.smokeEvidenceDir, gitCommit);
      }
    }
    preflight = await verifySyntheticRelease(config, gitCommit, deps.releaseDeps);
    quota = await (deps.verifyQuotaCapacity ?? verifySyntheticQuotaCapacity)(mode);
  }
  return { mode, config, gitCommit, synthetic, preflight, smokeGate, quota };
}

// Kapalı mod iki formatı dener. Canlı model modları ilk hatada durur ve yalnız koşunun hesaplarını temizler.
async function main(args) {
  const prepared = await prepareAcceptanceRun(args);
  const { mode, config, gitCommit, synthetic } = prepared;
  if (mode === "preflight-synthetic") {
    console.log(JSON.stringify(prepared.preflight, null, 2));
    return;
  }
  const accounts = [], results = [], reports = [], cleanupErrors = [];
  const journal = createAcceptanceJournal("tabular");
  const outputDirectory = journal.path.replace(/\.json$/, "-evidence");
  mkdirSync(outputDirectory, { mode: 0o700 });
  const closed = mode === "closed";
  const cases = closed ? closedFormats.map(format => ({ locale: "tr", format })) : scheduledAcceptanceCases(mode);
  const closedChecks = closed ? [] : undefined;
  let failure, isolationAccount;
  const browserAccounts = new Map();
  // Her sentetik prova hesabı oluşturulduğu anda günlüğe girer ve yalnız tek rapor yetkisi alabilir.
  async function createAccount() {
    const app = initializeApp(config.firebase, `live-table-${randomUUID()}`);
    const email = createTabularAcceptanceEmail();
    const password = `Synthetic-${randomUUID()}!`;
    const account = { app, email, password, ids: [] }; accounts.push(account);
    const created = await createUserWithEmailAndPassword(getAuth(app), email, password); account.uid = created.user.uid;
    journal.account(account.uid);
    if (!closed && !synthetic) {
      await journal.grantTabularBeta(account.uid, email);
      const refreshed = await created.user.getIdTokenResult(true);
      assert.equal(refreshed.claims.incagenTabularBeta, true, "Synthetic beta token did not refresh.");
    }
    return account;
  }
  console.log(JSON.stringify({ phase: "start", mode, gitCommit, caseCount: cases.length, outputDirectory, journal: journal.path,
    ...(synthetic ? { route: "synthetic-report", quota: prepared.quota } : {}) }));
  try {
    if (!synthetic) {
      for (let index = 0; index < Math.ceil(cases.length / 2); index++) await createAccount();
    }
    for (let index = 0; index < cases.length; index++) {
      const accountIndex = Math.floor(index / 2);
      const account = synthetic ? await createAccount() : accounts[accountIndex];
      const { locale, format, caseId } = cases[index];
      const input = closed && format === "csv" ? closedCsvFixture() : await fixture(format);
      const sourceSha256 = createHash("sha256").update(input.bytes).digest("hex");
      const created = (await call(account, "createAnalysis", { requestId: randomUUID(), title: "Synthetic service analysis", business: "Synthetic acceptance", objective: input.objective, files: [{ name: input.name, size: input.bytes.length, contentType: input.type }] })).data;
      account.ids.push(created.id);
      journal.analysis(account.uid, created.id);
      await uploadBytes(ref(getStorage(account.app), created.paths[0]), input.bytes, { contentType: input.type });
      await call(account, "prepareAnalysis", { id: created.id });
      const catalog = (await call(account, "getAnalysisTables", { id: created.id })).data;
      verifyPreparedCatalog(catalog, input);
      const request = { id: created.id, sourceId: "file-0", selection: input.selection, locale };
      const ordinaryStart = async data => (await call(account, "startAnalysis", data)).data;
      if (!synthetic) await checkAdmission(mode, catalog.access, request, ordinaryStart);
      if (closed) {
        const record = (await getDoc(doc(getFirestore(account.app), `users/${account.uid}/analyses/${created.id}`))).data();
        assert.equal(record.ai, undefined, "Closed rollout must not reserve a paid job.");
        closedChecks.push({ format, sourceSha256, sourceRowsVerified: true, browserVerified: false,
          access: catalog.access, paidJobReserved: false, modelCalls: 0 });
        continue;
      }
      if (synthetic) {
        const grant = await journal.grantSyntheticReport(account.uid, account.email, { id: created.id, sha256: sourceSha256, format, locale });
        const { claims } = await getAuth(account.app).currentUser.getIdTokenResult(true);
        assert.deepEqual(claims.incagenSyntheticReport, grant);
        assert.equal(claims.incagenTabularBeta, undefined);
        assert.equal(claims.incagenDeveloper, undefined);
        await checkAdmission("closed", catalog.access, request, ordinaryStart);
        assert.equal((await getDoc(doc(getFirestore(account.app), `users/${account.uid}/analyses/${created.id}`))).data().ai, undefined);
      }
      const start = synthetic ? async () => (await call(account, "checkGemini", { syntheticReportId: created.id })).data
        : () => ordinaryStart(request);
      if (mode === "full" || synthetic) {
        const other = synthetic ? (isolationAccount ??= await createAccount()) : accounts[(accountIndex + 1) % accounts.length];
        await assert.rejects(call(other, "getAnalysisResult", { id: created.id }), { code: "functions/not-found" });
      }
      console.log(JSON.stringify({ phase: "real-model-start", run: index + 1, locale, format, caseId }));
      const recordRef = doc(getFirestore(account.app), `users/${account.uid}/analyses/${created.id}`);
      const runId = randomUUID();
      let job, artifact;
      try {
        const started = await start();
        if (synthetic) assert.deepEqual(started, { id: created.id, status: "completed", reused: false });
        const record = (await getDoc(recordRef)).data();
        job = record?.ai;
        artifact = (await call(account, "getAnalysisResult", { id: created.id })).data;
        checkResult(artifact, record, input, created.id, locale);
        if (synthetic) await assert.rejects(call(isolationAccount, "getAnalysisResult", { id: created.id }), { code: "functions/not-found" });
        if (mode === "full" || synthetic) {
          const cached = await start();
          assert.equal(cached.reused, true);
          assert.equal((await getDoc(recordRef)).data().ai.attempts, 1);
        }
      } catch (error) {
        job ??= await getDoc(recordRef).then(snapshot => snapshot.data()?.ai).catch(() => undefined);
        const reason = error?.details?.analysisFailure;
        const failure = analysisFailures.has(reason) ? reason : error instanceof assert.AssertionError ? "acceptance-validation" : "acceptance-request";
        const validationReason = typeof job?.validationReason === "string" && NARRATIVE_REJECTION_REASONS.has(job.validationReason)
          ? job.validationReason : undefined;
        const validationField = typeof job?.validationField === "string" && NARRATIVE_FIELD_GROUPS.has(job.validationField)
          ? job.validationField : undefined;
        results.push(usageRecord({ runId, gitCommit, caseId, locale, format, sourceSha256, job, passed: false, failure }));
        reports.push({ runId, gitCommit, caseId, format, locale, sourceSha256, status: "failed", failure, ...(validationReason ? { validationReason } : {}), ...(validationField ? { validationField } : {}) });
        writePrivateJson(join(outputDirectory, "runs.json"), results);
        throw error;
      }
      const { reportFile, reportSha256 } = writeVerifiedReportFile(outputDirectory, `${locale}-${format}-result.json`, artifact.result);
      const { humanReviewFile } = writePendingHumanReviewFile(outputDirectory, `human-review-${locale}-${format}.json`, {
        reportId: created.id, reportSha256, sourceSha256, locale, gitCommit,
      });
      results.push(usageRecord({ runId, gitCommit, caseId, locale, format, sourceSha256, reportFile, reportSha256, job, passed: true }));
      reports.push({ runId, gitCommit, caseId, format, locale, sourceSha256, reportId: created.id, reportFile, reportSha256, humanReviewFile, status: "completed" });
      writePrivateJson(join(outputDirectory, "runs.json"), results);
      if (!browserAccounts.has(format)) {
        browserAccounts.set(format, { ...account, sourceSha256, reportLocale: locale,
          aggregateLabel: artifact.result.metrics.find(metric => metric.id === "aggregate").label });
      }
      console.log(JSON.stringify({ phase: "real-model-passed", run: index + 1, locale, aggregate: input.total, durationMs: job.durationMs, tokens: job.usage.totalTokens }));
    }
    if (closed) {
      await checkBrowser(accounts[0], config.url, { closed, outputDirectory });
      for (const check of closedChecks) check.browserVerified = true;
      console.log(JSON.stringify({ phase: "closed-rollout", formats: closedFormats, paidJobReserved: false, modelCalls: 0, status: "passed" }));
    } else {
      for (const [format, account] of browserAccounts) await checkBrowser(account, config.url, { closed, outputDirectory, format });
    }
  } catch (error) { failure = error; }
  finally {
    for (const account of accounts) {
      if (account.uid) try {
        await signInWithEmailAndPassword(getAuth(account.app), account.email, account.password);
        for (const id of account.ids) {
          const deadline = Date.now() + 250000;
          while (true) {
            const record = (await getDoc(doc(getFirestore(account.app), `users/${account.uid}/analyses/${id}`))).data();
            if (record?.ai?.status !== "running" || record.ai.leaseUntil < Date.now()) break;
            if (Date.now() > deadline) throw new Error("Synthetic active job did not settle.");
            await pause(10000);
          }
        }
        await call(account, "deleteAccount", { confirmation: "HESABIMI SİL" });
      } catch { cleanupErrors.push(account.uid); }
      await deleteApp(account.app);
    }
    const accountCount = accounts.filter(account => account.uid).length;
    let cleanupStatus = accountCount > 0 ? "unverified" : "none-created";
    try {
      assert.equal(cleanupErrors.length, 0, "Synthetic cleanup failed; inspect the resource manifest.");
      if (accountCount > 0) {
        await journal.verifyClean(config.firebase);
        cleanupStatus = "verified";
      }
    } catch (error) { failure ??= error; }
    if (!failure && results.length !== (closed ? 0 : cases.length)) failure = new Error("Acceptance case count mismatch.");
    const finalized = finalizeAcceptanceEvidence({ outputDirectory, mode, gitCommit, failure, results, reports, cleanupStatus, closedChecks, synthetic });
    failure = finalized.failure;
    console.log(JSON.stringify({ phase: "cleanup", status: cleanupStatus, accounts: accountCount, evidenceVerified: finalized.verification.verified }));
    console.log(JSON.stringify(finalized.acceptance));
  }
  if (failure) throw failure;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) main(process.argv.slice(2)).catch(error => {
  console.error(JSON.stringify({
    status: "failed",
    code: error?.code || error?.name || "unknown",
    message: error?.preflightReport ? "Sentetik ön kontrol eşliği sağlanamadı." : error?.quota
      ? "Bu sağlayıcı gününde koşunun tamamına yeterli kapasite yok." : error?.code === "provider-backoff"
        ? "Sağlayıcı bekleme süresi dolmadan kabul koşusu başlatılamaz." : "Son aşamayı ve koşuya özel temizlik günlüğünü kontrol edin.",
    ...(error?.preflightReport ? { preflight: error.preflightReport } : {}),
    ...(error?.quota ? { quota: error.quota } : {}),
    ...(error?.code === "provider-backoff" ? { retryAfter: error.retryAfter } : {}),
  }));
  process.exitCode = 1;
});
