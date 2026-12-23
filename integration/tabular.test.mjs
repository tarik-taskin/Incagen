import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from "firebase/auth";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";
import { getStorage, connectStorageEmulator, ref, uploadBytes } from "firebase/storage";
import { emulatorPorts } from "../src/lib/emulator-ports.ts";
import { tabularFixture } from "../scripts/tabular-synthetic-fixtures.mjs";

const ports = emulatorPorts(process.env.INCAGEN_TEST_PORT_BASE);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp: initializeAdmin, getApps } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { getAuth: getAdminAuth } = require("firebase-admin/auth");
const { geminiQuotaDay } = require("./lib/analysis/provider-calendar");
const { getStorage: getAdminStorage } = require("firebase-admin/storage");

// Yetki testleri gerçek buluta düşemez; tüm hesaplar yalnız açıkça seçilen demo emülatöründedir.
async function client() {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  const app = initializeApp({ projectId: "demo-incagen", apiKey: "demo-key", storageBucket: "demo-incagen.appspot.com" }, crypto.randomUUID());
  const auth = getAuth(app); connectAuthEmulator(auth, `http://127.0.0.1:${ports.auth}`, { disableWarnings: true });
  const functions = getFunctions(app, "europe-west1"); connectFunctionsEmulator(functions, "127.0.0.1", ports.functions);
  const storage = getStorage(app); connectStorageEmulator(storage, "127.0.0.1", ports.storage);
  await createUserWithEmailAndPassword(auth, `table-${crypto.randomUUID()}@example.test`, "Synthetic123!");
  return { app, auth, functions, storage, call: (name, data) => httpsCallable(functions, name, { timeout: 180000 })(data) };
}

test("gerçek Python hesabı, kaynaklı rapor, tekrar/yenileme, izolasyon ve temiz silme", { timeout: 180000 }, async () => {
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const own = await client(), other = await client(), db = getFirestore();
  const selection = { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "en", unit: "USD" };
  const body = Buffer.from("Channel,Revenue,Notes\nWeb,0.10,Good\nStore,0.20,Review\n");
  const create = async () => {
    const { data } = await own.call("createAnalysis", { requestId: crypto.randomUUID(), title: "Actual table test", business: "Synthetic", objective: "Compare revenue by channel", files: [{ name: "revenue.csv", size: body.length, contentType: "text/csv" }] });
    await uploadBytes(ref(own.storage, data.paths[0]), body, { contentType: "text/csv" });
    await own.call("prepareAnalysis", { id: data.id }); return data.id;
  };
  try {
    const id = await create(), record = db.doc(`users/${own.auth.currentUser.uid}/analyses/${id}`);
    const previewCatalog = (await own.call("getAnalysisTables", { id })).data;
    assert.equal(previewCatalog.access, "available");
    assert.equal(previewCatalog.tables[0].rows, 2);
    assert.equal(previewCatalog.tables[0].sampleRowNumbering, "file-line");
    assert.deepEqual(previewCatalog.tables[0].sampleRows.map(item => item.row), [2, 3]);
    for (const name of ["getAnalysisTables", "getAnalysisResult", "startAnalysis"]) await assert.rejects(other.call(name, name === "startAnalysis" ? { id, sourceId: "file-0", selection, locale: "en" } : { id }), { code: "functions/not-found" });
    await assert.rejects(own.call("startAnalysis", { id, sourceId: "file-0", selection: { ...selection, currencyGuess: true }, locale: "en" }), { code: "functions/invalid-argument" });
    const input = { id, sourceId: "file-0", selection, locale: "en" };
    assert.deepEqual((await own.call("startAnalysis", { ...input, checkOnly: true })).data,
      { id, status: "available", checkOnly: true });
    assert.equal((await record.get()).data().ai, undefined);
    await assert.rejects(own.call("startAnalysis", { ...input, sourceId: "file-99", checkOnly: true }), { code: "functions/failed-precondition" });
    await assert.rejects(other.call("startAnalysis", { ...input, checkOnly: true }), { code: "functions/not-found" });
    await Promise.all([own.call("startAnalysis", input), own.call("startAnalysis", input)]);
    const completed = (await record.get()).data();
    assert.equal(completed.ai.status, "completed"); assert.equal(completed.ai.attempts, 1); assert.equal(completed.ai.model, "emulator");
    assert.equal(completed.ai.inputBytes, undefined);
    assert.equal(completed.ai.modelMs, undefined);
    const report = (await own.call("getAnalysisResult", { id })).data;
    assert.equal(report.result.metrics.find(metric => metric.id === "aggregate").value, 0.3);
    assert.equal(report.result.charts.length, 1); assert.equal(report.sources[0].fileName, "revenue.csv");
    assert.deepEqual(report.result.metrics.find(metric => metric.id === "rows").evidence.map(e => [e.locator.rowStart, e.locator.rowEnd]), [[2, 3]]);
    await record.update({ artifactAttempt: crypto.randomUUID() });
    try { assert.equal((await own.call("startAnalysis", input)).data.reused, true); }
    finally { await record.update({ artifactAttempt: completed.artifactAttempt }); }
    assert.equal((await record.get()).data().ai.attempts, 1);
    await assert.rejects(own.call("startAnalysis", { ...input, locale: "de" }), { code: "functions/failed-precondition" });
    assert.deepEqual((await own.call("getAnalysisResult", { id })).data.result, report.result);
    const retryId = await create(), retryInput = { ...input, id: retryId }, retryRecord = db.doc(`users/${own.auth.currentUser.uid}/analyses/${retryId}`);
    await assert.rejects(own.call("startAnalysis", { ...retryInput, selection: { ...selection, valueColumn: 2 } }), { code: "functions/failed-precondition" });
    const invalidJob = (await retryRecord.get()).data().ai;
    assert.equal(invalidJob.status, "failed");
    assert.ok(Number.isFinite(invalidJob.pythonMs));
    assert.equal(invalidJob.modelMs, undefined);
    assert.equal(invalidJob.inputBytes, undefined);
    await own.call("startAnalysis", retryInput);
    assert.equal((await retryRecord.get()).data().ai.status, "completed");
    assert.equal((await retryRecord.get()).data().ai.attempts, 2);
    const thirdId = crypto.randomUUID();
    const uid = own.auth.currentUser.uid;
    const bucket = getAdminStorage().bucket();
    const [preparedCopy] = await bucket.file(`derived/${uid}/analyses/${id}/${completed.artifactAttempt}/file-0.json.gz`).download();
    await bucket.file(`derived/${uid}/analyses/${thirdId}/${completed.artifactAttempt}/file-0.json.gz`).save(preparedCopy);
    await db.doc(`users/${uid}/analyses/${thirdId}`).set({ ...completed, ai: null });
    await assert.rejects(own.call("startAnalysis", { ...input, id: thirdId }), { code: "functions/resource-exhausted" });
    await own.call("deleteAnalysis", { id: thirdId });
    for (const removeId of [id, retryId]) {
      await own.call("deleteAnalysis", { id: removeId });
      assert.equal((await db.doc(`users/${own.auth.currentUser.uid}/analyses/${removeId}`).get()).exists, false);
      const [files] = await getAdminStorage().bucket().getFiles({ prefix: `derived/${own.auth.currentUser.uid}/analyses/${removeId}/` });
      assert.equal(files.length, 0);
    }
  } finally { await deleteApp(own.app); await deleteApp(other.app); }
});

