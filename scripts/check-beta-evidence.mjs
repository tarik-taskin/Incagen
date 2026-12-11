import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { writePrivateJson } from "./acceptance-resources.mjs";
import { verifyAcceptanceEvidence, verifySyntheticRelease } from "./accept-tabular-cloud.mjs";
import { cloudRequest } from "./closed-backend.mjs";
import { inspectBetaLaunchOperations } from "./check-beta-operations.mjs";
import { draftLaunchDecision, inspectLaunchReadiness } from "./beta-launch-readiness.mjs";
import { summarizeSingleRun, summarizeUsageAcceptance } from "./summarize-usage-acceptance.mjs";
import { DEFAULT_SITE_URL } from "./verify-release.mjs";

const fullCommit = /^[a-f0-9]{40}$/;
// Her vaka için eksik, tutarsız ve gerçekten sıfır ölçümleri birbirinden ayırır.
export function inspectMeasurement(usage) {
  const zero = Object.entries({ pythonMs: usage.calculationMs, modelMs: usage.modelMs, durationMs: usage.totalDurationMs,
    promptTokens: usage.usage?.promptTokens, outputTokens: usage.usage?.outputTokens })
    .filter(([, value]) => value === 0).map(([name]) => name);
  return {
    ready: usage.measurementStatus === "measured" && zero.length === 0,
    missing: usage.unmeasuredFields,
    invalid: usage.measurementErrors,
    zero,
  };
}

// Dosya bütünlüğü, insan kararı ve ölçüm durumunu birleştirir. Yayın veya sağlayıcı işlemi yapmaz.
export function inspectEvidence(directory, expectedCommit) {
  const evidence = verifyAcceptanceEvidence(directory, { expectedCommit });
  const commitMatched = evidence.verified && expectedCommit !== undefined;
  const runs = evidence.runs ?? [];
  const measurementByCase = new Map(runs.map(run => [run.caseId, inspectMeasurement(summarizeSingleRun(run))]));
  const measuredRuns = runs.filter(run => measurementByCase.get(run.caseId).ready);
  const usage = measuredRuns.length > 0 ? summarizeUsageAcceptance(measuredRuns) : null;
  const reviews = evidence.verified ? evidence.reviews.map(review => ({
    ...review,
    usageMeasured: measurementByCase.get(review.caseId)?.ready === true,
    measurement: measurementByCase.get(review.caseId),
  })) : [];
  const blockers = [];
  if (!evidence.verified) blockers.push("invalid-evidence");
  else if (evidence.mode !== "full") blockers.push("full-run-required");
  else {
    if (!commitMatched) blockers.push("expected-commit-required");
    if (reviews.some(review => review.status === "pending")) blockers.push("pending-human-review");
    if (reviews.some(review => review.status === "rejected")) blockers.push("rejected-human-review");
    if (reviews.some(review => !review.usageMeasured)) blockers.push("incomplete-usage-measurements");
  }
  const approvedReviews = reviews.filter(review => review.status === "approved").length;
  const pendingReviews = reviews.filter(review => review.status === "pending").length;
  const rejectedReviews = reviews.filter(review => review.status === "rejected").length;
  const humanGateStatus = !evidence.verified || reviews.length === 0 ? "unavailable"
    : rejectedReviews > 0 ? "rejected"
    : pendingReviews > 0 ? "pending" : "approved";
  return {
    status: evidence.status,
    ...(evidence.stopped ? { stopped: evidence.stopped } : {}),
    mechanicalVerified: evidence.verified,
    mode: evidence.mode ?? evidence.readOnlySummary?.mode ?? null,
    ...(evidence.route ? { route: evidence.route } : {}),
    gitCommit: evidence.gitCommit ?? null,
    acceptanceSha256: evidence.acceptanceSha256 ?? null,
    commitMatched,
    reviews,
    closedChecks: evidence.verified ? evidence.closedChecks : [],
    usage: reviews.length > 0 ? {
      measuredCases: measuredRuns.length,
      totalDurationMs: usage ? { median: usage.medians.totalDurationMs, max: usage.maxima.totalDurationMs } : null,
      totalTokens: usage ? { median: usage.medians.totalTokens, max: usage.maxima.totalTokens } : null,
    } : null,
    gates: {
      mechanical: { status: evidence.verified && commitMatched && evidence.mode === "full" ? "passed" : evidence.verified ? "partial" : "failed", commitMatched },
      humanReview: { status: humanGateStatus, approved: approvedReviews, pending: pendingReviews, rejected: rejectedReviews, total: reviews.length },
      operations: { status: "manual-signoff-required", requiredChecks: ["cloud-monitoring-alerts", "retention-deletion", "cohort-approval"] },
    },
    evidenceReady: blockers.length === 0,
    blockers,
    errors: evidence.errors,
  };
}

