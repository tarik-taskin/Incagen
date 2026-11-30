import assert from "node:assert/strict";
import { closeSync, lstatSync, openSync, unlinkSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  createHumanReviewRecord, readEvidenceJson, validateHumanReviewDecision, verifyAcceptanceEvidence,
} from "./accept-tabular-cloud.mjs";
import { writePrivateJson } from "./acceptance-resources.mjs";
import { inspectMeasurement } from "./check-beta-evidence.mjs";
import { summarizeSingleRun } from "./summarize-usage-acceptance.mjs";

const commitSha = /^[a-f0-9]{40}$/;
const decisionFields = ["criteria", "decision", "reportSha256", "reviewedAt", "reviewerNote"];

// Alan doğrulaması, geçersiz girdinin içeriğini hata çıktısına taşımaz.
function hasExactFields(value, fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

// İnceleme işlemleri yalnız beklenen revizyona ait doğrulanmış kanıtı kullanır.
function requireReviewEvidence(root, expectedCommit) {
  assert.ok(typeof expectedCommit === "string" && commitSha.test(expectedCommit), "Tam Git SHA gereklidir.");
  const evidence = verifyAcceptanceEvidence(root, { expectedCommit });
  assert.ok(evidence.verified, "Koşu kanıtı beklenen revizyon için doğrulanamadı.");
  return evidence;
}

// Tek rapor işlemleri bekleyen vaka ile sınırlıdır.
function requireReviewCase(root, expectedCommit, caseId) {
  const evidence = requireReviewEvidence(root, expectedCommit);
  const entry = evidence.verifiedReports.find(item => item.caseId === caseId);
  const review = evidence.reviews.find(item => item.caseId === caseId);
  assert.ok(entry && review?.status === "pending", "Vaka bulunamadı veya karar zaten kaydedilmiş.");
  return { evidence, entry, pending: createHumanReviewRecord(entry) };
}

// Taslak ve karar işlemleri bekleyen vakayı aynı yerel kilit altında okur.
function withReviewLock(input, write) {
  const root = resolve(input);
  assert.ok(lstatSync(root).isDirectory(), "Kabul kanıt dizini normal bir dizin olmalıdır.");
  const lock = join(root, ".human-review.lock");
  let descriptor;
  try { descriptor = openSync(lock, "wx", 0o600); }
  catch (error) {
    if (error?.code === "EEXIST") throw new Error("Bu koşuya başka bir inceleme yazılıyor.");
    throw error;
  }
  try { return write(root); }
  finally { closeSync(descriptor); unlinkSync(lock); }
}

// Özel dosyaya önceden işaretlenmiş karar veya ölçüt yazmadan bir inceleme taslağı çıkarır.
function writeDraft(root, evidence, entry, allowExisting = false) {
  const decisionFile = `${entry.humanReviewFile.slice(0, -5)}.draft.json`;
  const pending = createHumanReviewRecord(entry);
  const draft = Object.fromEntries(decisionFields.map(field => [field, pending[field]]));
  const usage = summarizeSingleRun(evidence.runs.find(run => run.caseId === entry.caseId));
  const measurement = inspectMeasurement(usage);
  let status = "pending";
  try { writePrivateJson(join(root, decisionFile), draft, { createOnly: true }); }
  catch (error) {
    if (error?.code !== "EEXIST") throw error;
    if (!allowExisting) throw new Error("Bu vaka için zaten bir inceleme taslağı var.");
    try {
      const { value } = readEvidenceJson(root, decisionFile, "Mevcut inceleme taslağı");
      status = hasExactFields(value, decisionFields) && value.reportSha256 === entry.reportSha256
        ? "existing" : "conflict";
    } catch {
      status = "conflict";
    }
  }
  return { caseId: entry.caseId, locale: entry.locale, format: entry.format, gitCommit: evidence.gitCommit,
    reportFile: entry.reportFile, decisionFile, status, measurementStatus: usage.measurementStatus,
    measurement: measurement.ready
      ? { calculationMs: usage.calculationMs, modelMs: usage.modelMs, totalDurationMs: usage.totalDurationMs, totalTokens: usage.usage.totalTokens }
      : null };
}

// Tek raporun incelemesini hazırlamak için eski komut davranışını korur.
export function draftBetaReview({ input, expectedCommit, caseId }) {
  return withReviewLock(input, root => {
    const { evidence, entry } = requireReviewCase(root, expectedCommit, caseId);
    return writeDraft(root, evidence, entry);
  });
}

// Aynı kilit altında bütün bekleyen vakaları hazırlar ve mevcut karar ve taslakları korur.
export function draftAllBetaReviews({ input, expectedCommit }) {
  return withReviewLock(input, root => {
    const evidence = requireReviewEvidence(root, expectedCommit);
    assert.equal(evidence.mode, "full", "Toplu taslak için altı vakalı tam kabul gerekli.");
    const reviews = evidence.verifiedReports.map(entry => {
      const review = evidence.reviews.find(item => item.caseId === entry.caseId);
      return review.status === "pending" ? writeDraft(root, evidence, entry, true) : review;
    });
    return { gitCommit: evidence.gitCommit, status: reviews.some(review => review.status === "conflict") ? "conflict" : "prepared", reviews };
  });
}

// Yalnız insanın sağladığı nihai kararı, doğrulanmış rapora ve revizyona bağlı olarak kaydeder.
export function recordBetaReview({ input, expectedCommit, caseId, decisionPath }) {
  const draft = resolve(decisionPath);
  const decision = readEvidenceJson(dirname(draft), basename(draft), "İnceleme girdisi").value;
  assert.ok(hasExactFields(decision, decisionFields), "İnceleme girdisinin alanları geçersiz.");
  assert.ok(["approved", "rejected"].includes(decision.decision), "Yalnız insanın tamamladığı karar kaydedilebilir.");

  return withReviewLock(input, root => {
    const { evidence, entry, pending } = requireReviewCase(root, expectedCommit, caseId);
    assert.ok(decision.reportSha256 === entry.reportSha256, "İnceleme girdisi farklı bir rapora ait.");
    assert.ok(hasExactFields(decision.criteria, Object.keys(pending.criteria)), "İnceleme ölçütleri eksik veya geçersiz.");
    const record = { ...pending, ...decision };
    const validation = validateHumanReviewDecision(record, entry);
    assert.ok(validation.valid, validation.reason);
    writePrivateJson(join(root, entry.humanReviewFile), record);
    return { caseId, status: validation.status, gitCommit: evidence.gitCommit, humanReviewFile: entry.humanReviewFile };
  });
}

// Doğrulanmış kanıt dizini dışında yeni kayıt veya herhangi bir bulut çağrısı başlatmaz.
function main(args) {
  const { values, tokens } = parseArgs({ args, tokens: true, options: {
    input: { type: "string" },
    "expected-commit": { type: "string" },
    case: { type: "string" },
    "decision-file": { type: "string" },
    draft: { type: "boolean" },
    "draft-all": { type: "boolean" },
  } });
  if (values["draft-all"]) {
    assert.ok(tokens.length === 3 && new Set(tokens.map(token => token.name)).size === 3
      && values.input?.trim() && values["expected-commit"]?.trim(),
    "Toplu taslak için yalnız --input, --expected-commit ve --draft-all kullanılır.");
    return draftAllBetaReviews({ input: values.input, expectedCommit: values["expected-commit"] });
  }
  assert.ok(tokens.length === 4 && new Set(tokens.map(token => token.name)).size === 4
    && [values.input, values["expected-commit"], values.case].every(value => value?.trim())
    && (values.draft === true || values["decision-file"]?.trim()),
  "Kullanım: npm run acceptance:review -- --input <kanıt> --expected-commit <tam-sha> --case <vaka> [--draft | --decision-file <json>]");
  const request = { input: values.input, expectedCommit: values["expected-commit"], caseId: values.case };
  return values.draft ? draftBetaReview(request) : recordBetaReview({ ...request, decisionPath: values["decision-file"] });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = main(process.argv.slice(2));
    console.log(JSON.stringify(result));
    if (result.status === "conflict") process.exitCode = 1;
  }
  catch (error) {
    console.error(JSON.stringify({ status: "failed",
      reason: error?.code && error.code !== "ERR_ASSERTION" ? "İnceleme dosyası okunamadı veya yazılamadı." : error?.message }));
    process.exitCode = 1;
  }
}