test("atomik iş kabulü, sınırlar ve geç gelen/silinen sonuçların reddi", { timeout: 30000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { reserveAnalysis, completeAnalysis } = require("./lib/analysis/tabular-jobs");
  const { analysisFingerprint } = require("./lib/analysis/tabular-result");
  const { getQuotaDay } = require("./lib/contracts");
  const db = getFirestore(), uid = crypto.randomUUID(), id = crypto.randomUUID(), record = db.doc(`users/${uid}/analyses/${id}`);
  const selection = { sheet: null, valueColumn: 1, groupColumn: null, aggregation: "sum", numberFormat: "en", unit: "number" };
  const input = { id, sourceId: "file-0", selection, locale: "en" }, fingerprint = analysisFingerprint("a", "file-0", selection, "en");
  await record.set({ status: "completed" });
  const starts = await Promise.all([reserveAnalysis(uid, input, fingerprint), reserveAnalysis(uid, input, fingerprint)]);
  assert.equal(starts.filter(value => value.state === "started").length, 1);
  const job = starts[0].job;
  assert.equal(await completeAnalysis(uid, id, crypto.randomUUID(), { ...job, status: "completed" }), false);
  await db.doc(`users/${uid}`).set({ deletingAccount: true });
  assert.equal(await completeAnalysis(uid, id, job.attemptId, { ...job, status: "completed" }), false);
  await db.doc(`users/${uid}`).delete();
  await record.delete();
  assert.equal(await completeAnalysis(uid, id, job.attemptId, { ...job, status: "completed" }), false);
  await record.set({ status: "completed", ai: { ...job, status: "failed", attempts: 3 } });
  await assert.rejects(reserveAnalysis(uid, input, fingerprint), { code: "resource-exhausted" });
  await record.set({ status: "completed" });
  await db.doc(`internalAnalysisQuotas/${getQuotaDay()}`).set({ count: 100 });
  await assert.rejects(reserveAnalysis(crypto.randomUUID(), { ...input, id: crypto.randomUUID() }, fingerprint), { code: "not-found" });
  await assert.rejects(reserveAnalysis(uid, input, fingerprint), { code: "resource-exhausted" });
  await db.doc(`internalAnalysisQuotas/${getQuotaDay()}`).delete();
  await db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(Date.now())}`).delete();
  await record.delete();
});

test("Pasifik kota sınırı geçişi eski günleri sayar ve son hakkı atomik ayırır", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { reserveAnalysis } = require("./lib/analysis/tabular-jobs");
  const { getQuotaDay } = require("./lib/contracts");
  const db = getFirestore(), now = Date.parse("2003-11-27T00:30:00Z");
  const legacy = ["2003-11-26", "2003-11-27"].map(day => db.doc(`internalAnalysisQuotas/${day}`));
  const budget = db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(now)}`);
  const users = [crypto.randomUUID(), crypto.randomUUID()];
  const id = crypto.randomUUID(), personalDay = getQuotaDay(new Date(now));
  const records = users.map(uid => db.doc(`users/${uid}/analyses/${id}`));
  const personal = users.map(uid => db.doc(`users/${uid}/aiQuotas/${personalDay}`));
  const selection = { sheet: null, valueColumn: null, groupColumn: null, aggregation: "count", numberFormat: "plain", unit: "count" };
  const input = { id, sourceId: "file-0", selection, locale: "en" };
  try {
    await Promise.all(records.map(record => record.set({ status: "completed" })));
    await legacy[0].set({ count: 7 });
    await legacy[1].set({ count: 4 });
    const outcomes = await Promise.allSettled(users.map(uid => reserveAnalysis(uid, input, "test-fingerprint", now)));
    assert.equal(outcomes.filter(outcome => outcome.status === "fulfilled").length, 1);
    const rejectedIndex = outcomes.findIndex(outcome => outcome.status === "rejected");
    assert.equal(outcomes[rejectedIndex].reason.details.analysisLimit, "provider-day");
    assert.equal(outcomes[rejectedIndex].reason.details.retryAfter, Date.parse("2003-11-27T08:00:00Z"));
    assert.equal(personalDay, "2003-11-27");
    assert.equal((await budget.get()).data().count, 1);
    assert.equal((await personal[rejectedIndex].get()).exists, false);
    assert.equal((await records[rejectedIndex].get()).data().ai, undefined);
    await budget.set({ count: "invalid" });
    await assert.rejects(reserveAnalysis(users[rejectedIndex], input, "test-fingerprint", now), {
      code: "failed-precondition", details: { analysisFailure: "configuration" },
    });
  } finally { await Promise.all([...records, ...personal, ...legacy, budget].map(record => record.delete())); }
});

