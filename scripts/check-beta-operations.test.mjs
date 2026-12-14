import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildBetaOperationsSetupPlan, inspectBetaOperations, inspectCoordinatedRetention } from "./check-beta-operations.mjs";
import { project, region } from "./closed-backend.mjs";

const channel = `projects/${project}/notificationChannels/1`;
const unverifiedChannel = `projects/${project}/notificationChannels/2`;

test("verifies coordinated retention only with the scheduled target, ready field and same release", async () => {
  const commit = "a".repeat(40);
  const identity = "scheduler@example.test";
  const uri = "https://cleanup-synthetic.run.app";
  const fixtures = {
    [`firebase-schedule-cleanupBetaAnalyses-${region}`]: {
      state: "ENABLED", schedule: "*/15 * * * *", timeZone: "Etc/UTC",
      httpTarget: { httpMethod: "POST", uri, oidcToken: { serviceAccountEmail: identity } },
    },
    betaExpiresAt: { indexConfig: { indexes: [{ state: "READY", queryScope: "COLLECTION_GROUP", fields: [{ fieldPath: "betaExpiresAt", order: "ASCENDING" }] }] } },
  };
  const service = { state: "ACTIVE", serviceConfig: { uri, serviceAccountEmail: identity, environmentVariables: { INCAGEN_BACKEND_RELEASE_SHA: commit } } };
  const read = overrides => url => {
    const name = new URL(url).pathname.split("/").at(-1);
    return (overrides[name] ?? fixtures[name]) ?? service;
  };
  assert.deepEqual(await inspectCoordinatedRetention(read({}), commit), {
    status: "verified", schedulerReady: true, indexReady: true, versionMatches: true,
  });
  assert.equal((await inspectCoordinatedRetention(read({}), "b".repeat(40))).versionMatches, false);
  assert.equal((await inspectCoordinatedRetention(read({ betaExpiresAt: {} }), commit)).indexReady, false);
  const [job] = Object.keys(fixtures);
  assert.equal((await inspectCoordinatedRetention(read({ [job]: { ...fixtures[job], state: "PAUSED" } }), commit)).schedulerReady, false);

  // Davetli saklama bakımında createAnalysis önceki açık davetli SHA'da kalırken deleteAnalysis ve cleanupBetaAnalyses yeni SHA'ya geçebilir.
  const openCommit = "c".repeat(40);
  const openCreate = {
    state: "ACTIVE",
    serviceConfig: { uri, serviceAccountEmail: identity, environmentVariables: { INCAGEN_BACKEND_RELEASE_SHA: openCommit, INCAGEN_TABULAR_ANALYSIS_ENABLED: "true" } },
  };
  const inviteRetention = await inspectCoordinatedRetention(read({ createAnalysis: openCreate }), commit, { allowOpenCreateCommit: openCommit });
  assert.deepEqual(inviteRetention, {
    status: "verified",
    schedulerReady: true,
    indexReady: true,
    versionMatches: true,
    retentionCommit: commit,
    createAnalysisCommit: openCommit,
  });
  assert.equal((await inspectCoordinatedRetention(read({ createAnalysis: { ...openCreate, serviceConfig: { ...openCreate.serviceConfig, environmentVariables: { INCAGEN_BACKEND_RELEASE_SHA: openCommit, INCAGEN_TABULAR_ANALYSIS_ENABLED: "false" } } } }), commit, { allowOpenCreateCommit: openCommit })).versionMatches, false);
});

// Salt okunur istek adreslerini ve sayfa belirtecini doğrulayan sentetik envanter.
function inventory(overrides = {}) {
  const calls = [];
  return { calls, async request(href, options) {
    assert.equal(options, undefined);
    const url = new URL(href);
    calls.push(url);
    const resource = url.pathname.split("/").at(-1);
    if (Object.hasOwn(overrides, resource)) return overrides[resource](url);
    if (resource === "alertPolicies") return url.searchParams.has("pageToken")
      ? { alertPolicies: [{ enabled: true, notificationChannels: [unverifiedChannel] }, { enabled: false, notificationChannels: [channel] }] }
      : { alertPolicies: [{ enabled: true, notificationChannels: [channel] }], nextPageToken: "second" };
    if (resource === "notificationChannels") return { notificationChannels: [
      { name: channel, enabled: true, verificationStatus: "VERIFIED", labels: { email_address: "contact@example.test" } },
      { name: unverifiedChannel, enabled: true, verificationStatus: "UNVERIFIED" },
    ] };
    if (resource === "fields") {
      assert.equal(url.searchParams.get("filter"), "ttlConfig:*");
      return { fields: [{ ttlConfig: { state: "ACTIVE" } }, { ttlConfig: { state: "CREATING" } }] };
    }
    assert.equal(resource, `${project}.firebasestorage.app`);
    return { name: resource, lifecycle: { rule: [{ action: { type: "Delete" } }, { action: { type: "SetStorageClass" } }] }, softDeletePolicy: { retentionDurationSeconds: "604800" } };
  } };
}

