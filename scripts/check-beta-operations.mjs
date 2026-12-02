import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cloudRequest, project } from "./closed-backend.mjs";

const monitoring = `https://monitoring.googleapis.com/v3/projects/${project}`;
const firestore = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/collectionGroups/-/fields?filter=ttlConfig%3A%2A`;
const storage = `https://storage.googleapis.com/storage/v1/b/${project}.firebasestorage.app`;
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

// Monitoring, Firestore ve Storage sorguları yalnız metadata okur ve birbirinden bağımsız sonuç verir.
export async function inspectBetaOperations(request) {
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
    monitoringPolicies: policies.records ? {
      status: policies.records.length ? "observed" : "missing", count: policies.records.length, active: activePolicies.length,
      withEnabledChannel: channels.records ? activePolicies.filter(policy => Array.isArray(policy.notificationChannels)
        && policy.notificationChannels.some(channel => enabledChannels.has(channel))).length : null,
    } : policies,
    monitoringChannels: channels.records ? { status: channels.records.length ? "observed" : "missing", count: channels.records.length, enabled: enabledChannels.size } : channels,
    firestoreTtl: ttl, storageLifecycle: bucket,
  } };
}

// Davetli beta açılışı için eksik operasyon kurulum adımlarını salt okunur ve parametreli şablonlarla üretir.
export function buildBetaOperationsSetupPlan() {
  const bucketName = `${project}.firebasestorage.app`;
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
        title: "3 zorunlu uyarı politikasını oluştur (Functions 5xx, gecikme, Cloud Run hata)",
        placeholders: ["<NOTIFICATION_CHANNEL_ID>"],
        policyFiles: [
          "ops/monitoring/functions-5xx-alert.json",
          "ops/monitoring/functions-latency-alert.json",
          "ops/monitoring/python-worker-alert.json",
        ],
        commands: [
          `gcloud alpha monitoring policies create --project=${project} --notification-channels=<NOTIFICATION_CHANNEL_ID> --policy-from-file=ops/monitoring/functions-5xx-alert.json`,
          `gcloud alpha monitoring policies create --project=${project} --notification-channels=<NOTIFICATION_CHANNEL_ID> --policy-from-file=ops/monitoring/functions-latency-alert.json`,
          `gcloud alpha monitoring policies create --project=${project} --notification-channels=<NOTIFICATION_CHANNEL_ID> --policy-from-file=ops/monitoring/python-worker-alert.json`,
        ],
      },
      {
        id: "firestore-ttl",
        title: "Firestore TTL saklama alanını etkinleştir",
        placeholders: ["<COLLECTION_GROUP>", "<TTL_FIELD>"],
        command: `gcloud firestore fields ttls update <TTL_FIELD> --project=${project} --database="(default)" --collection-group=<COLLECTION_GROUP> --enable-ttl`,
      },
      {
        id: "storage-lifecycle",
        title: "Cloud Storage lifecycle silme kuralını uygula",
        placeholders: ["<RETENTION_DAYS>"],
        lifecycleTemplateFile: "ops/storage/lifecycle-delete.example.json",
        command: `gcloud storage buckets update gs://${bucketName} --project=${project} --lifecycle-file=ops/storage/lifecycle-delete.example.json`,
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
    const result = await inspectBetaOperations(cloudRequest());
    console.log(JSON.stringify(result, null, 2));
    if (Object.values(result.checks).some(check => check.status === "unreadable")) process.exitCode = 1;
  }
}