test("sağlayıcı bekleme süresinde deneme/kota tüketmez; süre dolunca yalnız açık isteği kabul eder", async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { reserveAnalysis } = require("./lib/analysis/tabular-jobs");
  const { getQuotaDay } = require("./lib/contracts");
  const db = getFirestore(), uid = crypto.randomUUID(), id = crypto.randomUUID(), now = Date.UTC(2001, 0, 1, 12);
  const record = db.doc(`users/${uid}/analyses/${id}`), day = getQuotaDay(new Date(now));
  const quota = db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(now)}`), own = db.doc(`users/${uid}/aiQuotas/${day}`);
  const input = { id, sourceId: "file-0", locale: "en", selection: { sheet: null, valueColumn: 1, groupColumn: null, aggregation: "sum", numberFormat: "plain", unit: "USD" } };
  try {
    await record.set({ status: "completed", ai: { status: "failed", attempts: 1, error: "provider-busy", retryAfter: now + 30000 } });
    await assert.rejects(reserveAnalysis(uid, input, "synthetic-fingerprint", now), { code: "resource-exhausted" });
    assert.equal((await record.get()).data().ai.attempts, 1);
    assert.equal((await quota.get()).exists, false); assert.equal((await own.get()).exists, false);
    const next = await reserveAnalysis(uid, input, "synthetic-fingerprint", now + 30001);
    assert.equal(next.state, "started"); assert.equal(next.job.attempts, 2);
    assert.equal((await quota.get()).data().count, 1); assert.equal((await own.get()).data().count, 1);
  } finally { await record.delete(); await quota.delete(); await own.delete(); }
});

test("XLSX çalışma sayfası seçimi ve satır ağırlıklı ortalama tam defterle eşleşir", { timeout: 90000 }, async () => {
  const ExcelJS = require("exceljs"), workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Out of scope").addRows([["Team", "Revenue"], ["Other", 999999]]);
  const services = workbook.addWorksheet("Services");
  services.getCell("A1").value = "Team";
  services.getCell("D1").value = "Revenue";
  for (const [row, team, value] of [[2, "A", 10], [4, "A", 20], [6, "B", 90]]) {
    services.getCell(row, 1).value = team;
    services.getCell(row, 4).value = value;
  }
  const body = Buffer.from(await workbook.xlsx.writeBuffer()), own = await client();
  let id;
  try {
    const created = await own.call("createAnalysis", { requestId: crypto.randomUUID(), title: "Sheet selection", business: "Synthetic", objective: "Compare the average revenue of service teams", files: [{ name: "services.xlsx", size: body.length, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }] });
    id = created.data.id;
    await uploadBytes(ref(own.storage, created.data.paths[0]), body, { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    await own.call("prepareAnalysis", { id });
    const catalog = (await own.call("getAnalysisTables", { id })).data;
    assert.equal(catalog.tables.length, 2);
    const table = catalog.tables.find(table => table.sheet === "Services");
    assert.equal(table.rows, 5);
    assert.equal(table.nonEmptyRows, 3);
    assert.deepEqual(table.columns, ["Team", "Sütun 2", "Sütun 3", "Revenue"]);
    assert.deepEqual(table.sampleRows.at(-1), { row: 6, values: ["B", null, null, 90] });
    const input = { id, sourceId: "file-0", locale: "de", selection: { sheet: "Services", valueColumn: 3, groupColumn: 0, aggregation: "mean", numberFormat: "plain", unit: "EUR" } };
    assert.deepEqual((await own.call("startAnalysis", { ...input, checkOnly: true })).data,
      { id, status: "available", checkOnly: true });
    await assert.rejects(own.call("startAnalysis", { ...input, selection: { ...input.selection, sheet: null }, checkOnly: true }),
      error => error.code === "functions/failed-precondition" && error.details?.analysisFailure === "invalid-data");
    await own.call("startAnalysis", input);
    const artifact = (await own.call("getAnalysisResult", { id })).data;
    const aggregate = artifact.result.metrics.find(metric => metric.id === "aggregate");
    assert.equal(aggregate.value, 40);
    assert.deepEqual(aggregate.evidence.map(entry => entry.locator.rowStart), [2, 4, 6]);
    assert.deepEqual(artifact.result.datasets[0].points.map(point => [point.label, point.value]), [["B", 90], ["A", 15]]);
    assert.equal(artifact.scope.rows, 3);
    assert.ok(artifact.sources[0].chunks.every(chunk => chunk.locator.sheet === "Services"));
    assert.equal(artifact.locale, "de");
    assert.equal(artifact.result.metrics.find(metric => metric.id === "aggregate").unit, "EUR");
    // Saklanan iş meta verisi artefaktla uyuşmaz hale getirilirse getAnalysisResult kaydı reddeder.
    const db = getFirestore();
    const docRef = db.doc(`users/${own.auth.currentUser.uid}/analyses/${id}`);
    await docRef.update({ "ai.locale": "en" });
    await assert.rejects(own.call("getAnalysisResult", { id }), { code: "functions/failed-precondition" });
    await docRef.update({ "ai.locale": "de" });
    assert.equal((await own.call("getAnalysisResult", { id })).data.locale, "de");
  } finally {
    if (id) await own.call("deleteAnalysis", { id });
    await deleteApp(own.app);
  }
});

test("lease dolumu, eski denemenin yeni denemeyi ezmemesi ve aynı gün kota kuralı", { timeout: 30000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { reserveAnalysis, completeAnalysis } = require("./lib/analysis/tabular-jobs");
  const { AI_JOB_LIMITS } = require("./lib/analysis/tabular-contract");
  const { getQuotaDay } = require("./lib/contracts");

  const db = getFirestore();
  const uid = crypto.randomUUID(), id = crypto.randomUUID();
  const t0 = Date.UTC(2002, 4, 15, 12, 0, 0);
  const day = getQuotaDay(new Date(t0));
  const record = db.doc(`users/${uid}/analyses/${id}`);
  const ownQuota = db.doc(`users/${uid}/aiQuotas/${day}`);
  const globalQuota = db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(t0)}`);
  const input = {
    id,
    sourceId: "file-0",
    locale: "tr",
    selection: { sheet: null, valueColumn: 1, groupColumn: null, aggregation: "sum", numberFormat: "plain", unit: "TRY" },
  };

  try {
    await record.set({ status: "completed" });
    // 1. İlk deneme başlar
    const first = await reserveAnalysis(uid, input, "fp-1", t0);
    assert.equal(first.state, "started");
    assert.equal(first.job.attempts, 1);

    // 2. Lease henüz dolmamışken aynı fingerprint ile tekrar başlatma çalışan işi yeniden kullanır
    const duplicateWhileActive = await reserveAnalysis(uid, input, "fp-1", t0 + 10_000);
    assert.equal(duplicateWhileActive.state, "running");
    assert.equal(duplicateWhileActive.job.attemptId, first.job.attemptId);

    // Süresi biten deneme henüz değiştirilmemiş olsa bile sonucu yayınlayamaz.
    assert.equal(await completeAnalysis(uid, id, first.job.attemptId, { ...first.job, status: "completed" }), false);
    assert.equal((await record.get()).data().ai.status, "running");

    // 3. Lease süresi dolunca kullanıcı yeni kontrollü denemeyi başlatabilir (same day -> ownQuota artmaz)
    const afterLease = t0 + AI_JOB_LIMITS.leaseMs + 1;
    const second = await reserveAnalysis(uid, input, "fp-1", afterLease);
    assert.equal(second.state, "started");
    assert.equal(second.job.attempts, 2);
    assert.notEqual(second.job.attemptId, first.job.attemptId);
    assert.equal((await ownQuota.get()).data().count, 1);
    assert.equal((await globalQuota.get()).data().count, 2);

    // 4. Eski denemenin geç kalan completeAnalysis yanıtı reddedilir; yeni deneme running kalır
    const staleCommitted = await completeAnalysis(uid, id, first.job.attemptId, {
      ...first.job,
      status: "completed",
      finishedAt: afterLease + 50,
    });
    assert.equal(staleCommitted, false);
    assert.equal((await record.get()).data().ai.attemptId, second.job.attemptId);
    assert.equal((await record.get()).data().ai.status, "running");
  } finally {
    await record.delete();
    await ownQuota.delete();
    await globalQuota.delete();
  }
});

test("aktif AI işi sürerken silme/hesap silme engeli ve Storage derived izolasyonu", { timeout: 60000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { getDownloadURL } = await import("firebase/storage");
  const own = await client(), other = await client(), db = getFirestore();
  const body = Buffer.from("Channel,Revenue\nWeb,10\n");
  const created = await own.call("createAnalysis", {
    requestId: crypto.randomUUID(),
    title: "Active lock test",
    business: "Synthetic",
    objective: "Check deletion locks",
    files: [{ name: "sales.csv", size: body.length, contentType: "text/csv" }],
  });
  const id = created.data.id;
  await uploadBytes(ref(own.storage, created.data.paths[0]), body, { contentType: "text/csv" });
  await own.call("prepareAnalysis", { id });
  const record = db.doc(`users/${own.auth.currentUser.uid}/analyses/${id}`);

  try {
    // Çalışan aktif AI işi simüle et (henüz lease dolmamış)
    const now = Date.now();
    await record.update({
      ai: {
        status: "running",
        attemptId: crypto.randomUUID(),
        attempts: 1,
        startedAt: now,
        leaseUntil: now + 240_000,
        maxAttempts: 3,
        stage: "interpreting",
        locale: "tr",
        sourceId: "file-0",
        selection: { sheet: null, valueColumn: 1, groupColumn: null, aggregation: "sum", numberFormat: "plain", unit: "TRY" },
      },
    });

    // Aktif iş sürerken tekil analiz silme ve hesap silme reddedilir
    await assert.rejects(own.call("deleteAnalysis", { id }), { code: "functions/failed-precondition" });
    await assert.rejects(own.call("deleteAccount", { confirmation: "HESABIMI SİL" }), { code: "functions/failed-precondition" });

    // Derived storage alanı istemci SDK okuma/yazma erişimine kapalıdır (hem sahip hem başka kullanıcı için)
    await assert.rejects(getDownloadURL(ref(other.storage, `derived/${own.auth.currentUser.uid}/analyses/${id}/ai/test.json.gz`)));
    await assert.rejects(getDownloadURL(ref(own.storage, `derived/${own.auth.currentUser.uid}/analyses/${id}/ai/test.json.gz`)));

    // İş bittikten sonra normal silme çalışır
    await record.update({ "ai.status": "failed" });
    await own.call("deleteAnalysis", { id });
    assert.equal((await record.get()).exists, false);
  } finally {
    await deleteApp(own.app);
    await deleteApp(other.app);
  }
});

