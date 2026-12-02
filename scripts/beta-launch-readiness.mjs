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

// Düz karar nesnesine bilinmeyen alanların veya kimlik bilgilerinin eklenmesine izin vermez.
function hasFields(record, keys) {
  return record !== null && typeof record === "object" && !Array.isArray(record)
    && Object.keys(record).length === keys.length && keys.every(key => Object.hasOwn(record, key));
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
    if (!hasFields(value, ["schemaVersion", "project", "gitCommit", "acceptanceSha256", "checks"])
      || value.schemaVersion !== 1 || value.project !== project || value.gitCommit !== evidence.gitCommit
      || value.acceptanceSha256 !== evidence.acceptanceSha256) return invalid;
    // Önceki karar dosyasındaki eski bütçe alanı kalan onayları geçersiz kılmaz.
    if (!hasFields(value.checks, manualChecks) && !hasFields(value.checks, [...manualChecks, "budget-delivery"])) return invalid;

    const blockers = [];
    for (const name of manualChecks) {
      const check = value.checks[name];
      if (!hasFields(check, ["decision", "reference", "decidedAt"])) return invalid;
      if (check.decision === "pending" && check.reference === null && check.decidedAt === null) {
        blockers.push(`${name}-pending`);
        continue;
      }
      const timestamp = typeof check.decidedAt === "string" ? Date.parse(check.decidedAt) : NaN;
      if (!["approved", "blocked"].includes(check.decision)
        || typeof check.reference !== "string" || !referencePattern.test(check.reference)
        || !Number.isFinite(timestamp) || timestamp > now || new Date(timestamp).toISOString() !== check.decidedAt) return invalid;
      if (check.decision === "blocked") blockers.push(`${name}-blocked`);
    }
    return { status: blockers.length ? "incomplete" : "approved", blockers };
  } catch {
    return invalid;
  }
}

// Envanter izleme ve saklama altyapısını kanıtlar. Teslim testi ve kohort kararı ayrı insan kanıtı ister.
function operationBlockers(observation) {
  if (observation?.project !== project || !observation.checks) return ["operations-unreadable"];
  const { monitoringPolicies, monitoringChannels, firestoreTtl, storageLifecycle } = observation.checks;
  const blockers = [];
  if (monitoringPolicies?.status !== "observed" || !Array.isArray(monitoringPolicies.verifiedChecks)
    || !requiredMonitoringChecks.every(check => monitoringPolicies.verifiedChecks.includes(check))
    || monitoringChannels?.status !== "observed" || !(monitoringChannels.enabled >= 1)) blockers.push("monitoring-unverified");
  if (firestoreTtl?.status !== "observed" || !(firestoreTtl.activeFields >= 1)
    || storageLifecycle?.status !== "observed" || !(storageLifecycle.deleteRules >= 1)
    || !Number.isSafeInteger(storageLifecycle.softDeleteSeconds) || storageLifecycle.softDeleteSeconds < 0) blockers.push("retention-unverified");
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
