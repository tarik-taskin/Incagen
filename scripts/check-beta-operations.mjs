import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { cloudRequest, project, region, revisionScope } from "./closed-backend.mjs";

const monitoring = `https://monitoring.googleapis.com/v3/projects/${project}`;
const firestore = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/collectionGroups/-/fields?filter=ttlConfig%3A%2A`;
const storage = `https://storage.googleapis.com/storage/v1/b/${project}.firebasestorage.app`;
const expiryField = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/collectionGroups/analyses/fields/betaExpiresAt`;
const cleanupJob = `https://cloudscheduler.googleapis.com/v1/${revisionScope}/jobs/firebase-schedule-cleanupBetaAnalyses-${region}`;
const cleanupFunction = "cleanupBetaAnalyses";
const monitoringPolicyFiles = {
  "timeout-alert": "ops/monitoring/analysis-timeout-alert.json",
  "model-rejection-alert": "ops/monitoring/model-rejection-alert.json",
  "server-error-alert": "ops/monitoring/functions-5xx-alert.json",
};
export const requiredMonitoringChecks = Object.freeze(Object.keys(monitoringPolicyFiles));

// Yalnız olay türünü ve tetik davranışını karşılaştırır. Cloud tarafından eklenen kaynak adları kabulü etkilemez.
function policyCondition(policy) {
  if (policy?.combiner !== "OR" || !Array.isArray(policy.conditions) || policy.conditions.length !== 1) return null;
  const [condition] = policy.conditions;
  if (condition?.conditionMatchedLog) {
    const { filter, labelExtractors = {} } = condition.conditionMatchedLog;
    const rateLimit = policy.alertStrategy?.notificationRateLimit?.period;
    if (condition.conditionThreshold || typeof filter !== "string" || !filter.trim() || typeof rateLimit !== "string") return null;
    return { logFilter: filter, labelExtractors, rateLimit };
  }
  const threshold = condition?.conditionThreshold;
  if (typeof threshold?.filter !== "string" || !threshold.filter.trim()) return null;
  return { ...threshold, thresholdValue: threshold.thresholdValue ?? 0, duration: threshold.duration ?? "0s" };
}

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

// Saklama kanıtı hem kapalı (tek SHA) hem davetli (--retention-only --invite-beta açık createAnalysis) kipini doğrular.
export async function inspectCoordinatedRetention(request, expectedCommit, { allowOpenCreateCommit } = {}) {
  const [job, field, cleanup, create, remove] = await Promise.all([
    request(cleanupJob), request(expiryField), ...[cleanupFunction, "createAnalysis", "deleteAnalysis"]
      .map(name => request(`https://cloudfunctions.googleapis.com/v2/${revisionScope}/functions/${name}`)),
  ]);
  const retentionCommit = cleanup?.serviceConfig?.environmentVariables?.INCAGEN_BACKEND_RELEASE_SHA ?? null;
  const deleteCommit = remove?.serviceConfig?.environmentVariables?.INCAGEN_BACKEND_RELEASE_SHA ?? null;
  const createCommit = create?.serviceConfig?.environmentVariables?.INCAGEN_BACKEND_RELEASE_SHA ?? null;
  const allActive = [cleanup, create, remove].every(fn => fn?.state === "ACTIVE");
  const retentionMatches = /^[a-f0-9]{40}$/.test(retentionCommit ?? "")
    && (expectedCommit === undefined || retentionCommit === expectedCommit)
    && deleteCommit === retentionCommit;
  const createMatches = allowOpenCreateCommit !== undefined
    ? /^[a-f0-9]{40}$/.test(createCommit ?? "")
      && create?.serviceConfig?.environmentVariables?.INCAGEN_TABULAR_ANALYSIS_ENABLED === "true"
      && (createCommit === allowOpenCreateCommit || createCommit === retentionCommit)
    : createCommit === retentionCommit;
  const versionMatches = allActive && retentionMatches && createMatches;
  const target = job.httpTarget;
  const endpoint = `https://${region}-${project}.cloudfunctions.net/${cleanupFunction}`;
  const schedulerReady = job.state === "ENABLED" && job.schedule === "*/15 * * * *" && job.timeZone === "Etc/UTC"
    && target?.httpMethod === "POST" && [endpoint, cleanup.serviceConfig?.uri].includes(target.uri)
    && typeof target.uri === "string" && target.oidcToken?.serviceAccountEmail === cleanup.serviceConfig?.serviceAccountEmail
    && typeof target.oidcToken?.serviceAccountEmail === "string";
  const indexReady = field.indexConfig?.indexes?.some(index => index.state === "READY"
    && index.queryScope === "COLLECTION_GROUP" && index.fields?.[0]?.fieldPath === "betaExpiresAt" && index.fields[0].order === "ASCENDING") === true;
  const base = { status: versionMatches && schedulerReady && indexReady ? "verified" : "unverified", schedulerReady, indexReady, versionMatches };
  if (allowOpenCreateCommit !== undefined) {
    return { ...base, retentionCommit, createAnalysisCommit: createCommit };
  }
  return base;
}

