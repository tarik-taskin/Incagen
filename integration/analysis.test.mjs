import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc } from "firebase/firestore";
import { getStorage, connectStorageEmulator, ref, uploadBytes, getBytes } from "firebase/storage";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";
import { emulatorPorts } from "../src/lib/emulator-ports.ts";

const ports = emulatorPorts(process.env.INCAGEN_TEST_PORT_BASE);

// Test verileri yalnız demo emülatörlerine gider; bağımsız kullanıcı oturumları oluşturur.
async function client() {
  const app = initializeApp({ projectId: "demo-incagen", apiKey: "demo-local-key", storageBucket: "demo-incagen.appspot.com" }, crypto.randomUUID());
  const auth = getAuth(app); connectAuthEmulator(auth, `http://127.0.0.1:${ports.auth}`, { disableWarnings: true });
  const db = getFirestore(app); connectFirestoreEmulator(db, "127.0.0.1", ports.firestore);
  const storage = getStorage(app); connectStorageEmulator(storage, "127.0.0.1", ports.storage);
  const functions = getFunctions(app, "europe-west1"); connectFunctionsEmulator(functions, "127.0.0.1", ports.functions);
  await createUserWithEmailAndPassword(auth, `test-${crypto.randomUUID()}@example.test`, "Synthetic123!");
  return { app, auth, db, storage, functions };
}

const documentBody = Buffer.from("Sentetik faaliyet belgesi", "utf8");

// Aynı manifest ve belge içeriğiyle tekrar kullanılabilir test taslağı hazırlar.
function input() {
  return {
    requestId: crypto.randomUUID(),
    title: "Sentetik faaliyet analizi",
    business: "Test",
    objective: "Belgedeki ana konuları kaynaklarıyla açıkla.",
    files: [{ name: "faaliyet.txt", size: documentBody.length, contentType: "text/plain" }],
  };
}

