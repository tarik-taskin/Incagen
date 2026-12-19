import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { readEvidenceJson } from "./accept-tabular-cloud.mjs";
import { writePrivateJson } from "./acceptance-resources.mjs";
import { project } from "./closed-backend.mjs";
import { requiredMonitoringChecks } from "./check-beta-operations.mjs";

const fileName = "beta-launch-decision.json";
const manualChecks = [
  "timeout-alert", "model-rejection-alert", "server-error-alert",
  "retention-deletion", "cohort-approval", "rollback-rehearsal",
];
const referencePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const commitShaPattern = /^[a-f0-9]{40}$/;
const digestSha256Pattern = /^[a-f0-9]{64}$/;

// Düz karar nesnesine bilinmeyen alanların veya kimlik bilgilerinin eklenmesine izin vermez.
function hasFields(record, keys) {
  return record !== null && typeof record === "object" && !Array.isArray(record)
    && Object.keys(record).length === keys.length && keys.every(key => Object.hasOwn(record, key));
}

// Resmî beta açılış kararının tek kanonik doğrulayıcısı; tam SHA, acceptanceSha256 ve altı insan onayını doğrular.
export function validateCanonicalLaunchDecision(
  value,
  { expectedCommit, expectedAcceptanceSha256, now = Date.now(), allowPending = false } = {},
) {
  if (!hasFields(value, ["schemaVersion", "project", "gitCommit", "acceptanceSha256", "checks"])) {
    throw new Error("Davetli açılış kararı şeması geçersiz.");
  }
  if (value.schemaVersion !== 1 || value.project !== project) {
    throw new Error("Davetli açılış kararındaki proje kimliği veya sürüm eşleşmiyor.");
  }
  if (typeof value.gitCommit !== "string" || !commitShaPattern.test(value.gitCommit)) {
    throw new Error("Davetli açılış kararında 40 karakterlik gitCommit SHA eksik.");
  }
  if (expectedCommit && value.gitCommit !== expectedCommit) {
    throw new Error("Davetli açılış kararındaki gitCommit güncel aday ile eşleşmiyor.");
  }
  if (typeof value.acceptanceSha256 !== "string" || !digestSha256Pattern.test(value.acceptanceSha256)) {
    throw new Error("Davetli açılış kararında geçerli acceptanceSha256 özeti eksik.");
  }
  if (expectedAcceptanceSha256 && value.acceptanceSha256 !== expectedAcceptanceSha256) {
    throw new Error("Davetli açılış kararındaki acceptanceSha256 tam kabul kanıtıyla eşleşmiyor.");
  }
  // Önceki karar dosyasındaki eski bütçe alanı kalan onayları geçersiz kılmaz.
  if (!hasFields(value.checks, manualChecks) && !hasFields(value.checks, [...manualChecks, "budget-delivery"])) {
    throw new Error("Davetli açılış kararındaki checks alanları geçersiz.");
  }

  const blockers = [];
  const approvedChecks = [];
  for (const name of manualChecks) {
    const check = value.checks[name];
    if (!hasFields(check, ["decision", "reference", "decidedAt"])) {
      throw new Error(`Davetli açılış kararındaki ${name} kaydı geçersiz.`);
    }
    if (check.decision === "pending" && check.reference === null && check.decidedAt === null) {
      blockers.push(`${name}-pending`);
      continue;
    }
    const timestamp = typeof check.decidedAt === "string" ? Date.parse(check.decidedAt) : NaN;
    if (!["approved", "blocked"].includes(check.decision)
      || typeof check.reference !== "string" || !referencePattern.test(check.reference)
      || !Number.isFinite(timestamp) || timestamp > now || new Date(timestamp).toISOString() !== check.decidedAt) {
      throw new Error(`Davetli açılış kararındaki ${name} onayı geçersiz veya gelecekte.`);
    }
    if (check.decision === "blocked") {
      blockers.push(`${name}-blocked`);
    } else {
      approvedChecks.push({ name, reference: check.reference, decidedAt: check.decidedAt });
    }
  }

  if (!allowPending && blockers.length > 0) {
    throw new Error(`Davetli açılış için tüm insan kararları onaylı olmalıdır (${blockers.join(", ")}).`);
  }

  return {
    kind: "approved-decision",
    schemaVersion: 1,
    project: value.project,
    commit: value.gitCommit,
    gitCommit: value.gitCommit,
    acceptanceSha256: value.acceptanceSha256,
    decision: blockers.length === 0 ? "approve" : "incomplete",
    status: blockers.length === 0 ? "approved" : "incomplete",
    blockers,
    checks: approvedChecks,
  };
}