test("beta saklama taraması yalnız süresi dolan kaydı ve bağlı dosyaları siler", { timeout: 60000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  assert.match(process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { betaAnalysisExpiry, deleteExpiredBetaAnalyses } = require("./lib/analysis/analysis-deletion");
  const db = getFirestore(), bucket = getAdminStorage().bucket();
  const uid = crypto.randomUUID();
  const records = db.collection(`users/${uid}/analyses`);
  const now = Date.now();
  const expired = betaAnalysisExpiry(now - 30 * 86400000 - 1);
  const filePaths = id => [`users/${uid}/analyses/${id}/file-0`, `derived/${uid}/analyses/${id}/ai/result.json.gz`];
  const seed = async (id, data) => {
    await records.doc(id).set({ status: "completed", updatedAt: now, ...data });
    await Promise.all(filePaths(id).map(path => bucket.file(path).save("synthetic")));
  };
  const assertExists = async (id, exists) => {
    assert.equal((await records.doc(id).get()).exists, exists);
    for (const path of filePaths(id)) assert.equal((await bucket.file(path).exists())[0], exists);
  };
  const ids = ["expired", "active", "legacy", "fresh", "locked"];
  try {
    await Promise.all([
      seed("expired", { betaExpiresAt: expired }),
      seed("active", { betaExpiresAt: expired, ai: { status: "running", startedAt: now } }),
      seed("legacy", { createdAt: now - 60 * 86400000 }),
      seed("fresh", { betaExpiresAt: betaAnalysisExpiry(now) }),
      seed("locked", { betaExpiresAt: expired, status: "deleting", deletionLeaseUntil: now + 60_000 }),
    ]);
    assert.deepEqual(await deleteExpiredBetaAnalyses(now), { expired: 3, deleted: 1 });
    await assertExists("expired", false);
    for (const id of ids.slice(1)) await assertExists(id, true);
    await records.doc("active").update({ "ai.status": "completed" });
    await records.doc("locked").update({ deletionLeaseUntil: 0 });
    assert.deepEqual(await deleteExpiredBetaAnalyses(now), { expired: 2, deleted: 2 });
    await assertExists("active", false);
    await assertExists("locked", false);
    assert.deepEqual(await deleteExpiredBetaAnalyses(now), { expired: 0, deleted: 0 });
    assert.equal(expired instanceof Timestamp, true);
  } finally {
    await Promise.all(ids.map(id => records.doc(id).delete()));
    await Promise.all([`users/${uid}/`, `derived/${uid}/`].map(prefix => bucket.deleteFiles({ prefix })));
  }
});

test("analiz kapalıyken belge hazırlama ve yeniden açma çalışır; AI işi, kota ve model çağrısı oluşmaz", { timeout: 60000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { executeStartAnalysis, reserveAnalysis } = require("./lib/analysis/tabular-jobs");
  const { getQuotaDay } = require("./lib/contracts");
  const { GeminiError } = require("./lib/analysis/gemini");

  const own = await client(), db = getFirestore();
  const body = Buffer.from("Service,NetRevenue\nCloud,12000.10\nCloud,-500.10\nConsulting,5000.20\nConsulting,2500.30\n");
  const selection = { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "USD" };
  let id;
  let modelCalls = 0;

  try {
    const created = await own.call("createAnalysis", {
      requestId: crypto.randomUUID(),
      title: "Closed rollout preparation",
      business: "Synthetic",
      objective: "Prepare documents without AI call",
      files: [{ name: "synthetic-service-revenue.csv", size: body.length, contentType: "text/csv" }],
    });
    id = created.data.id;
    await uploadBytes(ref(own.storage, created.data.paths[0]), body, { contentType: "text/csv" });
    await own.call("prepareAnalysis", { id });

    // Kayıt geçmişten yeniden okunduğunda hazırlık özeti ve kaynaklar eksiksiz bulunur.
    const uid = own.auth.currentUser.uid;
    const recordRef = db.doc(`users/${uid}/analyses/${id}`);
    const prepared = (await recordRef.get()).data();
    assert.equal(prepared.status, "completed");
    assert.equal(prepared.report.sources[0].name, "synthetic-service-revenue.csv");
    assert.equal(prepared.ai, undefined);

    const day = getQuotaDay(new Date());
    await db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(Date.now())}`).delete().catch(() => {});

    // Kapalı bayrakla analiz başlatma isteği reddedilir, model çağrılmaz ve AI işi/kota oluşmaz.
    await assert.rejects(
      executeStartAnalysis(
        uid,
        { id, sourceId: "file-0", selection, locale: "tr" },
        {
          access: "closed",
          generate: async () => {
            modelCalls += 1;
            throw new GeminiError("unavailable");
          },
        }
      ),
      { code: "failed-precondition", details: { analysisFailure: "configuration" } }
    );

    // Aynı hazırlanmış belgeye sahip davetsiz kullanıcı iş açamaz. Davetli ön kontrol de yazım yapmaz.
    const input = { id, sourceId: "file-0", selection, locale: "tr" };
    const unexpectedModel = async () => { modelCalls += 1; throw new Error("Unexpected generation"); };
    await assert.rejects(executeStartAnalysis(uid, input, { access: "invite-required", generate: unexpectedModel }),
      { code: "permission-denied", details: { analysisAccess: "invite-required" } });
    assert.deepEqual(await executeStartAnalysis(uid, { ...input, checkOnly: true }, { access: "available", generate: unexpectedModel }),
      { id, status: "available", checkOnly: true });

    for (const [override, analysisFailure] of [
      [{ sheet: "Missing sheet" }, "invalid-data"],
      [{ valueColumn: 2 }, "invalid-measure"],
      [{ groupColumn: 2 }, "invalid-group"],
    ]) {
      await assert.rejects(executeStartAnalysis(uid, { ...input, selection: { ...selection, ...override }, checkOnly: true },
        { access: "available", generate: unexpectedModel }), { code: "failed-precondition", details: { analysisFailure } });
      await assert.rejects(executeStartAnalysis(uid, { ...input, selection: { ...selection, ...override } },
        { access: "available", generate: unexpectedModel }), { code: "failed-precondition", details: { analysisFailure } });
    }

    await recordRef.update({ artifactAttempt: crypto.randomUUID() });
    try {
      await assert.rejects(executeStartAnalysis(uid, { ...input, checkOnly: true }, { access: "available", generate: unexpectedModel }),
        { code: "failed-precondition", details: { analysisFailure: "invalid-data" } });
      await assert.rejects(reserveAnalysis(uid, input, "validated-scope", Date.now(), prepared.artifactAttempt),
        { code: "failed-precondition", details: { analysisFailure: "invalid-data" } });
    } finally {
      await recordRef.update({ artifactAttempt: prepared.artifactAttempt });
    }

    assert.equal(modelCalls, 0);
    const afterClosed = (await recordRef.get()).data();
    assert.equal(afterClosed.ai, undefined);
    assert.equal((await db.doc(`users/${uid}/aiQuotas/${day}`).get()).exists, false);
    assert.equal((await db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(Date.now())}`).get()).exists, false);
    const [derivedAi] = await getAdminStorage().bucket().getFiles({ prefix: `derived/${uid}/analyses/${id}/ai/` });
    assert.equal(derivedAi.length, 0);
  } finally {
    if (id) await own.call("deleteAnalysis", { id }).catch(() => {});
    await deleteApp(own.app);
  }
});