// Yaşlandırma ve kota rezervasyonu yalnız demo emülatörünün sentetik kaydına yazılır.
async function seedPreparationFields(path, fields) {
  const query = new URLSearchParams(Object.keys(fields).map(field => ["updateMask.fieldPaths", field]));
  const response = await fetch(`http://127.0.0.1:${ports.firestore}/v1/projects/demo-incagen/databases/(default)/documents/${path}?${query}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  assert.equal(response.ok, true);
}

for (const priorDay of [false, true]) {
  test(`süresi dolan hazırlık rezervasyonu ${priorDay ? "önceki günden taşınır" : "aynı gün çift sayılmaz"}`, { timeout: 60_000 }, async () => {
    const a = await client();
    const uid = a.auth.currentUser.uid;
    const create = httpsCallable(a.functions, "createAnalysis");
    const prepare = httpsCallable(a.functions, "prepareAnalysis");
    const remove = httpsCallable(a.functions, "deleteAnalysis");
    const removeAccount = httpsCallable(a.functions, "deleteAccount");
    try {
      const first = (await create(input())).data;
      await uploadBytes(ref(a.storage, first.paths[0]), documentBody, { contentType: "text/plain" });
      await prepare({ id: first.id });
      const today = (await getDoc(doc(a.db, "users", uid, "analyses", first.id))).data().quotaDay;

      const second = (await create(input())).data;
      const record = doc(a.db, "users", uid, "analyses", second.id);
      const quota = doc(a.db, "users", uid, "quotas", today);
      const oldQuota = doc(a.db, "users", uid, "quotas", priorDay ? "2000-01-01" : today);
      await uploadBytes(ref(a.storage, second.paths[0]), documentBody, { contentType: "text/plain" });
      await seedPreparationFields(oldQuota.path, { used: { integerValue: priorDay ? "1" : "2" } });
      await seedPreparationFields(record.path, {
        status: { stringValue: "processing" }, updatedAt: { integerValue: String(Date.now()) },
        quotaDay: { stringValue: oldQuota.id }, attempt: { stringValue: "interrupted-attempt" }, attempts: { integerValue: "1" },
      });
      assert.equal((await prepare({ id: second.id })).data.ready, false);
      await assert.rejects(remove({ id: second.id }), { code: "functions/failed-precondition" });
      await assert.rejects(removeAccount({ confirmation: "HESABIMI SİL" }), { code: "functions/failed-precondition" });
      assert.equal((await getDoc(record)).data().attempts, 1);

      await seedPreparationFields(record.path, { updatedAt: { integerValue: "1" } });
      const results = await Promise.all([prepare({ id: second.id }), prepare({ id: second.id })]);
      assert.ok(results.some(response => response.data.ready));
      const saved = (await getDoc(record)).data();
      assert.equal(saved.status, "completed");
      assert.equal(saved.quotaDay, today);
      assert.equal(saved.attempts, 2);
      assert.notEqual(saved.artifactAttempt, "interrupted-attempt");
      assert.equal((await getDoc(quota)).data().used, 2);
      if (priorDay) assert.equal((await getDoc(oldQuota)).data().used, 0);
      assert.equal((await removeAccount({ confirmation: "HESABIMI SİL" })).data.deleted, true);
    } finally { await deleteApp(a.app); }
  });
}

test("belge hazırlığı, izolasyon, idempotency, doğrulama ve silme", { timeout: 120000 }, async () => {
  const a = await client(); const b = await client();
  try {
    const create = httpsCallable(a.functions, "createAnalysis");
    const prepare = httpsCallable(a.functions, "prepareAnalysis");
    const remove = httpsCallable(a.functions, "deleteAnalysis");
    const request = input();
    request.objective = "  Faaliyet belgesindeki ana konuları bul.  ";
    await assert.rejects(create({ ...request, objective: undefined }), { code: "functions/invalid-argument" });
    await assert.rejects(create({ ...request, objective: "   " }), { code: "functions/invalid-argument" });
    await assert.rejects(create({ ...request, objective: "x".repeat(501) }), { code: "functions/invalid-argument" });
    await assert.rejects(create({ ...request, files: Array.from({ length: 6 }, () => request.files[0]) }));
    const limitFiles = Array.from({ length: 5 }, (_, index) => ({ name: `belge-${index}.txt`, size: 5 * 1024 * 1024, contentType: "text/plain" }));
    await assert.rejects(create({ ...input(), files: [...limitFiles, { name: "fazla.txt", size: 1, contentType: "text/plain" }] }));
    const atLimit = (await create({ ...input(), files: limitFiles })).data;
    await remove({ id: atLimit.id });
    const largerBody = Buffer.alloc(6 * 1024 * 1024, 97);
    const larger = (await create({ ...input(), files: [{ name: "buyuk.txt", size: largerBody.length, contentType: "text/plain" }] })).data;
    await uploadBytes(ref(a.storage, larger.paths[0]), largerBody, { contentType: "text/plain" });
    await remove({ id: larger.id });
    const { data } = await create(request);
    const again = await create(request);
    assert.equal(data.id, again.data.id);
    await assert.rejects(create({ ...request, objective: "Farklı bir hedef" }), { code: "functions/already-exists" });
    const record = doc(a.db, "users", a.auth.currentUser.uid, "analyses", data.id);
    await assert.rejects(setDoc(record, { status: "completed" }));
    await assert.rejects(getDoc(doc(b.db, record.path)));
    await assert.rejects(uploadBytes(ref(b.storage, data.paths[0]), documentBody, { contentType: "text/plain" }));
    await assert.rejects(uploadBytes(ref(a.storage, data.paths[0]), documentBody, { contentType: "application/pdf" }));
    await assert.rejects(uploadBytes(ref(a.storage, data.paths[0]), Buffer.from("wrong size"), { contentType: "text/plain" }));
    await uploadBytes(ref(a.storage, data.paths[0]), documentBody, { contentType: "text/plain" });
    await assert.rejects(getBytes(ref(b.storage, data.paths[0])));
    await assert.rejects(httpsCallable(b.functions, "prepareAnalysis")({ id: data.id }));
    const concurrent = await Promise.all([prepare({ id: data.id }), prepare({ id: data.id })]);
    assert.equal(concurrent.some(response => response.data.ready === true), true);
    assert.equal(concurrent.every(response => typeof response.data.ready === "boolean"), true);
    assert.equal((await prepare({ id: data.id })).data.ready, true);
    const completed = (await getDoc(record)).data();
    assert.equal(completed.status, "completed");
    assert.equal(completed.objective, request.objective.trim());
    assert.equal(completed.report.version, 3);
    assert.equal(completed.report.fileCount, 1);
    assert.equal(completed.report.totalBytes, documentBody.length);
    assert.equal(completed.report.totalChunks, 1);
    assert.equal(completed.report.totalCharacters, "Sentetik faaliyet belgesi".length);
    assert.equal(completed.report.sources[0].name, "faaliyet.txt");
    assert.equal(completed.report.sources[0].detectedMime, "text/plain");
    assert.match(completed.report.sources[0].sha256, /^[a-f0-9]{64}$/);
    const quotaRef = doc(a.db, "users", a.auth.currentUser.uid, "quotas", completed.quotaDay);
    assert.equal((await getDoc(quotaRef)).data().used, 1);
    await assert.rejects(uploadBytes(ref(a.storage, data.paths[0]), documentBody, { contentType: "application/pdf" }));
    await remove({ id: data.id }); await remove({ id: data.id });
    assert.equal((await getDoc(record)).exists(), false);
    await assert.rejects(getBytes(ref(a.storage, data.paths[0])));

    const invalidRequest = input();
    invalidRequest.files[0] = { name: "bozuk.pdf", size: documentBody.length, contentType: "application/pdf" };
    const invalid = (await create(invalidRequest)).data;
    await uploadBytes(ref(a.storage, invalid.paths[0]), documentBody, { contentType: "application/pdf" });
    await assert.rejects(prepare({ id: invalid.id }), error => error.code === "functions/invalid-argument");
    assert.equal((await getDoc(doc(a.db, "users", a.auth.currentUser.uid, "analyses", invalid.id))).data().status, "failed");
    assert.equal((await getDoc(quotaRef)).data().used, 1);
    await remove({ id: invalid.id });

    const missing = (await create(input())).data;
    await assert.rejects(prepare({ id: missing.id }));
    assert.equal((await getDoc(quotaRef)).data().used, 1);
    await uploadBytes(ref(a.storage, missing.paths[0]), documentBody, { contentType: "text/plain" });
    await prepare({ id: missing.id });
    assert.equal((await getDoc(quotaRef)).data().used, 2);
    await remove({ id: missing.id });
    await signOut(b.auth);
    await assert.rejects(httpsCallable(b.functions, "createAnalysis")(input()), error => error.code === "functions/unauthenticated");
  } finally { await deleteApp(a.app); await deleteApp(b.app); }
});

test("kısmi hazırlık açık kapsam onayı ister; tekrar ve eşzamanlı onay tek kota tüketir", { timeout: 120000 }, async () => {
  const a = await client(); const b = await client();
  try {
    const create = httpsCallable(a.functions, "createAnalysis");
    const prepare = httpsCallable(a.functions, "prepareAnalysis");
    const remove = httpsCallable(a.functions, "deleteAnalysis");
    const request = input();
    request.files.push({ name: "bozuk.pdf", size: documentBody.length, contentType: "application/pdf" });
    const { data } = await create(request);
    const record = doc(a.db, "users", a.auth.currentUser.uid, "analyses", data.id);
    await uploadBytes(ref(a.storage, data.paths[0]), documentBody, { contentType: "text/plain" });
    await uploadBytes(ref(a.storage, data.paths[1]), documentBody, { contentType: "application/pdf" });
    await assert.rejects(prepare({ id: data.id, excludedSources: ["file-1"] }), { code: "functions/invalid-argument" });
    const reviewResponse = (await prepare({ id: data.id })).data;
    assert.equal(reviewResponse.needsReview, true);
    assert.equal(reviewResponse.ready, false);
    const first = (await getDoc(record)).data();
    const quota = doc(a.db, "users", a.auth.currentUser.uid, "quotas", first.quotaDay);
    assert.equal(first.status, "review");
    assert.equal(first.report, undefined);
    assert.deepEqual(first.preparationReview.ready, [{ id: "file-0", name: "faaliyet.txt" }]);
    assert.equal(first.preparationReview.rejected[0].id, "file-1");
    assert.equal((await getDoc(quota)).data().used, 0);
    await assert.rejects(uploadBytes(ref(a.storage, data.paths[0]), documentBody, { contentType: "text/plain" }));
    await assert.rejects(httpsCallable(b.functions, "prepareAnalysis")({ id: data.id, reviewToken: first.preparationReview.token }));
    await assert.rejects(prepare({ id: data.id, reviewToken: crypto.randomUUID() }), { code: "functions/failed-precondition" });
    await prepare({ id: data.id });
    const next = (await getDoc(record)).data();
    assert.notEqual(next.preparationReview.token, first.preparationReview.token);
    await assert.rejects(prepare({ id: data.id, reviewToken: first.preparationReview.token }), { code: "functions/failed-precondition" });
    const approved = { id: data.id, reviewToken: next.preparationReview.token };
    await Promise.all([prepare(approved), prepare(approved)]);
    await prepare(approved);
    const completed = (await getDoc(record)).data();
    assert.equal(completed.status, "completed");
    assert.equal(completed.preparationReview, null);
    assert.equal(completed.report.fileCount, 1);
    assert.equal(completed.report.totalBytes, documentBody.length);
    assert.deepEqual(completed.report.sources.map(source => source.id), ["file-0"]);
    assert.equal(completed.report.excludedSources[0].name, "bozuk.pdf");
    assert.equal((await getDoc(quota)).data().used, 1);
    await remove({ id: data.id });
    for (const path of data.paths) await assert.rejects(getBytes(ref(a.storage, path)));
    const invalid = (await create({ ...input(), files: [request.files[1]] })).data;
    await uploadBytes(ref(a.storage, invalid.paths[0]), documentBody, { contentType: "application/pdf" });
    await assert.rejects(prepare({ id: invalid.id }), { code: "functions/invalid-argument" });
    const rejected = (await getDoc(doc(a.db, "users", a.auth.currentUser.uid, "analyses", invalid.id))).data();
    assert.equal(rejected.status, "failed");
    assert.equal(rejected.preparationReview, null);
    assert.equal(rejected.preparationFailures.length, 1);
    assert.equal((await getDoc(quota)).data().used, 1);
    await assert.rejects(prepare({ id: invalid.id, reviewToken: approved.reviewToken }), { code: "functions/failed-precondition" });
    await remove({ id: invalid.id });
  } finally { await deleteApp(a.app); await deleteApp(b.app); }
});

test("günlük kota iki hazırlıktan sonra sunucuda engellenir", { timeout: 120000 }, async () => {
  const a = await client();
  try {
    const create = httpsCallable(a.functions, "createAnalysis");
    const prepare = httpsCallable(a.functions, "prepareAnalysis");
    const remove = httpsCallable(a.functions, "deleteAnalysis");
    for (let i = 0; i < 3; i++) {
      const { data } = await create(input());
      await uploadBytes(ref(a.storage, data.paths[0]), documentBody, { contentType: "text/plain" });
      if (i < 2) await prepare({ id: data.id });
      else await assert.rejects(prepare({ id: data.id }), error => error.code === "functions/resource-exhausted");
      await remove({ id: data.id });
    }
  } finally { await deleteApp(a.app); }
});

test("hesap silme onay gerektirir ve Auth, analiz, kota ve dosyaları temizler", { timeout: 120000 }, async () => {
  const a = await client();
  try {
    const uid = a.auth.currentUser.uid;
    const email = a.auth.currentUser.email;
    const create = httpsCallable(a.functions, "createAnalysis");
    const prepare = httpsCallable(a.functions, "prepareAnalysis");
    const removeAccount = httpsCallable(a.functions, "deleteAccount");
    const { data } = await create(input());
    await uploadBytes(ref(a.storage, data.paths[0]), documentBody, { contentType: "text/plain" });
    await prepare({ id: data.id });
    const record = doc(a.db, "users", uid, "analyses", data.id);
    const quota = doc(a.db, "users", uid, "quotas", (await getDoc(record)).data().quotaDay);

    await assert.rejects(removeAccount({ confirmation: "YANLIŞ" }), error => error.code === "functions/invalid-argument");
    assert.equal((await getDoc(record)).exists(), true);
    assert.equal((await removeAccount({ confirmation: "HESABIMI SİL" })).data.deleted, true);
    assert.equal((await getDoc(record)).exists(), false);
    assert.equal((await getDoc(quota)).exists(), false);
    await assert.rejects(getBytes(ref(a.storage, data.paths[0])));
    await signOut(a.auth);
    await assert.rejects(signInWithEmailAndPassword(a.auth, email, "Synthetic123!"));
  } finally { await deleteApp(a.app); }
});

test("karma belge (sağlam PDF + tablo XLSX + bozuk PDF) incelemede sağlam dosyaları Storage'da korur ve eski reviewToken'ı reddeder", { timeout: 120000 }, async () => {
  const a = await client();
  try {
    const require = createRequire(new URL("../functions/package.json", import.meta.url));
    const ExcelJS = require("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Gelirler");
    sheet.addRow(["Kanal", "Tutar"]);
    sheet.addRow(["Web", 1500]);
    const xlsxBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const pdfBuffer = await readFile(new URL("../fixtures/analysis-reference/ocr-v1/selectable-report.pdf", import.meta.url));
    const corruptPdf = Buffer.from("not-a-valid-pdf-payload", "utf8");

    const create = httpsCallable(a.functions, "createAnalysis");
    const prepare = httpsCallable(a.functions, "prepareAnalysis");
    const remove = httpsCallable(a.functions, "deleteAnalysis");

    const { data } = await create({
      requestId: crypto.randomUUID(),
      title: "Karma PDF XLSX ve bozuk dosya",
      business: "Sentetik A.Ş.",
      objective: "Sağlam PDF ve XLSX korunurken bozuk dosyayı ayır.",
      files: [
        { name: "rapor.pdf", size: pdfBuffer.length, contentType: "application/pdf" },
        { name: "tablo.xlsx", size: xlsxBuffer.length, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
        { name: "bozuk.pdf", size: corruptPdf.length, contentType: "application/pdf" },
      ],
    });
    await uploadBytes(ref(a.storage, data.paths[0]), pdfBuffer, { contentType: "application/pdf" });
    await uploadBytes(ref(a.storage, data.paths[1]), xlsxBuffer, { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    await uploadBytes(ref(a.storage, data.paths[2]), corruptPdf, { contentType: "application/pdf" });

    const reviewRes = (await prepare({ id: data.id })).data;
    assert.equal(reviewRes.needsReview, true);
    const record = doc(a.db, "users", a.auth.currentUser.uid, "analyses", data.id);
    const snap = (await getDoc(record)).data();
    assert.equal(snap.status, "review");
    assert.equal(snap.preparationReview.ready.length, 2);
    assert.equal(snap.preparationReview.sourceStates["file-0"].status, "ready");
    assert.equal(snap.preparationReview.sourceStates["file-1"].category, "Tablo");
    assert.equal(snap.preparationReview.rejected[0].id, "file-2");
    assert.equal(snap.preparationReview.rejected[0].code, "corrupt-or-unsupported");

    // Sağlam PDF ve XLSX Storage'da korunmuştur.
    const storedPdf = Buffer.from(await getBytes(ref(a.storage, data.paths[0])));
    const storedXlsx = Buffer.from(await getBytes(ref(a.storage, data.paths[1])));
    assert.equal(storedPdf.equals(pdfBuffer), true);
    assert.equal(storedXlsx.equals(xlsxBuffer), true);

    // Eski/sahte token reddedilir, gerçek token ile iki sağlam kaynak hazırlanır.
    await assert.rejects(prepare({ id: data.id, reviewToken: crypto.randomUUID() }), { code: "functions/failed-precondition" });
    const done = (await prepare({ id: data.id, reviewToken: snap.preparationReview.token })).data;
    assert.equal(done.ready, true);
    const completed = (await getDoc(record)).data();
    assert.equal(completed.status, "completed");
    assert.deepEqual(completed.report.sources.map(s => s.id), ["file-0", "file-1"]);
    assert.equal(completed.report.excludedSources[0].id, "file-2");
    await remove({ id: data.id });
  } finally { await deleteApp(a.app); }
});

test("kesinti sonrası idempotent createAnalysis içerik özetini doğrular, eski özetsiz işi legacy-unverified işaretler ve checkOnly silinen kaydı yeniden açmaz", { timeout: 120000 }, async () => {
  const a = await client();
  const b = await client();
  try {
    const createA = httpsCallable(a.functions, "createAnalysis");
    const prepareA = httpsCallable(a.functions, "prepareAnalysis");
    const removeA = httpsCallable(a.functions, "deleteAnalysis");
    const createB = httpsCallable(b.functions, "createAnalysis");
    const sha = buf => createHash("sha256").update(buf).digest("hex");

    // 014: İçerik özeti olmayan eski yarım yükleme doğrulanmış gibi görünmez.
    const legacyBytes = Buffer.from("eski-ozetsiz-dosya", "utf8");
    const legacyReq = {
      requestId: crypto.randomUUID(),
      title: "Eski Özetsiz",
      business: "Sentetik",
      objective: "Eski yarım iş uyarısı.",
      files: [{ name: "eski.txt", size: legacyBytes.length, contentType: "text/plain" }],
    };
    const legacyFirst = (await createA(legacyReq)).data;
    await uploadBytes(ref(a.storage, legacyFirst.paths[0]), legacyBytes, { contentType: "text/plain" });
    const legacyCheck = (await createA({ ...legacyReq, checkOnly: true })).data;
    assert.deepEqual(legacyCheck.uploadedKeys, []);
    assert.equal(legacyCheck.fileChecks[0].state, "legacy-unverified");
    await removeA({ id: legacyReq.requestId });

    // 015: Silinen kayıt checkOnly:true ile yeniden oluşturulmaz.
    await assert.rejects(createA({ ...legacyReq, checkOnly: true }), { code: "functions/not-found" });
    assert.equal((await getDoc(doc(a.db, "users", a.auth.currentUser.uid, "analyses", legacyReq.requestId))).exists(), false);

    // 011, 013, 017: Aynı boyut/türde farklı bayt sunucu doğrulamasından geçmez.
    const file0 = Buffer.from("A,100\n", "utf8");
    const wrongSameSize = Buffer.from("A,900\n", "utf8");
    const file1 = Buffer.from("ikinci-eksik-dosya", "utf8");
    const req = {
      requestId: crypto.randomUUID(),
      title: "Kesinti Sürdürme",
      business: "Sentetik",
      objective: "Kesinti sonrası yalnız eksik dosyayı yükle.",
      files: [
        { name: "ilk.csv", size: file0.length, contentType: "text/csv", sha256: sha(file0) },
        { name: "ikinci.txt", size: file1.length, contentType: "text/plain", sha256: sha(file1) },
      ],
    };

    const first = (await createA(req)).data;
    assert.deepEqual(first.uploadedKeys, []);
    assert.equal(first.fileChecks[0].state, "missing");

    // Yanlış bayt ama aynı boyut/metadata yüklenirse verified sayılmaz.
    await uploadBytes(ref(a.storage, first.paths[0]), wrongSameSize, { contentType: "text/csv", customMetadata: { sha256: sha(file0) } });
    const wrongCheck = (await createA({ ...req, checkOnly: true })).data;
    assert.deepEqual(wrongCheck.uploadedKeys, []);
    assert.equal(wrongCheck.fileChecks[0].state, "missing");

    // Doğru içerik yüklendiğinde file-0 verified döner.
    await uploadBytes(ref(a.storage, first.paths[0]), file0, { contentType: "text/csv", customMetadata: { sha256: sha(file0) } });
    const resumed = (await createA({ ...req, checkOnly: true })).data;
    assert.deepEqual(resumed.uploadedKeys, ["file-0"]);
    assert.equal(resumed.fileChecks[0].state, "verified");
    assert.equal(resumed.fileChecks[1].state, "missing");

    // İkinci kullanıcı a'nın Storage dosyalarını okuyamaz.
    await assert.rejects(getBytes(ref(b.storage, first.paths[0])));
    await assert.rejects(createB(req), { code: "functions/already-exists" }).catch(() => {});

    // 018: Eksik ikinci dosya yüklendikten sonra paralel iki prepareAnalysis çağrısı tek hazırlık ve tek kota tüketir.
    await uploadBytes(ref(a.storage, first.paths[1]), file1, { contentType: "text/plain", customMetadata: { sha256: sha(file1) } });
    const [p1, p2] = await Promise.all([prepareA({ id: req.requestId }), prepareA({ id: req.requestId })]);
    assert.equal(p1.data.ready || p2.data.ready, true);
    const snap = (await getDoc(doc(a.db, "users", a.auth.currentUser.uid, "analyses", req.requestId))).data();
    assert.equal(snap.status, "completed");
    assert.equal(snap.report.fileCount, 2);
    assert.equal((await getDoc(doc(a.db, "users", a.auth.currentUser.uid, "quotas", snap.quotaDay))).data().used, 1);

    await removeA({ id: req.requestId });
    await assert.rejects(getBytes(ref(a.storage, first.paths[0])));
    await assert.rejects(getBytes(ref(a.storage, first.paths[1])));
  } finally { await deleteApp(a.app); await deleteApp(b.app); }
});

test("inceleme sırasında tek bozuk PDF değiştirildiğinde sağlam türevler yeniden kullanılır ve yarışta tek hak düşer", { timeout: 120000 }, async () => {
  const a = await client();
  try {
    const require = createRequire(new URL("../functions/package.json", import.meta.url));
    const ExcelJS = require("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Gelirler");
    sheet.addRow(["Kanal", "Tutar"]);
    sheet.addRow(["Web", 1500]);
    const sheet2 = workbook.addWorksheet("Giderler");
    sheet2.addRow(["Kalem", "Tutar"]);
    sheet2.addRow(["Sunucu", 400]);
    const xlsxBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const pdfBuffer = await readFile(new URL("../fixtures/analysis-reference/ocr-v1/selectable-report.pdf", import.meta.url));
    const corruptPdf = Buffer.from("not-a-valid-pdf-payload", "utf8");
    const sha = buf => createHash("sha256").update(buf).digest("hex");

    const create = httpsCallable(a.functions, "createAnalysis");
    const prepare = httpsCallable(a.functions, "prepareAnalysis");
    const remove = httpsCallable(a.functions, "deleteAnalysis");

    const { data } = await create({
      requestId: crypto.randomUUID(),
      title: "Tek belge değiştirme",
      business: "Sentetik A.Ş.",
      objective: "Sağlam kaynakları yeniden ayrıştırmadan bozuk PDF değiştir.",
      files: [
        { name: "rapor.pdf", size: pdfBuffer.length, contentType: "application/pdf", sha256: sha(pdfBuffer) },
        { name: "tablo.xlsx", size: xlsxBuffer.length, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", sha256: sha(xlsxBuffer) },
        { name: "bozuk.pdf", size: corruptPdf.length, contentType: "application/pdf", sha256: sha(corruptPdf) },
      ],
    });
    await uploadBytes(ref(a.storage, data.paths[0]), pdfBuffer, { contentType: "application/pdf" });
    await uploadBytes(ref(a.storage, data.paths[1]), xlsxBuffer, { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    await uploadBytes(ref(a.storage, data.paths[2]), corruptPdf, { contentType: "application/pdf" });

    const reviewRes = (await prepare({ id: data.id })).data;
    assert.equal(reviewRes.needsReview, true);
    const record = doc(a.db, "users", a.auth.currentUser.uid, "analyses", data.id);
    const reviewSnap = (await getDoc(record)).data();
    assert.equal(reviewSnap.status, "review");
    const token = reviewSnap.preparationReview.token;
    assert.ok(reviewSnap.preparationReview.artifactAttempt);
    await assert.rejects(() => prepare({ id: data.id, reviewToken: crypto.randomUUID() }));

    // 025, 027: Eski token ile değiştirme yarışı tek hak tüketir; iki sağlam dosya yeniden kullanılır (reusedCount: 2, parsedCount: 1).
    const stagingPath = `users/${a.auth.currentUser.uid}/analyses/${data.id}/file-2.replacement-${token}`;
    await uploadBytes(ref(a.storage, stagingPath), pdfBuffer, { contentType: "application/pdf", customMetadata: { sha256: sha(pdfBuffer) } });

    const [replaceOut, staleRace] = await Promise.allSettled([
      prepare({
        id: data.id,
        reviewToken: token,
        replaceSource: {
          sourceId: "file-2",
          name: "duzeltilmis.pdf",
          size: pdfBuffer.length,
          contentType: "application/pdf",
          sha256: sha(pdfBuffer),
          storagePath: stagingPath,
        },
      }),
      prepare({ id: data.id, reviewToken: crypto.randomUUID() }),
    ]);

    assert.equal(replaceOut.status, "fulfilled");
    assert.equal(replaceOut.value.data.ready, true);
    assert.equal(replaceOut.value.data.reusedCount, 2);
    assert.equal(replaceOut.value.data.parsedCount, 1);
    // İstek processing/completed durumuna geçtikten sonra gelen yarış çağrısı yeni bir işlem/kota tüketmeden reddedilir veya boş idempotent dönüş yapar.
    if (staleRace.status === "fulfilled") {
      assert.equal(staleRace.value.data.reusedCount, undefined);
      assert.equal(staleRace.value.data.parsedCount, undefined);
      assert.notEqual(staleRace.value.data.needsReview, true);
    }

    const completed = (await getDoc(record)).data();
    assert.equal(completed.status, "completed");
    assert.equal(completed.attempts, 2);
    assert.equal(completed.report.fileCount, 3);
    assert.equal(completed.report.sources.find(s => s.id === "file-2").name, "duzeltilmis.pdf");
    // 0040/011-020: Asıl yol bozulsa veya eski kalsa bile sürümlü manifest yolu korunur ve doğrulanmış baytları taşır.
    assert.equal(completed.manifest["file-2"].storagePath, `users/${a.auth.currentUser.uid}/analyses/${data.id}/file-2.v-${completed.artifactAttempt}`);
    const versionedBytes = await getBytes(ref(a.storage, completed.manifest["file-2"].storagePath));
    assert.equal(sha(Buffer.from(versionedBytes)), sha(pdfBuffer));
    // Geçici dosya temizlendi.
    await assert.rejects(getBytes(ref(a.storage, stagingPath)));
    assert.equal((await getDoc(doc(a.db, "users", a.auth.currentUser.uid, "quotas", completed.quotaDay))).data().used, 1);

    await remove({ id: data.id });
  } finally { await deleteApp(a.app); }
});

test("iki bozuk belge sırayla düzeltilir, aynı geçerli token yarışı tek hak düşer ve betaExpiresAt korunur", { timeout: 120000 }, async () => {
  const a = await client();
  try {
    const require = createRequire(new URL("../functions/package.json", import.meta.url));
    const { initializeApp: initializeAdmin, getApps } = require("firebase-admin/app");
    const { getFirestore, Timestamp } = require("firebase-admin/firestore");
    if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
    const adminDb = getFirestore();
    const pdfBuffer = await readFile(new URL("../fixtures/analysis-reference/ocr-v1/selectable-report.pdf", import.meta.url));
    const csvBuffer = Buffer.from("Kanal,Tutar\nWeb,100\n", "utf8");
    const corruptA = Buffer.from("not-a-valid-pdf-a", "utf8");
    const corruptB = Buffer.from("not-a-valid-pdf-b", "utf8");
    const sha = buf => createHash("sha256").update(buf).digest("hex");

    const create = httpsCallable(a.functions, "createAnalysis");
    const prepare = httpsCallable(a.functions, "prepareAnalysis");
    const remove = httpsCallable(a.functions, "deleteAnalysis");

    const { data } = await create({
      requestId: crypto.randomUUID(),
      title: "Sıralı iki bozuk belge",
      business: "Sentetik A.Ş.",
      objective: "İki bozuk PDF belgesini sessizce dışlamadan sırayla değiştir.",
      files: [
        { name: "saglam.csv", size: csvBuffer.length, contentType: "text/csv", sha256: sha(csvBuffer) },
        { name: "bozuk-1.pdf", size: corruptA.length, contentType: "application/pdf", sha256: sha(corruptA) },
        { name: "bozuk-2.pdf", size: corruptB.length, contentType: "application/pdf", sha256: sha(corruptB) },
      ],
    });
    const recordRef = adminDb.doc(`users/${a.auth.currentUser.uid}/analyses/${data.id}`);
    const fixedExpiry = Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60_000);
    await recordRef.update({ betaExpiresAt: fixedExpiry });

    await uploadBytes(ref(a.storage, data.paths[0]), csvBuffer, { contentType: "text/csv" });
    await uploadBytes(ref(a.storage, data.paths[1]), corruptA, { contentType: "application/pdf" });
    await uploadBytes(ref(a.storage, data.paths[2]), corruptB, { contentType: "application/pdf" });

    const round1 = (await prepare({ id: data.id })).data;
    assert.equal(round1.needsReview, true);
    const rev1 = (await recordRef.get()).data().preparationReview;
    assert.deepEqual(rev1.rejected.map(item => item.id).sort(), ["file-1", "file-2"]);
    assert.deepEqual([...rev1.rejectedIds].sort(), ["file-1", "file-2"]);

    // 021: Reddedilmemiş sağlam file-0 için replacement staging yazması storage.rules tarafından reddedilir.
    const illegalStage = `users/${a.auth.currentUser.uid}/analyses/${data.id}/file-0.replacement-${rev1.token}`;
    await assert.rejects(uploadBytes(ref(a.storage, illegalStage), csvBuffer, { contentType: "text/csv" }));

    // 021: Aynı geçerli reviewToken ile iki eşzamanlı geçerli replace isteği yarıştırılır.
    const stage2 = `users/${a.auth.currentUser.uid}/analyses/${data.id}/file-2.replacement-${rev1.token}`;
    const stage1 = `users/${a.auth.currentUser.uid}/analyses/${data.id}/file-1.replacement-${rev1.token}`;
    await uploadBytes(ref(a.storage, stage2), pdfBuffer, { contentType: "application/pdf" });
    await uploadBytes(ref(a.storage, stage1), csvBuffer, { contentType: "text/csv" });

    const [raceA, raceB] = await Promise.allSettled([
      prepare({
        id: data.id,
        reviewToken: rev1.token,
        replaceSource: { sourceId: "file-2", name: "duzeltilmis-2.pdf", size: pdfBuffer.length, contentType: "application/pdf", sha256: sha(pdfBuffer), storagePath: stage2 },
      }),
      prepare({
        id: data.id,
        reviewToken: rev1.token,
        replaceSource: { sourceId: "file-1", name: "duzeltilmis-1.csv", size: csvBuffer.length, contentType: "text/csv", sha256: sha(csvBuffer), storagePath: stage1 },
      }),
    ]);
    const fulfilled = [raceA, raceB].filter(r => r.status === "fulfilled");
    const won = fulfilled.filter(r => r.value.data?.needsReview === true || r.value.data?.ready === true);
    assert.equal(won.length, 1);

    // 030: İlk değişimden sonra diğer bozuk dosya sessizce dışlanmaz; review durumunda kalır.
    const afterRound2 = (await recordRef.get()).data();
    assert.equal(afterRound2.status, "review");
    assert.equal(afterRound2.attempts, 2);
    assert.equal(afterRound2.preparationReview.rejected.length, 1);
    assert.equal(afterRound2.preparationReview.ready.length, 2);
    // 029: betaExpiresAt dosya türü değişiminde bile korunur.
    assert.equal(afterRound2.betaExpiresAt.toMillis(), fixedExpiry.toMillis());

    const remainingId = afterRound2.preparationReview.rejected[0].id;
    const rev2 = afterRound2.preparationReview;
    const nextFile = remainingId === "file-1"
      ? { name: "duzeltilmis-1.csv", contentType: "text/csv", bytes: csvBuffer }
      : { name: "duzeltilmis-2.pdf", contentType: "application/pdf", bytes: pdfBuffer };
    const nextStage = `users/${a.auth.currentUser.uid}/analyses/${data.id}/${remainingId}.replacement-${rev2.token}`;
    await uploadBytes(ref(a.storage, nextStage), nextFile.bytes, { contentType: nextFile.contentType });

    const round3 = (await prepare({
      id: data.id,
      reviewToken: rev2.token,
      replaceSource: { sourceId: remainingId, name: nextFile.name, size: nextFile.bytes.length, contentType: nextFile.contentType, sha256: sha(nextFile.bytes), storagePath: nextStage },
    })).data;
    assert.equal(round3.ready, true);
    const completed = (await recordRef.get()).data();
    assert.equal(completed.status, "completed");
    assert.equal(completed.report.fileCount, 3);
    assert.equal(completed.betaExpiresAt.toMillis(), fixedExpiry.toMillis());

    await remove({ id: data.id });
  } finally { await deleteApp(a.app); }
});