// Açık operasyon kararlarını tam bir mekanik kabul koşusuna bağlar.
export function draftLaunchDecision(directory, evidence) {
  if (!evidence.commitMatched || evidence.mode !== "full") throw new Error("Açılış taslağı için aynı SHA’da tam kabul kanıtı gerekli.");
  const draft = { schemaVersion: 1, project, gitCommit: evidence.gitCommit, acceptanceSha256: evidence.acceptanceSha256,
    checks: Object.fromEntries(manualChecks.map(key => [key, { decision: "pending", reference: null, decidedAt: null }])) };
  writePrivateJson(join(resolve(directory), fileName), draft, { createOnly: true });
  return { status: "pending", fileName, gitCommit: evidence.gitCommit, checks: manualChecks };
}

// Karar yalnız aynı proje, aynı tam SHA ve aynı manifest baytları için geçerlidir.
function inspectLaunchDecision(directory, evidence, now) {
  const pending = { status: "missing", blockers: ["launch-decision-missing"] };
  const invalid = { status: "invalid", blockers: ["launch-decision-invalid"] };
  try {
    const root = resolve(directory);
    if (!existsSync(join(root, fileName))) return pending;
    const { value } = readEvidenceJson(root, fileName, fileName);
    const validated = validateCanonicalLaunchDecision(value, {
      expectedCommit: evidence.gitCommit,
      expectedAcceptanceSha256: evidence.acceptanceSha256,
      now,
      allowPending: true,
    });
    return { status: validated.status, blockers: validated.blockers };
  } catch {
    return invalid;
  }
}

// Envanter izleme ve saklama altyapısını kanıtlar. Teslim testi ve kohort kararı ayrı insan kanıtı ister.
function operationBlockers(observation) {
  if (observation?.project !== project || !observation.checks) return ["operations-unreadable"];
  const { monitoringPolicies, monitoringChannels, coordinatedRetention, storageLifecycle } = observation.checks;
  const blockers = [];
  if (monitoringPolicies?.status !== "observed" || !Array.isArray(monitoringPolicies.verifiedChecks)
    || !requiredMonitoringChecks.every(check => monitoringPolicies.verifiedChecks.includes(check))
    || monitoringChannels?.status !== "observed" || !(monitoringChannels.enabled >= 1)) blockers.push("monitoring-unverified");
  if (coordinatedRetention?.status !== "verified"
    || !Number.isSafeInteger(storageLifecycle?.softDeleteSeconds) || storageLifecycle.softDeleteSeconds < 0) blockers.push("retention-unverified");
  return blockers;
}

// Geçerli bir aday için bağımsız kanıtları okur ve hiçbir yayın, erişim veya sağlayıcı işlemi başlatmaz.
export async function inspectLaunchReadiness(directory, evidence, { verifyRelease, readOperations, now = Date.now() }) {
  if (!evidence.commitMatched) {
    return { status: "blocked", release: "skipped", operations: "skipped", decision: "skipped", blockers: evidence.blockers };
  }
  const [release, operations] = await Promise.allSettled([
    Promise.resolve().then(() => verifyRelease(evidence.gitCommit)),
    Promise.resolve().then(() => readOperations()),
  ]);
  const releaseOk = release.status === "fulfilled" && release.value?.status === "ready" && release.value.gitCommit === evidence.gitCommit;
  const operationIssues = operationBlockers(operations.status === "fulfilled" ? operations.value : null);
  const decision = inspectLaunchDecision(directory, evidence, now);
  const blockers = [...evidence.blockers, ...(releaseOk ? [] : ["closed-release-unverified"]), ...operationIssues, ...decision.blockers];
  return {
    status: blockers.length ? "blocked" : "ready",
    release: releaseOk ? "verified" : "unverified",
    operations: operationIssues.length ? "unverified" : "observed",
    decision: decision.status,
    blockers,
  };
}
