import assert from "node:assert/strict";
import { closeSync, lstatSync, openSync, unlinkSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  createHumanReviewRecord, readEvidenceJson, validateHumanReviewDecision, verifyAcceptanceEvidence,
} from "./accept-tabular-cloud.mjs";
import { writePrivateJson } from "./acceptance-resources.mjs";

const commitSha = /^[a-f0-9]{40}$/;
const decisionFields = ["criteria", "decision", "reportSha256", "reviewedAt", "reviewerNote"];

// Alan doğrulaması, geçersiz girdinin içeriğini hata çıktısına taşımaz.
function hasExactFields(value, fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

// Yalnız insanın sağladığı nihai kararı, doğrulanmış rapora ve revizyona bağlı olarak kaydeder.
export function recordBetaReview({ input, expectedCommit, caseId, decisionPath }) {
  assert.ok(typeof expectedCommit === "string" && commitSha.test(expectedCommit) && typeof caseId === "string" && caseId.trim().length,
    "Tam Git SHA ve vaka kimliği gereklidir.");
  const root = resolve(input);
  assert.ok(lstatSync(root).isDirectory(), "Kabul kanıt dizini normal bir dizin olmalıdır.");
  const draft = resolve(decisionPath);
  const decision = readEvidenceJson(dirname(draft), basename(draft), "İnceleme girdisi").value;
  assert.ok(hasExactFields(decision, decisionFields), "İnceleme girdisinin alanları geçersiz.");
  assert.ok(["approved", "rejected"].includes(decision.decision), "Yalnız insanın tamamladığı karar kaydedilebilir.");

  const lock = join(root, ".human-review.lock");
  let descriptor;
  try {
    descriptor = openSync(lock, "wx", 0o600);
  } catch (error) {
    if (error?.code === "EEXIST") throw new Error("Bu koşuya başka bir inceleme yazılıyor.");
    throw error;
  }
  try {
    const evidence = verifyAcceptanceEvidence(root, { expectedCommit });
    assert.ok(evidence.verified, "Koşu kanıtı beklenen revizyon için doğrulanamadı.");
    const entry = evidence.verifiedReports.find(item => item.caseId === caseId);
    const review = evidence.reviews.find(item => item.caseId === caseId);
    assert.ok(entry && review?.status === "pending", "Vaka bulunamadı veya karar zaten kaydedilmiş.");
    assert.ok(decision.reportSha256 === entry.reportSha256, "İnceleme girdisi farklı bir rapora ait.");
    const pending = createHumanReviewRecord(entry);
    assert.ok(hasExactFields(decision.criteria, Object.keys(pending.criteria)), "İnceleme ölçütleri eksik veya geçersiz.");
    const record = { ...pending, ...decision };
    const validation = validateHumanReviewDecision(record, entry);
    assert.ok(validation.valid, validation.reason);
    writePrivateJson(join(root, entry.humanReviewFile), record);
    return { caseId, status: validation.status, gitCommit: evidence.gitCommit, humanReviewFile: entry.humanReviewFile };
  } finally {
    closeSync(descriptor);
    unlinkSync(lock);
  }
}

// Doğrulanmış kanıt dizini dışında yeni kayıt veya herhangi bir bulut çağrısı başlatmaz.
function main(args) {
  const { values, tokens } = parseArgs({ args, tokens: true, options: {
    input: { type: "string" },
    "expected-commit": { type: "string" },
    case: { type: "string" },
    "decision-file": { type: "string" },
  } });
  assert.ok(tokens.length === 4 && new Set(tokens.map(token => token.name)).size === 4
    && Object.values(values).every(value => value?.trim()),
  "Kullanım: npm run acceptance:review -- --input <kanıt> --expected-commit <tam-sha> --case <vaka> --decision-file <json>");
  return recordBetaReview({
    input: values.input, expectedCommit: values["expected-commit"], caseId: values.case, decisionPath: values["decision-file"],
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(main(process.argv.slice(2)))); }
  catch (error) {
    console.error(JSON.stringify({ status: "failed",
      reason: error?.code && error.code !== "ERR_ASSERTION" ? "İnceleme dosyası okunamadı veya yazılamadı." : error?.message }));
    process.exitCode = 1;
  }
}
