import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from "firebase/auth";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";
import { getStorage, connectStorageEmulator, ref, uploadBytes } from "firebase/storage";
import { emulatorPorts } from "../src/lib/emulator-ports.ts";

const ports = emulatorPorts(process.env.INCAGEN_TEST_PORT_BASE);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp: initializeAdmin, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage: getAdminStorage } = require("firebase-admin/storage");

function hasLocalOcrEngine() {
  if (process.platform === "darwin") {
    const res = spawnSync("swift", ["--version"], { encoding: "utf8", timeout: 3000 });
    return res.status === 0;
  }
  const res = spawnSync("tesseract", ["--version"], { encoding: "utf8", timeout: 3000 });
  return res.status === 0;
}

async function client() {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? "", /^127\.0\.0\.1:/);
  const app = initializeApp({ projectId: "demo-incagen", apiKey: "demo-key", storageBucket: "demo-incagen.appspot.com" }, crypto.randomUUID());
  const auth = getAuth(app); connectAuthEmulator(auth, `http://127.0.0.1:${ports.auth}`, { disableWarnings: true });
  const functions = getFunctions(app, "europe-west1"); connectFunctionsEmulator(functions, "127.0.0.1", ports.functions);
  const storage = getStorage(app); connectStorageEmulator(storage, "127.0.0.1", ports.storage);
  await createUserWithEmailAndPassword(auth, `localsum-${crypto.randomUUID()}@example.test`, "Synthetic123!");
  return { app, auth, functions, storage, call: (name, data) => httpsCallable(functions, name, { timeout: 180000 })(data) };
}

