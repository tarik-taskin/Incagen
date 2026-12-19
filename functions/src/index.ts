import { createHash, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { z } from "zod";
import { createSchema, getQuotaDay, LIMITS, type CreateAnalysis, type ReportSource, type PreparationFailure, type PreparationFailureCode, type PreparationReview, type PreparationSourceState } from "./contracts";
import { countDocumentCharacters, DocumentParseError, parseDocument } from "./parsing";
import { AI_JOB_LIMITS } from "./analysis/tabular-contract";
import { betaAnalysisExpiry, deleteExpiredBetaAnalyses, deleteOwnedAnalysis } from "./analysis/analysis-deletion";
import { tabularAnalysisAccess } from "./analysis/tabular-rollout";
import { hasActivePreparationLease, PREPARATION_LEASE_MS } from "./preparation-lease";

initializeApp();
const db = getFirestore();
const bucket = getStorage().bucket();
const options = { region: "europe-west1", timeoutSeconds: 300, memory: "1GiB" as const };
const idSchema = z.object({ id: z.string().uuid() }).strict();
const prepareSchema = z.object({ id: z.string().uuid(), reviewToken: z.string().uuid().optional() }).strict();
const deleteAccountSchema = z.object({ confirmation: z.literal("HESABIMI SİL") }).strict();

class FileValidationError extends Error {
  code: PreparationFailureCode;
  constructor(message: string, code: PreparationFailureCode = "corrupt-or-unsupported") {
    super(message);
    this.code = code;
  }
}

// Dosya ayrıştırma hatasını kullanıcıya farklı eylem sunacak sınırlı neden koduna eşler.
function classifyPreparationFailure(reason: string): PreparationFailureCode {
  if (/sınır|boyut|limit|aşamaz|aşıyor/i.test(reason)) return "limit-exceeded";
  if (/metin katmanı|metin bulunamadı|boş|empty/i.test(reason)) return "empty-text-layer";
  if (/geçici|zaman aşımı|unavailable|tekrar/i.test(reason)) return "transient-error";
  return "corrupt-or-unsupported";
}

// Callable isteğin Firebase Auth tarafından doğrulanmış bir kullanıcıya ait olmasını zorunlu kılar.
function requireUser(uid: string | undefined) {
  if (!uid) throw new HttpsError("unauthenticated", "Lütfen giriş yapın.");
  return uid;
}

// İstek kimliğiyle tekrar oluşturmayı tekilleştirir ve değişmez dosya manifestini kaydeder.
export const createAnalysis = onCall(options, async request => {
  const uid = requireUser(request.auth?.uid);
  const parsed = createSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", parsed.error.issues[0].message);
  const input = parsed.data;
  const ref = db.doc(`users/${uid}/analyses/${input.requestId}`);
  const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const manifest = Object.fromEntries(input.files.map((file, i) => [`file-${i}`, file]));
  const retainForBeta = request.auth?.token.incagenTabularBeta === true && tabularAnalysisAccess(true) === "available"
    && input.files.every(file => /\.(csv|xlsx)$/i.test(file.name));
  let existed = false;
  await db.runTransaction(async tx => {
    const account = await tx.get(db.doc(`users/${uid}`));
    if (account.data()?.deletingAccount) throw new HttpsError("failed-precondition", "Hesap siliniyor.");
    const existing = await tx.get(ref);
    if (existing.exists) {
      if (existing.data()?.fingerprint !== fingerprint) throw new HttpsError("already-exists", "Bu istek kimliği farklı bir analiz için kullanıldı.");
      if (existing.data()?.status === "deleting") throw new HttpsError("failed-precondition", "Analiz siliniyor.");
      existed = true;
      return;
    }
    const now = Date.now();
    tx.create(ref, { title: input.title, business: input.business, objective: input.objective, manifest, fingerprint,
      status: "uploading", attempts: 0, createdAt: now, updatedAt: now, ...(retainForBeta ? { betaExpiresAt: betaAnalysisExpiry(now) } : {}) });
  });
  const uploadedKeys: string[] = [];
  if (existed) {
    for (const [key, entry] of Object.entries(manifest)) {
      const [meta] = await bucket.file(`users/${uid}/analyses/${input.requestId}/${key}`).getMetadata().catch(() => [null]);
      if (meta && Number(meta.size) === entry.size && meta.contentType === entry.contentType) {
        uploadedKeys.push(key);
      }
    }
  }
  return {
    id: input.requestId,
    paths: Object.keys(manifest).map(key => `users/${uid}/analyses/${input.requestId}/${key}`),
    uploadedKeys,
  };
});

// Yüklenmiş belgeleri kilitleyip doğrular; aynı hazırlığın eşzamanlı çağrıları tek kota ve tek sonuç kullanır.
export const prepareAnalysis = onCall(options, async request => {
  const uid = requireUser(request.auth?.uid);
  const parsed = prepareSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Geçersiz analiz kimliği.");
  const ref = db.doc(`users/${uid}/analyses/${parsed.data.id}`);
  const day = getQuotaDay();
  const quotaRef = db.doc(`users/${uid}/quotas/${day}`);
  const attempt = randomUUID();
  const work = await db.runTransaction(async tx => {
    const account = await tx.get(db.doc(`users/${uid}`));
    if (account.data()?.deletingAccount) throw new HttpsError("failed-precondition", "Hesap siliniyor.");
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Analiz bulunamadı.");
    const data = snap.data()!;
    if (data.status === "completed" || hasActivePreparationLease({ status: data.status, updatedAt: data.updatedAt })) return null;
    if (data.status === "deleting") throw new HttpsError("failed-precondition", "Analiz siliniyor.");
    const review = data.preparationReview as PreparationReview | undefined;
    if (parsed.data.reviewToken && (data.status !== "review" || review?.token !== parsed.data.reviewToken)) {
      throw new HttpsError("failed-precondition", "Belge kapsamı değişti. Listeyi yenileyip yeniden onaylayın.");
    }
    const quota = await tx.get(quotaRef);
    // Yarım kalmış çalışmanın rezervasyonunu geri al; yeniden denemede yeni günün kotasını kullan.
    const oldRef = data.status === "processing" && data.quotaDay ? db.doc(`users/${uid}/quotas/${data.quotaDay}`) : null;
    const oldQuota = oldRef && oldRef.path !== quotaRef.path ? await tx.get(oldRef) : null;
    const used = Math.max(0, (quota.data()?.used ?? 0) - (oldRef?.path === quotaRef.path ? 1 : 0));
    if (used >= LIMITS.daily) throw new HttpsError("resource-exhausted", `Günlük ${LIMITS.daily} analiz hakkınız doldu.`);
    if (oldRef && oldQuota) tx.set(oldRef, { used: Math.max(0, (oldQuota.data()?.used ?? 0) - 1) });
    tx.set(quotaRef, { used: used + 1 });
    tx.update(ref, { status: "processing", attempt, quotaDay: day, error: null, preparationReview: null, preparationFailures: [], updatedAt: Date.now(), attempts: (data.attempts ?? 0) + 1 });
    return { manifest: data.manifest as Record<string, CreateAnalysis["files"][number]>, excludedSources: parsed.data.reviewToken ? review!.rejected : [] };
  });
  if (!work) return { id: ref.id, ready: (await ref.get()).data()?.status === "completed" };
  const failures: PreparationFailure[] = [];
  const artifactPrefix = `derived/${uid}/analyses/${ref.id}/${attempt}/`;
  try {
    const sources: ReportSource[] = [];
    let totalBytes = 0;
    let totalChunks = 0;
    let totalCharacters = 0;
    for (const [key, entry] of Object.entries(work.manifest as Record<string, CreateAnalysis["files"][number]>)) {
      if (work.excludedSources.some((source: PreparationFailure) => source.id === key)) continue;
      try {
        const file = bucket.file(`users/${uid}/analyses/${ref.id}/${key}`);
        const [metadata] = await file.getMetadata();
        const size = Number(metadata.size);
        if (size !== entry.size || totalBytes + size > LIMITS.totalBytes || metadata.contentType !== entry.contentType) {
          const code: PreparationFailureCode = totalBytes + size > LIMITS.totalBytes ? "limit-exceeded" : "manifest-mismatch";
          throw new FileValidationError(`${entry.name}: Dosya boyutu veya içerik türü manifest ile eşleşmiyor.`, code);
        }
        const [data] = await file.download();
        let parsed;
        try {
          parsed = await parseDocument({ sourceId: key, fileName: entry.name, contentType: entry.contentType, data });
        } catch (error) {
          if (error instanceof DocumentParseError) {
            const prefix = `${entry.name}: `;
            const rawReason = error.message.startsWith(prefix) ? error.message.slice(prefix.length) : error.message;
            throw new FileValidationError(`${entry.name}: ${rawReason}`, classifyPreparationFailure(rawReason));
          }
          throw error;
        }
        const characterCount = countDocumentCharacters(parsed);
        totalChunks += parsed.chunks.length;
        totalCharacters += characterCount;
        const artifactPath = `${artifactPrefix}${key}.json.gz`;
        await bucket.file(artifactPath).save(gzipSync(Buffer.from(JSON.stringify(parsed))), {
          resumable: false,
          metadata: { contentType: "application/gzip", cacheControl: "private, no-store", metadata: { sha256: parsed.sha256, parserVersion: parsed.parserVersion } },
        });
        sources.push({
          id: key,
          name: entry.name,
          size,
          declaredContentType: entry.contentType,
          detectedMime: parsed.detectedMime,
          sha256: parsed.sha256,
          category: parsed.category,
          chunkCount: parsed.chunks.length,
          characterCount,
          warnings: parsed.warnings,
          metadata: parsed.metadata,
        });
        totalBytes += size;
      } catch (error) {
        if (!(error instanceof FileValidationError)) throw error;
        const prefix = `${entry.name}: `;
        failures.push({
          id: key,
          name: entry.name,
          reason: error.message.startsWith(prefix) ? error.message.slice(prefix.length) : error.message,
          code: error.code,
        });
      }
    }
    if (!sources.length) throw new FileValidationError("Hiçbir belge hazırlanamadı. Dosyaları düzeltip yeniden deneyin.");
    if (failures.length) {
      // Kısmi sonucu yayınlamaz; onay beklerken kotayı iade eder, yalnız sunucunun reddettiği kapsamı onaylanabilir yapar.
      const sourceStates: Record<string, PreparationSourceState> = Object.fromEntries(
        sources.map(source => [
          source.id,
          {
            sha256: source.sha256,
            status: source.warnings.length > 0 ? "partial" : "ready",
            category: source.category,
            warnings: source.warnings,
          },
        ]),
      );
      const committed = await db.runTransaction(async tx => {
        const current = await tx.get(ref);
        const quota = await tx.get(quotaRef);
        if (current.data()?.attempt !== attempt || current.data()?.status !== "processing") return false;
        const rejected = [...work.excludedSources, ...failures];
        tx.update(ref, {
          status: "review",
          preparationReview: { token: attempt, ready: sources.map(({ id, name }) => ({ id, name })), sourceStates, rejected },
          preparationFailures: rejected,
          updatedAt: Date.now(),
        });
        tx.set(quotaRef, { used: Math.max(0, (quota.data()?.used ?? 0) - 1) });
        return true;
      });
      await bucket.deleteFiles({ prefix: artifactPrefix }).catch(() => undefined);
      return committed ? { id: ref.id, needsReview: true, ready: false } : { id: ref.id, ready: false };
    }
    const report = { version: 3 as const, fileCount: sources.length, totalBytes, totalChunks, totalCharacters, sources, ...(work.excludedSources.length ? { excludedSources: work.excludedSources } : {}) };
    const committed = await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      if (current.data()?.attempt !== attempt || current.data()?.status !== "processing") return false;
      tx.update(ref, { status: "completed", report, artifactAttempt: attempt, preparationReview: null, preparationFailures: [], updatedAt: Date.now() });
      return true;
    });
    if (!committed) await bucket.deleteFiles({ prefix: artifactPrefix });
    return { id: ref.id, ready: committed };
  } catch (error) {
    const message = error instanceof FileValidationError ? error.message : "Belgeler hazırlanamadı. Dosyaları kontrol edip yeniden deneyin.";
    await bucket.deleteFiles({ prefix: artifactPrefix }).catch(() => undefined);
    const committed = await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      const quota = await tx.get(quotaRef);
      if (current.data()?.attempt !== attempt || current.data()?.status !== "processing") return false;
      tx.update(ref, { status: "failed", error: message, preparationFailures: failures, updatedAt: Date.now() });
      tx.set(quotaRef, { used: Math.max(0, (quota.data()?.used ?? 0) - 1) });
      return true;
    });
    if (!committed) return { id: ref.id, ready: false };
    throw new HttpsError(error instanceof FileValidationError ? "invalid-argument" : "internal", message);
  }
});

