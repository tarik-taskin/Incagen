import assert from "node:assert/strict";
import test from "node:test";
import { inspectBetaOperations } from "./check-beta-operations.mjs";
import { project, projectNumber } from "./closed-backend.mjs";

const account = "billingAccounts/AAAAAA-BBBBBB-CCCCCC";
const channel = `projects/${project}/notificationChannels/1`;
const unverifiedChannel = `projects/${project}/notificationChannels/2`;
const thresholds = [0.5, 0.9, 1].map(thresholdPercent => ({ thresholdPercent, spendBasis: "CURRENT_SPEND" }));

// Salt okunur istek adreslerini ve sayfa belirtecini doğrulayan sentetik envanter.
function inventory(overrides = {}) {
  const calls = [];
  return { calls, async request(href, options) {
    assert.equal(options, undefined);
    const url = new URL(href);
    calls.push(url);
    const resource = url.pathname.split("/").at(-1);
    if (Object.hasOwn(overrides, resource)) return overrides[resource](url);
    if (resource === "billingInfo") return { billingEnabled: true, billingAccountName: account };
    if (resource === "budgets") return { budgets: [
      { budgetFilter: { projects: [`projects/${projectNumber}`] }, thresholdRules: thresholds },
      { budgetFilter: { projects: [`projects/${project}`, "projects/other"] }, thresholdRules: thresholds },
      { budgetFilter: { projects: [`projects/${project}`] }, thresholdRules: thresholds.map(rule => ({ ...rule, spendBasis: "FORECASTED_SPEND" })),
        notificationsRule: { disableDefaultIamRecipients: true } },
    ] };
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

test("reports project-scoped budgets, actual thresholds, attached channels and retention without identifiers", async () => {
  const source = inventory();
  const result = await inspectBetaOperations(source.request);
  assert.equal(result.releaseApproval, "manual-required");
  assert.deepEqual(result.checks.billing, { billingEnabled: true, status: "observed", projectBudgetCount: 2, withRequiredThresholds: 1, withConfiguredNotifications: 1, withBoth: 1 });
  assert.deepEqual(result.checks.monitoringPolicies, { status: "observed", count: 3, active: 2, withEnabledChannel: 1 });
  assert.deepEqual(result.checks.monitoringChannels, { status: "observed", count: 2, enabled: 1 });
  assert.deepEqual(result.checks.firestoreTtl, { status: "observed", configuredFields: 2, activeFields: 1 });
  assert.deepEqual(result.checks.storageLifecycle, { status: "observed", lifecycleRules: 2, deleteRules: 1, softDeleteSeconds: 604800 });
  assert.equal(source.calls.filter(url => url.pathname.endsWith("/alertPolicies")).length, 2);
  assert.ok([account, channel, "contact@example.test", "second"].every(value => !JSON.stringify(result).includes(value)));
});

test("isolates denied, missing, empty and partial reads", async () => {
  const source = inventory({
    budgets() { throw new Error("Google Cloud isteği reddedildi (HTTP 403)."); },
    alertPolicies: () => ({ nextPageToken: "same" }),
    notificationChannels: () => ({}),
    fields: () => ({ fields: "invalid" }),
    [`${project}.firebasestorage.app`]: () => ({ name: `${project}.firebasestorage.app`, softDeletePolicy: { retentionDurationSeconds: "0" } }),
  });
  const { checks } = await inspectBetaOperations(source.request);
  assert.deepEqual(checks.billing, { status: "unreadable", httpStatus: 403, billingEnabled: true });
  assert.deepEqual(checks.monitoringPolicies, { status: "unreadable" });
  assert.deepEqual(checks.monitoringChannels, { status: "missing", count: 0, enabled: 0 });
  assert.deepEqual(checks.firestoreTtl, { status: "unreadable" });
  assert.deepEqual(checks.storageLifecycle, { status: "missing", lifecycleRules: 0, deleteRules: 0, softDeleteSeconds: 0 });
});

test("disabled or malformed billing linkage never starts a budget request", async () => {
  for (const billingInfo of [{ billingEnabled: false }, { billingEnabled: true, billingAccountName: "untrusted" }]) {
    const source = inventory({ billingInfo: () => billingInfo });
    const result = await inspectBetaOperations(source.request);
    assert.equal(result.checks.billing.status, billingInfo.billingEnabled ? "unreadable" : "billing-disabled");
    assert.ok(!source.calls.some(url => url.pathname.endsWith("/budgets")));
  }
});