// Canlı gözlem yalnız seçilen SHA'nın yerel kanıtı doğrulandıktan sonra okunur ve elle onay şartını kaldırmaz.
export async function inspectCandidateOperations(directory, expectedCommit, readOperations = () => inspectBetaLaunchOperations(cloudRequest(), expectedCommit)) {
  if (typeof expectedCommit !== "string" || !fullCommit.test(expectedCommit)) throw new Error("Canlı gözlem için tam Git SHA gereklidir.");
  const report = inspectEvidence(directory, expectedCommit);
  if (!report.commitMatched) return { ...report, operationRead: "skipped-invalid-evidence" };
  const observation = await readOperations();
  const operationRead = Object.values(observation.checks).some(check => check.status === "unreadable") ? "partial" : "observed";
  return { ...report, operationRead, gates: { ...report.gates, operations: { ...report.gates.operations, observation } } };
}

// Varsayılan durum çıktısı bekleyen kararları gösterir. Sıkı mod yalnız tam kanıtta başarılı olur.
async function checkEvidence(args) {
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      input: { type: "string" },
      output: { type: "string" },
      "expected-commit": { type: "string" },
      "require-ready": { type: "boolean" },
      "live-operations": { type: "boolean" },
      "launch": { type: "boolean" },
      "draft-launch": { type: "boolean" },
    },
  });
  const expectedCommit = values["expected-commit"];
  const outputPath = values.output?.trim();
  const modes = ["live-operations", "launch", "draft-launch"].filter(mode => values[mode]);
  if (new Set(tokens.map(token => token.name)).size !== tokens.length
    || !values.input?.trim() || (values.output !== undefined && !outputPath)
    || (expectedCommit !== undefined && !fullCommit.test(expectedCommit))
    || modes.length > 1 || (modes.length > 0 && !expectedCommit)
    || ((values.launch || values["draft-launch"]) && values["require-ready"])) {
    throw new Error("Kanıt dizini ve isteğe bağlı tam Git commit SHA’sı gereklidir.");
  }

  // Makine kanıtı stdout yanında isteğe bağlı --output yoluna npm başlıkları olmadan salt JSON olarak yazılır.
  const emit = payload => {
    if (outputPath) writePrivateJson(outputPath, payload);
    console.log(JSON.stringify(payload, null, 2));
  };

  const report = values["live-operations"] ? await inspectCandidateOperations(values.input, expectedCommit) : inspectEvidence(values.input, expectedCommit);
  if (values["draft-launch"]) {
    emit(draftLaunchDecision(values.input, report));
    return 0;
  }
  if (values.launch) {
    const launch = await inspectLaunchReadiness(values.input, report, {
      verifyRelease: commit => verifySyntheticRelease({ url: DEFAULT_SITE_URL }, commit),
      readOperations: () => inspectBetaLaunchOperations(cloudRequest(), expectedCommit),
    });
    emit({ ...report, launch });
    return launch.status === "ready" ? 0 : 1;
  }
  emit(report);
  return report.mechanicalVerified && (!values["require-ready"] || report.evidenceReady) && report.operationRead !== "partial" ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await checkEvidence(process.argv.slice(2));
  } catch {
    console.error("Kullanım: node scripts/check-beta-evidence.mjs --input <kanıt-dizini> [--expected-commit <tam-sha>] [--output <json-dosyası>] [--require-ready] [--live-operations]");
    process.exitCode = 1;
  }
}