test("reports project monitoring and retention without billing requests or identifiers", async () => {
  const source = inventory();
  const result = await inspectBetaOperations(source.request);
  assert.equal(result.releaseApproval, "manual-required");
  assert.equal(Object.hasOwn(result.checks, "billing"), false);
  assert.deepEqual(result.checks.monitoringPolicies, { status: "observed", count: 3, active: 2, withEnabledChannel: 1, verifiedChecks: [] });
  assert.deepEqual(result.checks.monitoringChannels, { status: "observed", count: 2, enabled: 1 });
  assert.deepEqual(result.checks.firestoreTtl, { status: "observed", configuredFields: 2, activeFields: 1 });
  assert.deepEqual(result.checks.storageLifecycle, { status: "observed", lifecycleRules: 2, deleteRules: 1, softDeleteSeconds: 604800 });
  assert.equal(source.calls.filter(url => url.pathname.endsWith("/alertPolicies")).length, 2);
  assert.deepEqual([...new Set(source.calls.map(url => url.hostname))].sort(), [
    "firestore.googleapis.com", "monitoring.googleapis.com", "storage.googleapis.com",
  ]);
  assert.ok([channel, "contact@example.test", "second"].every(value => !JSON.stringify(result).includes(value)));
});

test("isolates denied, missing, empty and partial reads", async () => {
  const source = inventory({
    alertPolicies: () => ({ nextPageToken: "same" }),
    notificationChannels: () => ({}),
    fields() { throw new Error("Google Cloud isteği reddedildi (HTTP 403)."); },
    [`${project}.firebasestorage.app`]: () => ({ name: `${project}.firebasestorage.app`, softDeletePolicy: { retentionDurationSeconds: "0" } }),
  });
  const { checks } = await inspectBetaOperations(source.request);
  assert.deepEqual(checks.monitoringPolicies, { status: "unreadable" });
  assert.deepEqual(checks.monitoringChannels, { status: "missing", count: 0, enabled: 0 });
  assert.deepEqual(checks.firestoreTtl, { status: "unreadable", httpStatus: 403 });
  assert.deepEqual(checks.storageLifecycle, { status: "missing", lifecycleRules: 0, deleteRules: 0, softDeleteSeconds: 0 });
});

test("builds a read-only parameterized setup plan and validates ops templates and security headers", () => {
  const plan = buildBetaOperationsSetupPlan();
  assert.equal(plan.dryRun, true);
  assert.equal(plan.project, project);
  assert.equal(plan.region, "europe-west1");
  assert.equal(plan.releaseApproval, "manual-required");
  assert.deepEqual(
    plan.steps.map(step => step.id),
    ["monitoring-channel", "monitoring-policies", "retention-design", "verify-ops"],
  );
  const serialized = JSON.stringify(plan);
  assert.ok(serialized.includes("<ALERT_EMAIL>"));
  assert.doesNotMatch(serialized, /--enable-ttl|--lifecycle-file/);
  assert.ok(serialized.includes("npm run acceptance:ops"));

  const policyStep = plan.steps.find(step => step.id === "monitoring-policies");
  assert.equal(policyStep.policyFiles.length, 3);
  for (const file of policyStep.policyFiles) {
    const policy = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(policy.enabled, true);
    assert.equal(policy.combiner, "OR");
    assert.ok(Array.isArray(policy.conditions) && policy.conditions.length === 1);
    const condition = policy.conditions[0];
    assert.match((condition.conditionThreshold ?? condition.conditionMatchedLog).filter, /europe-west1/);
    if (condition.conditionMatchedLog) assert.ok(policy.alertStrategy.notificationRateLimit.period);
  }

  const netlifyConfig = readFileSync("netlify.toml", "utf8");
  for (const header of ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy", "Strict-Transport-Security", "Cross-Origin-Opener-Policy"]) {
    assert.ok(netlifyConfig.includes(header), `Eksik Netlify güvenlik başlığı: ${header}`);
  }
});

test("verifies distinct enabled timeout, rejection and 5xx policies routed to a usable channel", async () => {
  const files = buildBetaOperationsSetupPlan().steps.find(step => step.id === "monitoring-policies").policyFiles;
  const policies = files.map(file => ({ ...JSON.parse(readFileSync(file, "utf8")), notificationChannels: [channel] }));
  const readPolicies = async records => (await inspectBetaOperations(inventory({ alertPolicies: () => ({ alertPolicies: records }) }).request)).checks.monitoringPolicies;
  assert.deepEqual((await readPolicies(policies)).verifiedChecks, ["timeout-alert", "model-rejection-alert", "server-error-alert"]);

  const doubledTimeout = await readPolicies([
    policies[0],
    { ...policies[0], displayName: policies[1].displayName },
    { ...policies[1], notificationChannels: [unverifiedChannel] },
    { ...policies[2], conditions: [{ conditionThreshold: { ...policies[2].conditions[0].conditionThreshold, thresholdValue: 100 } }] },
  ]);
  assert.equal(doubledTimeout.withEnabledChannel, 3);
  assert.deepEqual(doubledTimeout.verifiedChecks, ["timeout-alert"]);
});

test("keeps independently readable retention data when policy templates or lifecycle metadata fail", async () => {
  const bucket = `${project}.firebasestorage.app`;
  const source = inventory({ [bucket]: () => ({ name: bucket, lifecycle: { rule: false }, softDeletePolicy: { retentionDurationSeconds: "604800" } }) });
  const { checks } = await inspectBetaOperations(source.request, { readTemplate: () => ({ combiner: "OR", conditions: [{}] }) });
  assert.deepEqual(checks.storageLifecycle, { status: "unreadable", softDeleteSeconds: 604800 });
  assert.equal(checks.monitoringPolicies.templateStatus, "unreadable");
  assert.equal(checks.monitoringPolicies.verifiedChecks, null);
  assert.equal(checks.monitoringPolicies.withEnabledChannel, 1);
  assert.equal(checks.firestoreTtl.activeFields, 1);
});