// Önce yazmayı kilitler, sonra kaynakları ve sonucu siler; yarım kalan silme tekrar denenebilir.
export const deleteAnalysis = onCall(options, async request => {
  const uid = requireUser(request.auth?.uid);
  const parsed = idSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Geçersiz analiz kimliği.");
  await deleteOwnedAnalysis(uid, parsed.data.id);
  return { deleted: true };
});

// Davetli beta için süresi dolan kayıtları, analiz giriş kapısının durumundan bağımsız temizler.
export const cleanupBetaAnalyses = onSchedule({ ...options, schedule: "*/15 * * * *", timeZone: "Etc/UTC",
  maxInstances: 1, concurrency: 1 }, async () => {
  await deleteExpiredBetaAnalyses();
});

// Yakın zamanda doğrulanmış hesap isteğinde yazmayı kilitler; verileri ve dosyaları temizleyip Auth hesabını en son siler.
export const deleteAccount = onCall(options, async request => {
  const uid = requireUser(request.auth?.uid);
  if (!deleteAccountSchema.safeParse(request.data).success) throw new HttpsError("invalid-argument", "Hesap silme onayı geçersiz.");
  const authTime = Number(request.auth?.token.auth_time ?? 0);
  if (!authTime || Date.now() / 1000 - authTime > 300) throw new HttpsError("failed-precondition", "Devam etmek için parolanızı yeniden doğrulayın.");

  const userRef = db.doc(`users/${uid}`);
  await db.runTransaction(async tx => {
    const [analyses, aiAnalyses] = await Promise.all([
      tx.get(userRef.collection("analyses").where("status", "==", "processing")),
      tx.get(userRef.collection("analyses").where("ai.status", "==", "running")),
    ]);
    if (analyses.docs.some(doc => Date.now() - doc.data().updatedAt < PREPARATION_LEASE_MS)
      || aiAnalyses.docs.some(doc => Date.now() - doc.data().ai.startedAt < AI_JOB_LIMITS.leaseMs)) {
      throw new HttpsError("failed-precondition", "Devam eden analiz bitince hesabınızı silin.");
    }
    tx.set(userRef, { deletingAccount: true, updatedAt: Date.now() }, { merge: true });
  });

  // Hata halinde Auth hesabı kalır; kullanıcı aynı onayla silmeyi yeniden deneyebilir.
  await bucket.deleteFiles({ prefix: `users/${uid}/analyses/` });
  await bucket.deleteFiles({ prefix: `derived/${uid}/analyses/` });
  for (const collection of await userRef.listCollections()) await db.recursiveDelete(collection);
  await getAuth().deleteUser(uid);
  await userRef.delete();
  return { deleted: true };
});

// Gemini yalnız sunucuda, geliştiriciye özel sınırlı bağlantı kontrolüyle açılır.
export { checkGemini } from "./analysis/gemini-diagnostic";
export { startAnalysis } from "./analysis/tabular-jobs";
export { getAnalysisTables, getAnalysisResult } from "./analysis/tabular-storage";
// Yerel OCR kaynaklı özet çağrıları yalnızca FUNCTIONS_EMULATOR=true ortamında çalışır; üretim dağıtımına dahil edilmez.
export { runLocalGroundedSummary, getLocalGroundedSummary, getLocalSummarySource, getLocalComparisonTables } from "./analysis/local-summary";