test("sağlayıcı beklemesini hesaplar arasında korur ve süresi dolunca manuel tekrar çalışır", { timeout: 60000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { executeStartAnalysis, reserveAnalysis } = require("./lib/analysis/tabular-jobs");
  const { GeminiError } = require("./lib/analysis/gemini");
  const { getQuotaDay } = require("./lib/contracts");

  const own = await client(), db = getFirestore();
  const pause = db.doc("internalAnalysisQuotas/provider-backoff");
  const otherUid = crypto.randomUUID(), otherId = crypto.randomUUID();
  const otherRecord = db.doc(`users/${otherUid}/analyses/${otherId}`);
  const prevEmu = process.env.FUNCTIONS_EMULATOR;
  const prevProj = process.env.GCLOUD_PROJECT;
  const body = Buffer.from("Channel,Revenue\nWeb,10.00\nStore,20.00\n");
  const selection = { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "USD" };
  let id;

  try {
    process.env.FUNCTIONS_EMULATOR = "true";
    process.env.GCLOUD_PROJECT = "demo-incagen";

    const created = await own.call("createAnalysis", {
      requestId: crypto.randomUUID(),
      title: "Busy timeout recovery",
      business: "Synthetic",
      objective: "Recover after provider busy and timeout",
      files: [{ name: "recovery.csv", size: body.length, contentType: "text/csv" }],
    });
    id = created.data.id;
    await uploadBytes(ref(own.storage, created.data.paths[0]), body, { contentType: "text/csv" });
    await own.call("prepareAnalysis", { id });
    const uid = own.auth.currentUser.uid;
    const recordRef = db.doc(`users/${uid}/analyses/${id}`);

    let modelCalls = 0;
    const limitedGenerator = async () => {
      modelCalls += 1;
      throw new GeminiError("rate-limited");
    };

    // Hız sınırı, kapasite hatasından ayrı iki dakikalık güvenli bekleme süresi üretir.
    let returnedDeadline;
    await assert.rejects(
      executeStartAnalysis(uid, { id, sourceId: "file-0", selection, locale: "tr" }, { access: "available", generate: limitedGenerator }),
      error => {
        returnedDeadline = error.details?.retryAfter;
        return error.code === "failed-precondition" && error.details?.analysisFailure === "provider-rate-limit" && Number.isFinite(returnedDeadline);
      }
    );
    let docData = (await recordRef.get()).data();
    assert.equal(docData.status, "completed");
    assert.equal(docData.ai.status, "failed");
    assert.equal(docData.ai.error, "provider-rate-limit");
    assert.equal(docData.ai.attempts, 1);
    assert.equal(docData.ai.retryAfter, returnedDeadline);
    assert.equal(docData.ai.retryAfter - docData.ai.finishedAt, 120_000);
    assert.ok(Number.isFinite(docData.ai.pythonMs));
    assert.ok(Number.isFinite(docData.ai.modelMs));
    assert.ok(docData.ai.inputBytes > 0);
    assert.equal(modelCalls, 1);

    await otherRecord.set({ status: "completed" });
    await assert.rejects(reserveAnalysis(otherUid, { id: otherId, sourceId: "file-0", selection, locale: "tr" }, "test-other"), {
      code: "resource-exhausted", details: { analysisFailure: "provider-rate-limit", retryAfter: returnedDeadline },
    });
    assert.equal((await otherRecord.get()).data().ai, undefined);
    assert.equal((await db.doc(`users/${otherUid}/aiQuotas/${getQuotaDay()}`).get()).exists, false);
    assert.equal((await db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(Date.now())}`).get()).data().count, 1);

    // Bekleme süresi dolmadan tekrar deneme modeli çağırmadan reddedilir.
    await assert.rejects(
      executeStartAnalysis(uid, { id, sourceId: "file-0", selection, locale: "tr" }, { access: "available", generate: limitedGenerator }),
      { code: "resource-exhausted", details: { analysisFailure: "provider-rate-limit", retryAfter: returnedDeadline } }
    );
    assert.equal(modelCalls, 1);

    // Paralel bir yanıt daha uzun bekleme kaydetmişse kısa kapasite hatası onu kısaltamaz.
    await recordRef.update({ "ai.retryAfter": Date.now() - 1 });
    await pause.update({ retryAfter: Date.now() - 1 });
    const longerPause = Date.now() + 120_000;
    await assert.rejects(
      executeStartAnalysis(uid, { id, sourceId: "file-0", selection, locale: "tr" }, {
        access: "available",
        generate: async () => {
          modelCalls += 1;
          await pause.set({ reason: "provider-rate-limit", retryAfter: longerPause });
          throw new GeminiError("busy");
        },
      }),
      error => error.code === "failed-precondition" && error.details?.analysisFailure === "provider-busy" && Number.isFinite(error.details.retryAfter)
    );
    docData = (await recordRef.get()).data();
    assert.equal(docData.ai.status, "failed");
    assert.equal(docData.ai.error, "provider-busy");
    assert.equal(docData.ai.retryAfter - docData.ai.finishedAt, 30_000);
    assert.equal((await pause.get()).data().retryAfter, longerPause);
    assert.equal(docData.ai.attempts, 2);
    assert.equal(modelCalls, 2);

    // 3. Deneme: Bekleme sonrası başarılı manuel yeniden deneme raporu kaydeder.
    await recordRef.update({ "ai.retryAfter": Date.now() - 1 });
    await pause.update({ retryAfter: Date.now() - 1 });
    let sentBytes;
    const done = await executeStartAnalysis(uid, { id, sourceId: "file-0", selection, locale: "tr" }, {
      access: "available",
      generate: async ({ prompt }) => {
        modelCalls += 1;
        sentBytes = Buffer.byteLength(prompt, "utf8");
        return JSON.stringify({
          summary: [{ text: "Kanallar arası toplam net gelir özetlendi.", metricIds: ["aggregate"] }],
          findings: [{ id: "finding-1", title: "Gelir dağılımı", text: "Mağaza ve web kaynak satırlarından doğrulandı.", metricIds: ["aggregate"] }],
          recommendations: [],
          limitations: ["Maliyet verisi yok."],
        });
      },
    });
    assert.equal(done.status, "completed");
    docData = (await recordRef.get()).data();
    assert.equal(docData.ai.status, "completed");
    assert.equal(docData.ai.attempts, 3);
    assert.equal(modelCalls, 3);
    assert.ok(sentBytes > 0);
    assert.equal(docData.ai.inputBytes, sentBytes);
    await pause.set({ reason: "provider-busy", retryAfter: Date.now() + 30_000 });
    const reused = await executeStartAnalysis(uid, { id, sourceId: "file-0", selection, locale: "tr" }, { access: "available" });
    assert.deepEqual(reused, { id, status: "completed", reused: true });
  } finally {
    if (prevEmu === undefined) delete process.env.FUNCTIONS_EMULATOR;
    else process.env.FUNCTIONS_EMULATOR = prevEmu;
    if (prevProj === undefined) delete process.env.GCLOUD_PROJECT;
    else process.env.GCLOUD_PROJECT = prevProj;
    const day = getQuotaDay(new Date());
    await db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(Date.now())}`).delete().catch(() => {});
    await Promise.all([pause.delete(), otherRecord.delete()]);
    if (own.auth.currentUser?.uid) await db.doc(`users/${own.auth.currentUser.uid}/aiQuotas/${day}`).delete().catch(() => {});
    if (id) await own.call("deleteAnalysis", { id }).catch(() => {});
    await deleteApp(own.app);
  }
});