test("yerel emülatör kaynaklı özet idempotent saklanır, SHA-256 ve ikinci hesap izolasyonunu korur ve silmede temizlenir", { timeout: 180000 }, async () => {
  if (!getApps().length) initializeAdmin({ projectId: "demo-incagen", storageBucket: "demo-incagen.appspot.com" });
  const own = await client(), other = await client();
  const db = getFirestore();
  const adminBucket = getAdminStorage().bucket("demo-incagen.appspot.com");
  const ocrAvailable = hasLocalOcrEngine();

  const selectablePdf = readFileSync(resolve("fixtures/analysis-reference/ocr-v1/selectable-report.pdf"));
  const txtNote = Buffer.from("Aylık Not\nDanışmanlık geliri Kasım 2026 döneminde 12.400 TRY olarak kaydedildi.", "utf8");
  const files = [
    { name: "selectable-report.pdf", size: selectablePdf.length, contentType: "application/pdf", bytes: selectablePdf },
    { name: "notlar.txt", size: txtNote.length, contentType: "text/plain", bytes: txtNote },
  ];
  if (ocrAvailable) {
    const png = readFileSync(resolve("fixtures/analysis-reference/ocr-v1/screenshot-turkish.png"));
    const blank = readFileSync(resolve("fixtures/analysis-reference/ocr-v1/blank-page.png"));
    files.push(
      { name: "screenshot-turkish.png", size: png.length, contentType: "image/png", bytes: png },
      { name: "blank-page.png", size: blank.length, contentType: "image/png", bytes: blank },
    );
  }

  try {
    const { data: created } = await own.call("createAnalysis", {
      requestId: crypto.randomUUID(),
      title: "Yerel kaynaklı özet testi",
      business: "Sentetik İşletme",
      objective: "Ekim ve Kasım 2026 gelir tutarlarını kaynaklarıyla özetle.",
      files: files.map(({ name, size, contentType }) => ({ name, size, contentType })),
    });
    for (let i = 0; i < files.length; i += 1) {
      await uploadBytes(ref(own.storage, created.paths[i]), files[i].bytes, { contentType: files[i].contentType });
    }
    await own.call("prepareAnalysis", { id: created.id });

    // İki eşzamanlı istek tek sonuç ve tutarlı durum üretir.
    const [r1, r2] = await Promise.all([
      own.call("runLocalGroundedSummary", { id: created.id }),
      own.call("runLocalGroundedSummary", { id: created.id }),
    ]);
    const winner = r1.data.artifact ?? r2.data.artifact;
    assert.ok(winner, "Eşzamanlı çağrılardan biri özeti üretmelidir.");
    assert.equal(winner.provenance.valid, true);
    assert.ok(winner.summary.length >= 2);
    assert.ok(winner.conflicts.some(c => c.kind === "currency-mismatch"));
    if (ocrAvailable) {
      assert.equal(winner.status, "partial");
      assert.ok(winner.omittedSources.some(s => s.fileName === "blank-page.png" && s.reason === "empty-ocr"));
      assert.ok(winner.extractedTexts.some(t => t.fileName === "screenshot-turkish.png" && t.text.includes("11.500 USD")));
    } else {
      assert.equal(winner.status, "ready");
    }

    // Tekrar çağrı mevcut sonucu yeniden kullanır; tablo AI işi veya yeni deneme üretmez.
    const reused = (await own.call("runLocalGroundedSummary", { id: created.id })).data;
    assert.equal(reused.reused, true);
    const recordSnap = (await db.doc(`users/${own.auth.currentUser.uid}/analyses/${created.id}`).get()).data();
    assert.equal(recordSnap.localSummary.attempts, 1);
    assert.equal(recordSnap.ai, undefined);

    // Kaydedilmiş özet yeniden okunur; ikinci kullanıcı reddedilir.
    const saved = (await own.call("getLocalGroundedSummary", { id: created.id })).data;
    assert.equal(saved.artifact.summary.length, winner.summary.length);
    await assert.rejects(other.call("getLocalGroundedSummary", { id: created.id }), { code: "functions/not-found" });

    // Özet cümlesinden kaynak dilimi açılır; bozulmuş SHA-256 ve ikinci kullanıcı reddedilir.
    const firstCite = saved.artifact.summary[0];
    const slice = (await own.call("getLocalSummarySource", {
      id: created.id, sourceId: firstCite.sourceId, expectedSha256: firstCite.sha256, chunkId: firstCite.chunkId,
    })).data;
    assert.equal(slice.sha256, firstCite.sha256);
    assert.ok(slice.text.length > 0);
    await assert.rejects(own.call("getLocalSummarySource", {
      id: created.id, sourceId: firstCite.sourceId, expectedSha256: "f".repeat(64), chunkId: firstCite.chunkId,
    }), { code: "functions/failed-precondition" });
    await assert.rejects(other.call("getLocalSummarySource", {
      id: created.id, sourceId: firstCite.sourceId, expectedSha256: firstCite.sha256, chunkId: firstCite.chunkId,
    }), { code: "functions/not-found" });

    // Üç okuma yolu da değiştirilmiş depolama içeriğini aynı bütünlük denetimiyle reddeder.
    await adminBucket.file(recordSnap.localSummary.artifactPath).save(gzipSync(JSON.stringify({ ...winner, engine: "unexpected" })));
    const corruptReads = await Promise.allSettled([
      own.call("getLocalGroundedSummary", { id: created.id }),
      own.call("runLocalGroundedSummary", { id: created.id }),
      own.call("getLocalSummarySource", { id: created.id, sourceId: firstCite.sourceId, expectedSha256: firstCite.sha256, chunkId: firstCite.chunkId }),
    ]);
    assert.deepEqual(corruptReads.map(result => result.status === "rejected" ? result.reason.code : result.status), [
      "functions/failed-precondition", "functions/failed-precondition", "functions/failed-precondition",
    ]);

    // Eski bir hazırlık nesnesi daha yüksek sıralansa bile yetkili hazırlık sürümü kullanılır.
    const stalePath = `derived/${own.auth.currentUser.uid}/analyses/${created.id}/zz-stale/file-0.json.gz`;
    await adminBucket.file(stalePath).save(gzipSync("{}"));
    const retry = (await own.call("runLocalGroundedSummary", { id: created.id, retry: true })).data;
    assert.equal(retry.artifact.provenance.valid, true);
    assert.equal(retry.artifact.status, winner.status);
    const retriedRecord = (await db.doc(`users/${own.auth.currentUser.uid}/analyses/${created.id}`).get()).data();
    assert.equal(retriedRecord.localSummary.attempts, 2);
    assert.notEqual(retriedRecord.localSummary.artifactPath, recordSnap.localSummary.artifactPath);
    assert.equal((await adminBucket.file(recordSnap.localSummary.artifactPath).exists())[0], false);

    // Analiz silindiğinde özet ve hazırlık nesneleri de temizlenir.
    await own.call("deleteAnalysis", { id: created.id });
    const [remaining] = await adminBucket.getFiles({ prefix: `derived/${own.auth.currentUser.uid}/analyses/${created.id}/` });
    assert.equal(remaining.length, 0);
  } finally {
    await Promise.all([deleteApp(own.app), deleteApp(other.app)]);
  }
});