// Monitoring, Firestore ve Storage sorguları yalnız metadata okur ve birbirinden bağımsız sonuç verir.
export async function inspectBetaOperations(request, { readTemplate = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")) } = {}) {
  const [policies, channels, ttl, bucket] = await Promise.all([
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
      const rules = data.lifecycle === undefined ? [] : data.lifecycle?.rule;
      const seconds = data.softDeletePolicy?.retentionDurationSeconds;
      const parsed = typeof seconds === "string" && /^\d+$/.test(seconds) ? Number(seconds) : seconds;
      const softDeleteSeconds = Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
      if (!Array.isArray(rules) || rules.some(rule => typeof rule?.action?.type !== "string")) {
        return { status: "unreadable", softDeleteSeconds };
      }
      return { status: rules.length ? "observed" : "missing", lifecycleRules: rules.length,
        deleteRules: rules.filter(rule => rule?.action?.type === "Delete").length,
        softDeleteSeconds };
    }),
  ]);
  const enabledChannels = new Set(channels.records?.filter(channel => channel.enabled === true
    && channel.verificationStatus !== "UNVERIFIED" && typeof channel.name === "string").map(channel => channel.name));
  const activePolicies = policies.records?.filter(policy => policy.enabled === true && !policy.validity);
  const routedPolicies = activePolicies?.filter(policy => Array.isArray(policy.notificationChannels)
    && policy.notificationChannels.some(channel => enabledChannels.has(channel)));
  const templates = await observe(() => {
    const records = requiredMonitoringChecks.map(check => {
      const condition = policyCondition(readTemplate(monitoringPolicyFiles[check]));
      assert.ok(condition);
      return { check, condition };
    });
    return { status: "observed", records };
  });
  const verifiedChecks = routedPolicies && templates.records
    ? templates.records.filter(({ condition }) => routedPolicies.some(policy => isDeepStrictEqual(policyCondition(policy), condition))).map(({ check }) => check)
    : null;
  return { schemaVersion: 1, project, observedAt: new Date().toISOString(), releaseApproval: "manual-required", checks: {
    monitoringPolicies: policies.records ? {
      status: policies.records.length ? "observed" : "missing", count: policies.records.length, active: activePolicies.length,
      withEnabledChannel: channels.records ? routedPolicies.length : null, verifiedChecks,
      ...(templates.status === "unreadable" ? { templateStatus: "unreadable" } : {}),
    } : policies,
    monitoringChannels: channels.records ? { status: channels.records.length ? "observed" : "missing", count: channels.records.length, enabled: enabledChannels.size } : channels,
    firestoreTtl: ttl, storageLifecycle: bucket,
  } };
}

// Aynı operasyon envanterine planlanmış silme durumunu ekler. Projede başka TTL kuralları adayın kanıtı sayılmaz.
export async function inspectBetaLaunchOperations(request, expectedCommit) {
  const [inventory, coordinatedRetention] = await Promise.all([
    inspectBetaOperations(request), observe(() => inspectCoordinatedRetention(request, expectedCommit)),
  ]);
  return { ...inventory, checks: { ...inventory.checks, coordinatedRetention } };
}

// Davetli beta açılışı için eksik operasyon kurulum adımlarını salt okunur ve parametreli şablonlarla üretir.
export function buildBetaOperationsSetupPlan() {
  const bucketName = `${project}.firebasestorage.app`;
  const policyFiles = Object.values(monitoringPolicyFiles);
  return {
    schemaVersion: 1,
    project,
    region: "europe-west1",
    bucket: bucketName,
    dryRun: true,
    releaseApproval: "manual-required",
    steps: [
      {
        id: "monitoring-channel",
        title: "Cloud Monitoring bildirim kanalı oluştur",
        placeholders: ["<ALERT_EMAIL>"],
        command: `gcloud beta monitoring channels create --project=${project} --display-name="Incagen Beta Alerts" --type=email --channel-labels=email_address=<ALERT_EMAIL>`,
      },
      {
        id: "monitoring-policies",
        title: "Zaman aşımı, model reddi ve sunucu hatası için uyarı politikalarını oluştur",
        placeholders: ["<NOTIFICATION_CHANNEL_ID>"],
        policyFiles,
        commands: policyFiles.map(file => `gcloud monitoring policies create --project=${project} --notification-channels=<NOTIFICATION_CHANNEL_ID> --policy-from-file=${file}`),
      },
      {
        id: "retention-design",
        title: "Saklama süresini ve rapor kaynaklarını birlikte kaldıran akışı onayla",
        guide: "ops/README.md#2-veri-saklama-ve-temizlik",
      },
      {
        id: "verify-ops",
        title: "Kurulum sonrası canlı salt okunur envanteri doğrula",
        placeholders: [],
        command: "npm run acceptance:ops",
      },
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--plan") {
    console.log(JSON.stringify(buildBetaOperationsSetupPlan(), null, 2));
  } else if (args.length !== 0) {
    console.error("Kullanım: npm run acceptance:ops [-- --plan]");
    process.exitCode = 1;
  } else {
    const result = await inspectBetaLaunchOperations(cloudRequest());
    console.log(JSON.stringify(result, null, 2));
    if (Object.values(result.checks).some(check => check.status === "unreadable")) process.exitCode = 1;
  }
}
