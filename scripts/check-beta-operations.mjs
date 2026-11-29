import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cloudRequest, project, projectNumber } from "./closed-backend.mjs";

const monitoring = `https://monitoring.googleapis.com/v3/projects/${project}`;
const firestore = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/collectionGroups/-/fields?filter=ttlConfig%3A%2A`;
const storage = `https://storage.googleapis.com/storage/v1/b/${project}.firebasestorage.app`;
const projectScopes = new Set([`projects/${project}`, `projects/${projectNumber}`]);
const budgetThresholds = [0.5, 0.9, 1];

// Sayfalar eksiksiz toplanır. Döngü veya kısmi liste boş envanter gibi raporlanmaz.
async function list(request, path, key) {
  const items = [];
  const seen = new Set();
  const endpoint = new URL(path);
  for (let page = 0; page < 20; page += 1) {
    const result = await request(endpoint.href);
    assert.ok(result && typeof result === "object" && !Array.isArray(result));
    const values = Object.hasOwn(result, key) ? result[key] : [];
    assert.ok(Array.isArray(values) && values.every(value => value && typeof value === "object" && !Array.isArray(value)));
    items.push(...values);
    const next = result.nextPageToken;
    if (next === undefined || next === "") return items;
    assert.ok(typeof next === "string" && !seen.has(next));
    seen.add(next);
    endpoint.searchParams.set("pageToken", next);
  }
  throw new Error("inventory-page-limit");
}

// Erişim hatasını eksik ayardan ayırır. GCP yanıt gövdeleri, kaynak adları ve hata ayrıntıları dışarı çıkmaz.
async function observe(read) {
  try { return await read(); }
  catch (error) {
    const http = /^Google Cloud isteği reddedildi \(HTTP (\d{3})\)\.$/.exec(error?.message)?.[1];
    return { status: "unreadable", ...(http ? { httpStatus: Number(http) } : {}) };
  }
}

// Hesap geneli bütçeler, Incagen'a ait izleme eşiklerinin yerine geçmez.
async function inspectBudgets(request) {
  const billing = await request(`https://cloudbilling.googleapis.com/v1/projects/${project}/billingInfo`);
  assert.ok(typeof billing?.billingEnabled === "boolean");
  if (!billing.billingEnabled) return { status: "billing-disabled", billingEnabled: false };
  assert.match(billing.billingAccountName ?? "", /^billingAccounts\/[A-Fa-f0-9-]+$/);
  const budgets = await observe(async () => {
    const entries = await list(request, `https://billingbudgets.googleapis.com/v1/${billing.billingAccountName}/budgets`, "budgets");
    const projectOnly = entries.filter(budget => {
      const filters = budget.budgetFilter;
      return filters?.projects?.length === 1 && projectScopes.has(filters.projects[0]);
    });
    const actualThresholds = budget => new Set((budget.thresholdRules ?? [])
      .filter(rule => rule.spendBasis === undefined || rule.spendBasis === "CURRENT_SPEND" || rule.spendBasis === "BASIS_UNSPECIFIED")
      .map(rule => rule.thresholdPercent));
    const configuredNotifications = budget => {
      const notifications = budget.notificationsRule ?? {};
      return notifications.disableDefaultIamRecipients !== true
        || notifications.enableProjectLevelRecipients === true || (notifications.monitoringNotificationChannels?.length ?? 0) > 0;
    };
    const withRequiredThresholds = projectOnly.filter(budget => {
      const thresholds = actualThresholds(budget);
      return budgetThresholds.every(threshold => thresholds.has(threshold));
    });
    return {
      status: projectOnly.length ? "observed" : "missing",
      projectBudgetCount: projectOnly.length,
      withRequiredThresholds: withRequiredThresholds.length,
      withConfiguredNotifications: projectOnly.filter(configuredNotifications).length,
      withBoth: withRequiredThresholds.filter(configuredNotifications).length,
    };
  });
  return { ...budgets, billingEnabled: true };
}

// Monitoring, Firestore ve Storage sorguları yalnız metadata okur ve birbirinden bağımsız sonuç verir.
export async function inspectBetaOperations(request) {
  const [billing, policies, channels, ttl, bucket] = await Promise.all([
    observe(() => inspectBudgets(request)),
    observe(async () => ({ status: "observed", records: await list(request, `${monitoring}/alertPolicies`, "alertPolicies") })),
    observe(async () => ({ status: "observed", records: await list(request, `${monitoring}/notificationChannels`, "notificationChannels") })),
    observe(async () => {
      const fields = await list(request, firestore, "fields");
      const active = fields.filter(field => field.ttlConfig?.state === "ACTIVE").length;
      return { status: fields.length ? "observed" : "missing", configuredFields: fields.length, activeFields: active };
    }),
    observe(async () => {
      const data = await request(storage);
      assert.equal(data?.name, `${project}.firebasestorage.app`);
      const rules = data.lifecycle?.rule ?? [];
      assert.ok(Array.isArray(rules));
      const seconds = data.softDeletePolicy?.retentionDurationSeconds;
      const parsed = typeof seconds === "string" && /^\d+$/.test(seconds) ? Number(seconds) : seconds;
      return { status: rules.length ? "observed" : "missing", lifecycleRules: rules.length,
        deleteRules: rules.filter(rule => rule?.action?.type === "Delete").length,
        softDeleteSeconds: Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null };
    }),
  ]);
  const enabledChannels = new Set(channels.records?.filter(channel => channel.enabled === true
    && channel.verificationStatus !== "UNVERIFIED" && typeof channel.name === "string").map(channel => channel.name));
  const activePolicies = policies.records?.filter(policy => policy.enabled === true && !policy.validity);
  return { schemaVersion: 1, project, observedAt: new Date().toISOString(), releaseApproval: "manual-required", checks: {
    billing,
    monitoringPolicies: policies.records ? {
      status: policies.records.length ? "observed" : "missing", count: policies.records.length, active: activePolicies.length,
      withEnabledChannel: channels.records ? activePolicies.filter(policy => Array.isArray(policy.notificationChannels)
        && policy.notificationChannels.some(channel => enabledChannels.has(channel))).length : null,
    } : policies,
    monitoringChannels: channels.records ? { status: channels.records.length ? "observed" : "missing", count: channels.records.length, enabled: enabledChannels.size } : channels,
    firestoreTtl: ttl, storageLifecycle: bucket,
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 2) {
    console.error("Kullanım: npm run acceptance:ops");
    process.exitCode = 1;
  } else {
    const result = await inspectBetaOperations(cloudRequest());
    console.log(JSON.stringify(result, null, 2));
    if (Object.values(result.checks).some(check => check.status === "unreadable")) process.exitCode = 1;
  }
}