test("kapalı rapor provası tek sentetik kullanıcı, kaynak ve rezervasyona bağlıdır", { timeout: 180000 }, async () => {
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const own = await client(), other = await client(), db = getFirestore();
  const uid = own.auth.currentUser.uid;
  const fixture = await tabularFixture("csv");
  let id;
  // Yalnız demo kimliğinin kısa ömürlü claim'ini yeniler; gerçek sağlayıcı taklit edilir.
  async function claim(values) {
    await getAdminAuth().setCustomUserClaims(uid, values);
    await own.auth.currentUser.getIdToken(true);
  }
  try {
    const { data } = await own.call("createAnalysis", { requestId: crypto.randomUUID(), title: "Synthetic service analysis", business: "Synthetic acceptance",
      objective: fixture.objective, files: [{ name: fixture.name, size: fixture.bytes.length, contentType: fixture.type }] });
    id = data.id;
    await uploadBytes(ref(own.storage, data.paths[0]), fixture.bytes, { contentType: fixture.type });
    await own.call("prepareAnalysis", { id });
    const snapshot = db.doc(`users/${uid}/analyses/${id}`);
    const quota = db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(Date.now())}`);
    const before = (await quota.get()).data()?.count ?? 0;
    const expected = { id, locale: "tr", format: "csv", sha256: createHash("sha256").update(fixture.bytes).digest("hex"), expiresAt: Date.now() + 420_000 };
    const probe = () => own.call("checkGemini", { syntheticReportId: id });
    await assert.rejects(probe(), { code: "functions/permission-denied" });
    await claim({ incagenDeveloper: true });
    await assert.rejects(probe(), { code: "functions/permission-denied" });
    await claim({ incagenSyntheticReport: { ...expected, id: crypto.randomUUID() } });
    await assert.rejects(probe(), { code: "functions/permission-denied" });
    await claim({ incagenSyntheticReport: { ...expected, expiresAt: Date.now() - 1 } });
    await assert.rejects(probe(), { code: "functions/permission-denied" });
    await claim({ incagenSyntheticReport: { ...expected, sha256: "f".repeat(64) } });
    await assert.rejects(probe(), { code: "functions/failed-precondition" });
    assert.equal((await snapshot.get()).data().ai, undefined);
    assert.equal((await quota.get()).data()?.count ?? 0, before);
    await claim({ incagenSyntheticReport: expected });
    await assert.rejects(own.call("checkGemini", {}), { code: "functions/permission-denied" });
    await assert.rejects(other.call("checkGemini", { syntheticReportId: id }), { code: "functions/permission-denied" });
    const first = (await probe()).data;
    assert.deepEqual(first, { id, status: "completed", reused: false });
    const artifact = (await own.call("getAnalysisResult", { id })).data;
    assert.equal(artifact.result.metrics.find(metric => metric.id === "aggregate").value, fixture.total);
    await assert.rejects(other.call("getAnalysisResult", { id }), { code: "functions/not-found" });
    assert.deepEqual((await probe()).data, { id, status: "completed", reused: true });
    await snapshot.update({ "ai.status": "failed" });
    await assert.rejects(probe(), { code: "functions/resource-exhausted" });
    assert.equal((await snapshot.get()).data().ai.attempts, 1);
    assert.equal((await quota.get()).data().count, before + 1);
  } finally {
    if (id) await own.call("deleteAnalysis", { id });
    await Promise.all([deleteApp(own.app), deleteApp(other.app)]);
  }
});

test("oturumsuz, davetsiz, davetli, geri kapatma ve davet iptali erişim sınırları korunur", { timeout: 60000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { executeStartAnalysis } = require("./lib/analysis/tabular-jobs");
  const { tabularAnalysisAccess } = require("./lib/analysis/tabular-rollout");
  const { getQuotaDay } = require("./lib/contracts");

  const own = await client(), other = await client(), db = getFirestore();
  const uid = own.auth.currentUser.uid;
  const fixture = await tabularFixture("csv");
  const prevEmu = process.env.FUNCTIONS_EMULATOR;
  const prevProj = process.env.GCLOUD_PROJECT;
  const prevEnabled = process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED;
  let id;
  let modelCalls = 0;

  try {
    // 1. Oturumsuz çağrı reddedilir (Functions sınırında auth zorunlu).
    await assert.rejects(
      executeStartAnalysis(undefined, { id: crypto.randomUUID(), sourceId: "file-0", selection: fixture.selection, locale: "tr" }),
      { code: "unauthenticated" }
    );

    const created = await own.call("createAnalysis", {
      requestId: crypto.randomUUID(),
      title: "Invite and rollback access test",
      business: "Synthetic",
      objective: fixture.objective,
      files: [{ name: fixture.name, size: fixture.bytes.length, contentType: fixture.type }],
    });
    id = created.data.id;
    await uploadBytes(ref(own.storage, created.data.paths[0]), fixture.bytes, { contentType: fixture.type });
    await own.call("prepareAnalysis", { id });
    const recordRef = db.doc(`users/${uid}/analyses/${id}`);

    // Üretim bayrağı simülasyonu (emülatör baypass'ı kapalıyken gerçek access politikası çalışır).
    process.env.FUNCTIONS_EMULATOR = "false";
    process.env.GCLOUD_PROJECT = "incagen-eeef4";

    // 2. Açık davetli modda davetsiz kullanıcı reddedilir, rezervasyon veya model çağrısı oluşmaz.
    process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED = "true";
    const uninvitedAccess = tabularAnalysisAccess(undefined);
    assert.equal(uninvitedAccess, "invite-required");
    await assert.rejects(
      executeStartAnalysis(uid, { id, sourceId: "file-0", selection: fixture.selection, locale: "tr" }, {
        access: uninvitedAccess,
        generate: async () => { modelCalls += 1; throw new Error("unexpected"); },
      }),
      { code: "permission-denied", details: { analysisAccess: "invite-required" } }
    );

    // 3. Davetli claim (incagenTabularBeta: true) diğer claim'lerle birlikte çalışır; checkOnly yazım yapmaz.
    await getAdminAuth().setCustomUserClaims(uid, { otherRole: "keep-me", incagenTabularBeta: true });
    const invitedToken = await own.auth.currentUser.getIdTokenResult(true);
    assert.equal(invitedToken.claims.incagenTabularBeta, true);
    assert.equal(invitedToken.claims.otherRole, "keep-me");
    const invitedAccess = tabularAnalysisAccess(invitedToken.claims.incagenTabularBeta);
    assert.equal(invitedAccess, "available");
    assert.deepEqual(
      await executeStartAnalysis(uid, { id, sourceId: "file-0", selection: fixture.selection, locale: "tr", checkOnly: true }, { access: invitedAccess }),
      { id, status: "available", checkOnly: true }
    );

    // 4. Geri kapatma: önceden verilmiş davet belirteci geçerli kalsa bile sunucu kapısı kapanınca yeni analiz reddedilir.
    process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED = "false";
    const rolledBackAccess = tabularAnalysisAccess(invitedToken.claims.incagenTabularBeta);
    assert.equal(rolledBackAccess, "closed");
    await assert.rejects(
      executeStartAnalysis(uid, { id, sourceId: "file-0", selection: fixture.selection, locale: "tr" }, {
        access: rolledBackAccess,
        generate: async () => { modelCalls += 1; throw new Error("unexpected"); },
      }),
      { code: "failed-precondition", details: { analysisFailure: "configuration" } }
    );

    // 5. Davet iptalinde diğer claim korunur; taze belirteç reddedilirken eski belirteç sunucu kapatmasıyla anında engellenir.
    const currentClaims = { ...(await getAdminAuth().getUser(uid)).customClaims };
    delete currentClaims.incagenTabularBeta;
    await getAdminAuth().setCustomUserClaims(uid, currentClaims);
    const revokedToken = await own.auth.currentUser.getIdTokenResult(true);
    assert.equal(revokedToken.claims.incagenTabularBeta, undefined);
    assert.equal(revokedToken.claims.otherRole, "keep-me");
    process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED = "true";
    assert.equal(tabularAnalysisAccess(revokedToken.claims.incagenTabularBeta), "invite-required");
    // Önceden verilmiş eski belirteç yenilenene kadar claim taşır; anında iptal kapalı sunucu bayrağıyla güvence altındadır.
    assert.equal(tabularAnalysisAccess(invitedToken.claims.incagenTabularBeta), "available");
    process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED = "false";
    assert.equal(tabularAnalysisAccess(invitedToken.claims.incagenTabularBeta), "closed");

    // 6. Kapalı/reddedilen akışta sıfır model çağrısı, sıfır AI işi ve sıfır kota; belge hazırlığı ve geçmiş korunur; başka kullanıcı reddedilir.
    assert.equal(modelCalls, 0);
    const saved = (await recordRef.get()).data();
    assert.equal(saved.status, "completed");
    assert.equal(saved.ai, undefined);
    const day = getQuotaDay(new Date());
    assert.equal((await db.doc(`users/${uid}/aiQuotas/${day}`).get()).exists, false);
    await assert.rejects(other.call("getAnalysisTables", { id }), { code: "functions/not-found" });
    assert.equal((await own.call("getAnalysisTables", { id })).data.tables[0].rows, 4);
  } finally {
    if (prevEmu === undefined) delete process.env.FUNCTIONS_EMULATOR;
    else process.env.FUNCTIONS_EMULATOR = prevEmu;
    if (prevProj === undefined) delete process.env.GCLOUD_PROJECT;
    else process.env.GCLOUD_PROJECT = prevProj;
    if (prevEnabled === undefined) delete process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED;
    else process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED = prevEnabled;
    if (id) await own.call("deleteAnalysis", { id }).catch(() => {});
    await Promise.all([deleteApp(own.app), deleteApp(other.app)]);
  }
});

test("anlatı doğrulamasından reddedilen yanıt kaydedilmez, ikinci çağrı yapmaz; mevcut tamamlanan v1 rapor geri kapatmada da açılır", { timeout: 60000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { executeStartAnalysis } = require("./lib/analysis/tabular-jobs");
  const { getQuotaDay } = require("./lib/contracts");

  const own = await client(), db = getFirestore();
  const uid = own.auth.currentUser.uid;
  const xlsx = await tabularFixture("xlsx");
  const prevEmu = process.env.FUNCTIONS_EMULATOR;
  const prevProj = process.env.GCLOUD_PROJECT;
  const prevEnabled = process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED;
  let badId;
  let goodId;

  try {
    process.env.FUNCTIONS_EMULATOR = "true";
    process.env.GCLOUD_PROJECT = "demo-incagen";

    // 1. Anlatı doğrulamasından reddedilen sağlayıcı yanıtı tek çağrıda validation hatasına düşer ve artefakt yazmaz.
    const badCreated = await own.call("createAnalysis", {
      requestId: crypto.randomUUID(),
      title: "Rejected narrative check",
      business: "Synthetic",
      objective: "Evaluate team performance from recorded amounts.",
      files: [{ name: xlsx.name, size: xlsx.bytes.length, contentType: xlsx.type }],
    });
    badId = badCreated.data.id;
    await uploadBytes(ref(own.storage, badCreated.data.paths[0]), xlsx.bytes, { contentType: xlsx.type });
    await own.call("prepareAnalysis", { id: badId });

    let badCalls = 0;
    await assert.rejects(
      executeStartAnalysis(uid, { id: badId, sourceId: "file-0", selection: xlsx.selection, locale: "en" }, {
        access: "available",
        generate: async () => {
          badCalls += 1;
          return JSON.stringify({
            summary: [{ text: "The teams show performance differences.", metricIds: ["rows", "aggregate"] }],
            findings: [{ id: "finding-1", title: "Team averages", text: "Team B has a higher recorded average than team A.", metricIds: ["group-1", "group-2"] }],
            recommendations: [],
            limitations: ["Only recorded Amount averages are available."],
          });
        },
      }),
      { code: "failed-precondition", details: { analysisFailure: "validation" } }
    );
    assert.equal(badCalls, 1);
    const badRecord = (await db.doc(`users/${uid}/analyses/${badId}`).get()).data();
    assert.equal(badRecord.ai.status, "failed");
    assert.equal(badRecord.ai.error, "validation");
    assert.equal(badRecord.ai.validationReason, "unsupported-performance");
    assert.equal(badRecord.ai.artifactPath, undefined);
    const [badDerived] = await getAdminStorage().bucket().getFiles({ prefix: `derived/${uid}/analyses/${badId}/ai/` });
    assert.equal(badDerived.length, 0);
    await assert.rejects(own.call("getAnalysisResult", { id: badId }), { code: "functions/failed-precondition" });

    // 2. Geçerli v1 raporu tamamlandıktan sonra sunucu geri kapatılsa bile Geçmiş/sonuç okuması ve kaynak erişimi çalışır, ek model çağrısı olmaz.
    const goodCreated = await own.call("createAnalysis", {
      requestId: crypto.randomUUID(),
      title: "Valid v1 report preserved on rollback",
      business: "Synthetic",
      objective: xlsx.objective,
      files: [{ name: xlsx.name, size: xlsx.bytes.length, contentType: xlsx.type }],
    });
    goodId = goodCreated.data.id;
    await uploadBytes(ref(own.storage, goodCreated.data.paths[0]), xlsx.bytes, { contentType: xlsx.type });
    await own.call("prepareAnalysis", { id: goodId });

    let goodCalls = 0;
    const completed = await executeStartAnalysis(uid, { id: goodId, sourceId: "file-0", selection: xlsx.selection, locale: "en" }, {
      access: "available",
      generate: async () => {
        goodCalls += 1;
        return JSON.stringify({
          summary: [{ text: "The selected Services worksheet records show the overall record-weighted average and separate averages for team A and team B.", metricIds: ["rows", "aggregate"] }],
          findings: [{ id: "finding-1", title: "Recorded amount comparison", text: "Team B has a higher recorded average amount than team A.", metricIds: ["group-1", "group-2"] }],
          recommendations: [],
          limitations: ["Operational drivers cannot be determined from recorded Amount averages alone."],
        });
      },
    });
    assert.equal(completed.status, "completed");
    assert.equal(goodCalls, 1);

    // Geri kapatma sonrası tamamlanan v1 raporu ve kaynak okunmaya devam eder.
    process.env.FUNCTIONS_EMULATOR = "false";
    process.env.GCLOUD_PROJECT = "incagen-eeef4";
    process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED = "false";
    const loaded = (await own.call("getAnalysisResult", { id: goodId })).data;
    assert.equal(loaded.version, 1);
    assert.equal(loaded.scope.sheet, "Services");
    assert.equal(loaded.result.metrics.find(m => m.id === "aggregate").value, 40);
    assert.equal(goodCalls, 1);
  } finally {
    if (prevEmu === undefined) delete process.env.FUNCTIONS_EMULATOR;
    else process.env.FUNCTIONS_EMULATOR = prevEmu;
    if (prevProj === undefined) delete process.env.GCLOUD_PROJECT;
    else process.env.GCLOUD_PROJECT = prevProj;
    if (prevEnabled === undefined) delete process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED;
    else process.env.INCAGEN_TABULAR_ANALYSIS_ENABLED = prevEnabled;
    const day = getQuotaDay(new Date());
    await db.doc(`internalAnalysisQuotas/pacific-${geminiQuotaDay(Date.now())}`).delete().catch(() => {});
    await db.doc(`users/${uid}/aiQuotas/${day}`).delete().catch(() => {});
    if (badId) await own.call("deleteAnalysis", { id: badId }).catch(() => {});
    if (goodId) await own.call("deleteAnalysis", { id: goodId }).catch(() => {});
    await deleteApp(own.app);
  }
});

test("351 eşit vadeli beta kaydı, ortak kimlik, eşzamanlı imleç ve işaretsiz/gelecek koruması", { timeout: 120000 }, async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const { deleteExpiredBetaAnalyses } = require("./lib/analysis/analysis-deletion");
  const db = getFirestore();
  const cursorRef = db.doc("internalMaintenance/betaRetentionCursor");
  const now = Date.now();
  const equalExpiry = Timestamp.fromMillis(now - 60_000);
  const futureExpiry = Timestamp.fromMillis(now + 24 * 60 * 60_000);

  // Önek paylaşan kullanıcı kimlikleri (u1, u10) ve iki kullanıcıda aynı belge kimliği (shared-doc).
  const docs = [];
  docs.push({ uid: "u1-ret-test", id: "shared-doc" });
  docs.push({ uid: "u10-ret-test", id: "shared-doc" });
  for (let i = 0; i < 349; i++) {
    const uid = i < 175 ? "u1-ret-test" : "u10-ret-test";
    docs.push({ uid, id: `ret-${String(i).padStart(3, "0")}` });
  }
  assert.equal(docs.length, 351);
  // Firestore __name__ sırasıyla birebir eşleşmesi için tam yol sözlük sırası.
  docs.sort((a, b) => {
    const pa = `users/${a.uid}/analyses/${a.id}`;
    const pb = `users/${b.uid}/analyses/${b.id}`;
    return pa < pb ? -1 : pa > pb ? 1 : 0;
  });
  const untaggedRef = db.doc("users/u1-ret-test/analyses/keep-untagged");
  const futureRef = db.doc("users/u10-ret-test/analyses/keep-future");

  const writeInBatches = async (items, buildData) => {
    for (let i = 0; i < items.length; i += 200) {
      const batch = db.batch();
      for (const item of items.slice(i, i + 200)) {
        batch.set(db.doc(`users/${item.uid}/analyses/${item.id}`), buildData(item));
      }
      await batch.commit();
    }
  };

  try {
    await cursorRef.delete().catch(() => {});
    // İlk 350 kaydı etkin işlem kirasıyla kilitle; 351. kayıt silinebilir durumda.
    await writeInBatches(docs.slice(0, 350), () => ({
      status: "processing",
      updatedAt: now,
      betaExpiresAt: equalExpiry,
    }));
    await db.doc(`users/${docs[350].uid}/analyses/${docs[350].id}`).set({
      status: "completed",
      updatedAt: now - 10_000,
      betaExpiresAt: equalExpiry,
    });
    await untaggedRef.set({ status: "completed", updatedAt: now - 10_000 });
    await futureRef.set({ status: "completed", updatedAt: now - 10_000, betaExpiresAt: futureExpiry });

    // 4 tur sonunda 351. kayıt bulunup silinir (her turda en çok 4*25 = 100 kayıt).
    let totalDeletedLocked = 0;
    for (let turn = 0; turn < 4; turn++) {
      const res = await deleteExpiredBetaAnalyses(now);
      totalDeletedLocked += res.deleted;
    }
    assert.equal(totalDeletedLocked, 1);
    assert.equal((await db.doc(`users/${docs[350].uid}/analyses/${docs[350].id}`).get()).exists, false);

    // 005: Firestore SDK yol sırasıyla sıraladığımız dizi birebir eşleşir.
    const sdkOrdered = await db.collectionGroup("analyses").where("betaExpiresAt", "==", equalExpiry).orderBy("__name__", "asc").get();
    const expectedPaths = docs.slice(0, 350).map(d => `users/${d.uid}/analyses/${d.id}`);
    assert.deepEqual(sdkOrdered.docs.map(d => d.ref.path), expectedPaths);

    // 008: İki gerçek Firestore transaction turunu kontrollü ters sırada tamamlat; eski tur daha ileri imleci geri alamaz.
    const initialCursor = {
      lastExpiresAtMs: now - 60_000,
      lastExpiresAtSeconds: equalExpiry.seconds,
      lastExpiresAtNanos: equalExpiry.nanoseconds,
      lastDocPath: `users/${docs[200].uid}/analyses/${docs[200].id}`,
      version: 2,
      updatedAt: now,
    };
    await cursorRef.set(initialCursor);
    const advancedPath = initialCursor.lastDocPath;
    const makeRealTxCursorStore = (hooks = {}) => ({
      async read() {
        const snap = await cursorRef.get();
        return snap.exists ? snap.data() : null;
      },
      async write(cursor, expectedPrior) {
        if (hooks.beforeWrite) await hooks.beforeWrite();
        await db.runTransaction(async tx => {
          const currentSnap = await tx.get(cursorRef);
          const current = currentSnap.exists ? currentSnap.data() : null;
          if (cursor === null) {
            if (current && (!expectedPrior || current.lastDocPath !== expectedPrior.lastDocPath)) return;
            if (currentSnap.exists) tx.delete(cursorRef);
            return;
          }
          if (current && current.lastDocPath >= cursor.lastDocPath) return;
          tx.set(cursorRef, cursor);
        });
      },
    });
    let releaseRunA;
    const runAGate = new Promise(resolve => { releaseRunA = resolve; });
    const runA = deleteExpiredBetaAnalyses(now, {
      pageSize: 5,
      maxPages: 1,
      cursorStore: makeRealTxCursorStore({ beforeWrite: () => runAGate }),
    });
    // Tur B Tur A'dan önce gerçek transaction ile imleci ilerletip tamamlar.
    await deleteExpiredBetaAnalyses(now, { pageSize: 10, maxPages: 1 });
    const cursorAfterB = (await cursorRef.get()).data();
    assert.ok(cursorAfterB);
    assert.ok(cursorAfterB.lastDocPath >= advancedPath);
    // Şimdi eski konumla bekleyen Tur A'nın transaction yazmasını serbest bırak.
    releaseRunA();
    await runA;
    const cursorAfterRace = (await cursorRef.get()).data();
    assert.ok(cursorAfterRace);
    assert.equal(cursorAfterRace.lastDocPath, cursorAfterB.lastDocPath);
    await cursorRef.delete();

    // Kilit kalkınca tüm 350 kayıt temizlenir; işaretsiz ve gelecekteki kayıtlar korunur.
    await writeInBatches(docs.slice(0, 350), () => ({
      status: "completed",
      updatedAt: now - 10_000,
      betaExpiresAt: equalExpiry,
    }));
    let totalDeletedUnlocked = 0;
    for (let turn = 0; turn < 20; turn++) {
      const res = await deleteExpiredBetaAnalyses(now);
      totalDeletedUnlocked += res.deleted;
      if (res.wrapped && res.deleted === 0) break;
    }
    assert.equal(totalDeletedUnlocked, 350);
    assert.equal((await untaggedRef.get()).exists, true);
    assert.equal((await futureRef.get()).exists, true);
  } finally {
    await cursorRef.delete().catch(() => {});
    for (let i = 0; i < docs.length; i += 200) {
      const batch = db.batch();
      for (const item of docs.slice(i, i + 200)) {
        batch.delete(db.doc(`users/${item.uid}/analyses/${item.id}`));
      }
      await batch.commit().catch(() => {});
    }
    await untaggedRef.delete().catch(() => {});
    await futureRef.delete().catch(() => {});
  }
});

test("061-062, 070: getAnalysisTables auditSelection 6. satırdaki hatayı kotasız ve model çağrısız bulur", { timeout: 120000 }, async () => {
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const own = await client();
  const db = getFirestore();
  const body = Buffer.from("Kanal,Tutar\nWeb,100\nWeb,200\nStore,300\nStore,400\nDealer,500\nDealer,BOZUK\n", "utf8");
  let id = "";
  try {
    const { data } = await own.call("createAnalysis", {
      requestId: crypto.randomUUID(),
      title: "Tam tablo denetim testi",
      business: "Sentetik",
      objective: "İlk 5 doğru 6. hatalı satırı kotasız denetle.",
      files: [{ name: "six-rows.csv", size: body.length, contentType: "text/csv" }],
    });
    id = data.id;
    await uploadBytes(ref(own.storage, data.paths[0]), body, { contentType: "text/csv" });
    await own.call("prepareAnalysis", { id });

    const { data: auditRes } = await own.call("getAnalysisTables", {
      id,
      auditSelection: {
        sourceId: "file-0",
        sheet: null,
        valueColumn: 1,
        groupColumn: 0,
        aggregation: "sum",
        numberFormat: "tr",
        unit: "TRY",
      },
    });
    assert.equal(auditRes.audit.mode, "full");
    assert.equal(auditRes.audit.totalRows, 6);
    assert.equal(auditRes.audit.scannedRows, 6);
    assert.equal(auditRes.audit.unscannedRows, 0);
    assert.equal(auditRes.audit.invalidMeasureCount, 1);
    assert.equal(auditRes.audit.firstErrorRow, 7);
    assert.equal(auditRes.audit.uniqueGroupCount, 3);
    assert.equal(JSON.stringify(auditRes.audit).includes("BOZUK"), false);

    // 070: Hiçbir AI işi veya ücretli kota rezervasyonu oluşturulmaz.
    const record = (await db.doc(`users/${own.auth.currentUser.uid}/analyses/${id}`).get()).data();
    assert.equal(record.ai, undefined);
  } finally {
    if (id) await own.call("deleteAnalysis", { id }).catch(() => {});
    await deleteApp(own.app);
  }
});
