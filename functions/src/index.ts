import { createHash, randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { z } from "zod";
import { createSchema, getQuotaDay, hasSupportedExtension, LIMITS, type CreateAnalysis, type ReportSource, type PreparationFailure, type PreparationFailureCode, type PreparationReview, type PreparationSourceState, type UploadFileCheck } from "./contracts";
import { countDocumentCharacters, DocumentParseError, parseDocument, PARSER_VERSION } from "./parsing";
import { AI_JOB_LIMITS } from "./analysis/tabular-contract";
import { betaAnalysisExpiry, deleteExpiredBetaAnalyses, deleteOwnedAnalysis } from "./analysis/analysis-deletion";
import { tabularAnalysisAccess } from "./analysis/tabular-rollout";
import { hasActivePreparationLease, PREPARATION_LEASE_MS } from "./preparation-lease";

initializeApp();
const db = getFirestore();
const bucket = getStorage().bucket();
const options = { region: "europe-west1", timeoutSeconds: 300, memory: "1GiB" as const };
const idSchema = z.object({ id: z.string().uuid() }).strict();
const replaceSourceSchema = z.object({
  sourceId: z.string().regex(/^file-\d+$/),
  name: z.string().min(1).max(200).refine(hasSupportedExtension, "Bu dosya türü desteklenmiyor."),
  size: z.number().int().positive(),
  contentType: z.string().trim().min(1).max(200),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  storagePath: z.string().min(1).max(400),
}).strict();
const prepareSchema = z.object({
  id: z.string().uuid(),
  reviewToken: z.string().uuid().optional(),
  replaceSource: replaceSourceSchema.optional(),
}).strict();
const deleteAccountSchema = z.object({ confirmation: z.literal("HESABIMI SİL") }).strict();

// Storage hatasının nesne bulunamama (404) mı yoksa geçici/izin hatası mı olduğunu ayırır.
function isStorageNotFound(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  const message = String((error as { message?: unknown })?.message ?? "").toLowerCase();
  return code === 404 || code === "404" || message.includes("no such object") || message.includes("not found");
}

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

// İstek kimliğiyle tekrar oluşturmayı tekilleştirir ve değişmez dosya manifestini kaydeder; checkOnly modunda yeni kayıt oluşturmaz.
export const createAnalysis = onCall(options, async request => {
  const uid = requireUser(request.auth?.uid);
  const parsed = createSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", parsed.error.issues[0].message);
  const { checkOnly, ...input } = parsed.data;
  const ref = db.doc(`users/${uid}/analyses/${input.requestId}`);
  const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const manifest = Object.fromEntries(input.files.map((file, i) => [`file-${i}`, file]));
  const retainForBeta = request.auth?.token.incagenTabularBeta === true && tabularAnalysisAccess(true) === "available"
    && input.files.every(file => /\.(csv|xlsx)$/i.test(file.name));
  let existed = false;
  let storedVerified: Record<string, { sha256: string; generation: string }> = {};
  await db.runTransaction(async tx => {
    const account = await tx.get(db.doc(`users/${uid}`));
    if (account.data()?.deletingAccount) throw new HttpsError("failed-precondition", "Hesap siliniyor.");
    const existing = await tx.get(ref);
    if (existing.exists) {
      if (existing.data()?.fingerprint !== fingerprint) throw new HttpsError("already-exists", "Bu istek kimliği farklı bir analiz için kullanıldı.");
      if (existing.data()?.status === "deleting") throw new HttpsError("failed-precondition", "Analiz siliniyor.");
      existed = true;
      storedVerified = (existing.data()?.verifiedUploads ?? {}) as Record<string, { sha256: string; generation: string }>;
      return;
    }
    if (checkOnly) throw new HttpsError("not-found", "Analiz bulunamadı.");
    const now = Date.now();
    tx.create(ref, { title: input.title, business: input.business, objective: input.objective, manifest, fingerprint,
      status: "uploading", attempts: 0, createdAt: now, updatedAt: now, ...(retainForBeta ? { betaExpiresAt: betaAnalysisExpiry(now) } : {}) });
  });
  const uploadedKeys: string[] = [];
  const fileChecks: UploadFileCheck[] = [];
  const newlyVerified: Record<string, { sha256: string; generation: string }> = {};
  if (existed) {
    for (const [key, entry] of Object.entries(manifest)) {
      const storageFile = bucket.file(`users/${uid}/analyses/${input.requestId}/${key}`);
      let meta;
      try {
        [meta] = await storageFile.getMetadata();
      } catch (error) {
        fileChecks.push({ key, state: isStorageNotFound(error) ? "missing" : "unreadable" });
        continue;
      }
      if (!meta || Number(meta.size) !== entry.size || meta.contentType !== entry.contentType) {
        fileChecks.push({ key, state: "missing" });
        continue;
      }
      const generation = String(meta.generation ?? "");
      if (!entry.sha256) {
        // İçerik özeti olmayan eski yarım işte doğrulanmış izlenimi verilmez.
        fileChecks.push({ key, state: "legacy-unverified", ...(generation ? { generation } : {}) });
        continue;
      }
      const cached = storedVerified[key];
      if (cached && cached.sha256 === entry.sha256 && cached.generation === generation && generation !== "") {
        uploadedKeys.push(key);
        fileChecks.push({ key, state: "verified", generation });
        continue;
      }
      try {
        const [bytes] = await storageFile.download();
        // 024: İndirilen baytların metadata ile aynı Storage nesne sürümüne (generation) ait olduğunu doğrula.
        const [metaAfter] = await storageFile.getMetadata();
        if (generation && String(metaAfter?.generation ?? "") !== generation) {
          fileChecks.push({ key, state: "missing" });
          continue;
        }
        const serverSha = createHash("sha256").update(bytes).digest("hex");
        if (serverSha !== entry.sha256) {
          fileChecks.push({ key, state: "missing" });
          continue;
        }
        uploadedKeys.push(key);
        fileChecks.push({ key, state: "verified", ...(generation ? { generation } : {}) });
        if (generation) newlyVerified[key] = { sha256: serverSha, generation };
      } catch (error) {
        fileChecks.push({ key, state: isStorageNotFound(error) ? "missing" : "unreadable" });
      }
    }
    if (!checkOnly && Object.keys(newlyVerified).length > 0) {
      await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists || snap.data()?.status === "deleting") return;
        const prev = (snap.data()?.verifiedUploads ?? {}) as Record<string, { sha256: string; generation: string }>;
        tx.update(ref, { verifiedUploads: { ...prev, ...newlyVerified } });
      }).catch(() => undefined);
    }
  } else {
    for (const key of Object.keys(manifest)) {
      fileChecks.push({ key, state: "missing" });
    }
  }
  return {
    id: input.requestId,
    paths: Object.keys(manifest).map(key => `users/${uid}/analyses/${input.requestId}/${key}`),
    uploadedKeys,
    fileChecks,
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
    const review = data.preparationReview as (PreparationReview & { artifactAttempt?: string }) | undefined;
    const replaceSource = parsed.data.replaceSource;
    if ((parsed.data.reviewToken || replaceSource) && (data.status !== "review" || review?.token !== parsed.data.reviewToken)) {
      throw new HttpsError("failed-precondition", "Belge kapsamı değişti. Listeyi yenileyip yeniden onaylayın.");
    }
    const currentManifest = { ...(data.manifest as Record<string, CreateAnalysis["files"][number]>) };
    if (replaceSource) {
      // 024: İstemcinin gönderdiği yol yerine beklenen geçici yol sunucuda türetilip birebir doğrulanır.
      const expectedStagingPath = `users/${uid}/analyses/${ref.id}/${replaceSource.sourceId}.replacement-${parsed.data.reviewToken}`;
      if (replaceSource.storagePath !== expectedStagingPath || replaceSource.storagePath.includes("..")) {
        throw new HttpsError("invalid-argument", "Geçersiz değiştirme dosya yolu.");
      }
      if (!review?.rejected.some(item => item.id === replaceSource.sourceId)) {
        throw new HttpsError("failed-precondition", "Yalnızca başarısız olan belge değiştirilebilir.");
      }
      if (!currentManifest[replaceSource.sourceId]) {
        throw new HttpsError("invalid-argument", "Değiştirilecek kaynak bulunamadı.");
      }
      const nextTotal = Object.entries(currentManifest).reduce(
        (sum, [k, v]) => sum + (k === replaceSource.sourceId ? replaceSource.size : v.size),
        0,
      );
      if (nextTotal > LIMITS.totalBytes) {
        throw new HttpsError("invalid-argument", "Free planda bir analizin toplam boyutu 25 MB'ı aşamaz.");
      }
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
    const remainingRejected = replaceSource
      ? (review?.rejected ?? []).filter(item => item.id !== replaceSource.sourceId)
      : [];
    const excludedSources = !replaceSource && parsed.data.reviewToken ? review!.rejected : [];
    return {
      manifest: currentManifest,
      excludedSources,
      remainingRejected,
      priorReview: replaceSource || parsed.data.reviewToken ? review : undefined,
      replaceSource,
    };
  });
  if (!work) return { id: ref.id, ready: (await ref.get()).data()?.status === "completed" };
  const failures: PreparationFailure[] = [];
  const artifactPrefix = `derived/${uid}/analyses/${ref.id}/${attempt}/`;
  const effectiveManifest = { ...work.manifest };
  if (work.replaceSource) {
    effectiveManifest[work.replaceSource.sourceId] = {
      name: work.replaceSource.name,
      size: work.replaceSource.size,
      contentType: work.replaceSource.contentType,
      sha256: work.replaceSource.sha256,
    };
  }
  const replacementStagingPath = work.replaceSource?.storagePath ?? null;
  let swapCommitted: { sourceId: string; stagingPath: string; bytes: Buffer; contentType: string; sha256: string } | null = null;
  try {
    const sources: ReportSource[] = [];
    let totalBytes = 0;
    let totalChunks = 0;
    let totalCharacters = 0;
    let reusedCount = 0;
    let parsedCount = 0;
    const priorAttempt = work.priorReview?.artifactAttempt;
    for (const [key, entry] of Object.entries(effectiveManifest)) {
      if (work.excludedSources.some((source: PreparationFailure) => source.id === key)) continue;
      if (work.remainingRejected.some((source: PreparationFailure) => source.id === key)) continue;
      try {
        const isReplacement = work.replaceSource?.sourceId === key;
        const priorState = !isReplacement ? work.priorReview?.sourceStates?.[key] : undefined;
        // Sağlam kaynağın doğrulanmış türevi mevcut ve içerik özeti eşleşiyorsa ham dosyayı tekrar indirmeden yeniden kullan.
        if (priorState && priorAttempt) {
          try {
            const [cachedGz] = await bucket.file(`derived/${uid}/analyses/${ref.id}/${priorAttempt}/${key}.json.gz`).download();
            const cachedDoc = JSON.parse(gunzipSync(cachedGz).toString("utf8")) as {
              sha256?: string;
              parserVersion?: string;
              detectedMime?: string;
              category?: ReportSource["category"];
              chunks?: unknown[];
              warnings?: string[];
              metadata?: ReportSource["metadata"];
            };
            // 028: Yalnız güncel ayrıştırıcı sürümü ve eşleşen özetle üretilmiş türev yeniden kullanılır.
            if (cachedDoc.sha256 === priorState.sha256 && cachedDoc.parserVersion === PARSER_VERSION && Array.isArray(cachedDoc.chunks)) {
              const characterCount = countDocumentCharacters(cachedDoc as Parameters<typeof countDocumentCharacters>[0]);
              if (totalBytes + entry.size > LIMITS.totalBytes) {
                throw new FileValidationError(`${entry.name}: Toplam dosya boyutu sınırını aşıyor.`, "limit-exceeded");
              }
              await bucket.file(`${artifactPrefix}${key}.json.gz`).save(cachedGz, {
                resumable: false,
                metadata: { contentType: "application/gzip", cacheControl: "private, no-store", metadata: { sha256: cachedDoc.sha256, parserVersion: cachedDoc.parserVersion } },
              });
              totalChunks += cachedDoc.chunks.length;
              totalCharacters += characterCount;
              totalBytes += entry.size;
              reusedCount += 1;
              sources.push({
                id: key,
                name: entry.name,
                size: entry.size,
                declaredContentType: entry.contentType,
                detectedMime: cachedDoc.detectedMime ?? entry.contentType,
                sha256: cachedDoc.sha256,
                category: cachedDoc.category ?? priorState.category,
                chunkCount: cachedDoc.chunks.length,
                characterCount,
                warnings: Array.isArray(cachedDoc.warnings) ? cachedDoc.warnings : priorState.warnings,
                metadata: cachedDoc.metadata ?? {},
              });
              continue;
            }
          } catch {
            // Türev eksik veya bozuksa yalnız bu kaynak için yeniden indirme ve ayrıştırma yapılır.
          }
        }

        const entryStoragePath = (entry as { storagePath?: string }).storagePath;
        const allowedPrefix = `users/${uid}/analyses/${ref.id}/`;
        const readPath = isReplacement && work.replaceSource
          ? work.replaceSource.storagePath
          : entryStoragePath && entryStoragePath.startsWith(allowedPrefix) && !entryStoragePath.includes("..")
            ? entryStoragePath
            : `${allowedPrefix}${key}`;
        const file = bucket.file(readPath);
        const [metadata] = await file.getMetadata();
        const size = Number(metadata.size);
        if (size !== entry.size || totalBytes + size > LIMITS.totalBytes || metadata.contentType !== entry.contentType) {
          const code: PreparationFailureCode = totalBytes + size > LIMITS.totalBytes ? "limit-exceeded" : "manifest-mismatch";
          throw new FileValidationError(`${entry.name}: Dosya boyutu veya içerik türü manifest ile eşleşmiyor.`, code);
        }
        const [data] = await file.download();
        const rawSha = createHash("sha256").update(data).digest("hex");
        if (entry.sha256 && rawSha !== entry.sha256) {
          throw new FileValidationError(`${entry.name}: Dosya içeriği manifest özetiyle eşleşmiyor.`, "manifest-mismatch");
        }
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
        if (isReplacement && work.replaceSource) {
          swapCommitted = { sourceId: key, stagingPath: work.replaceSource.storagePath, bytes: data, contentType: entry.contentType, sha256: rawSha };
        }
        parsedCount += 1;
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
        if (work.replaceSource?.sourceId === key && replacementStagingPath) {
          await bucket.file(replacementStagingPath).delete({ ignoreNotFound: true }).catch(() => undefined);
        }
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

    // 011-018, 025-030: Doğrulanan değişim baytlarını Firestore transaction'ından ÖNCE sürümlü nesneye yaz; commit sonrası temizlik hatası committed türevleri silmez.
    const replacedSuccessfully = Boolean(swapCommitted && sources.some(s => s.id === swapCommitted!.sourceId));
    const versionedReplacementPath = replacedSuccessfully && swapCommitted
      ? `users/${uid}/analyses/${ref.id}/${swapCommitted.sourceId}.v-${attempt}`
      : null;
    if (replacedSuccessfully && swapCommitted && versionedReplacementPath) {
      await bucket.file(versionedReplacementPath).save(swapCommitted.bytes, {
        resumable: false,
        metadata: { contentType: swapCommitted.contentType, metadata: { sha256: swapCommitted.sha256 } },
      });
      (effectiveManifest[swapCommitted.sourceId] as CreateAnalysis["files"][number] & { storagePath?: string }).storagePath = versionedReplacementPath;
    }
    const pendingRejected = [...work.remainingRejected, ...failures];

    if (pendingRejected.length) {
      // Kısmi sonucu yayınlamaz; onay beklerken kotayı iade eder ve sağlam türevleri sonraki değişim/onay için saklar.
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
        const rejected = [...work.excludedSources, ...pendingRejected];
        const nextUpdate: Record<string, unknown> = {
          status: "review",
          preparationReview: {
            token: attempt,
            artifactAttempt: attempt,
            ready: sources.map(({ id, name }) => ({ id, name })),
            sourceStates,
            rejected,
            rejectedIds: rejected.map(item => item.id),
          },
          preparationFailures: rejected,
          updatedAt: Date.now(),
        };
        if (replacedSuccessfully) nextUpdate.manifest = effectiveManifest;
        tx.update(ref, nextUpdate);
        tx.set(quotaRef, { used: Math.max(0, (quota.data()?.used ?? 0) - 1) });
        return true;
      });
      if (!committed) {
        await bucket.deleteFiles({ prefix: artifactPrefix }).catch(() => undefined);
        if (versionedReplacementPath) await bucket.file(versionedReplacementPath).delete({ ignoreNotFound: true }).catch(() => undefined);
        if (replacementStagingPath) await bucket.file(replacementStagingPath).delete({ ignoreNotFound: true }).catch(() => undefined);
      } else if (replacedSuccessfully && swapCommitted) {
        const committedSourceId = swapCommitted.sourceId;
        await bucket.file(`users/${uid}/analyses/${ref.id}/${committedSourceId}`).save(swapCommitted.bytes, {
          resumable: false,
          metadata: { contentType: swapCommitted.contentType, metadata: { sha256: swapCommitted.sha256 } },
        }).catch(() => console.warn("replacement-canonical-mirror-failed", { analysisId: ref.id, sourceId: committedSourceId }));
        await bucket.file(swapCommitted.stagingPath).delete({ ignoreNotFound: true }).catch(() => undefined);
      }
      return committed ? { id: ref.id, needsReview: true, ready: false, reusedCount, parsedCount } : { id: ref.id, ready: false, reusedCount, parsedCount };
    }
    const report = { version: 3 as const, fileCount: sources.length, totalBytes, totalChunks, totalCharacters, sources, ...(work.excludedSources.length ? { excludedSources: work.excludedSources } : {}) };
    const committed = await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      if (current.data()?.attempt !== attempt || current.data()?.status !== "processing") return false;
      const nextUpdate: Record<string, unknown> = {
        status: "completed",
        report,
        artifactAttempt: attempt,
        preparationReview: null,
        preparationFailures: [],
        updatedAt: Date.now(),
      };
      if (replacedSuccessfully) nextUpdate.manifest = effectiveManifest;
      tx.update(ref, nextUpdate);
      return true;
    });
    if (!committed) {
      await bucket.deleteFiles({ prefix: artifactPrefix }).catch(() => undefined);
      if (versionedReplacementPath) await bucket.file(versionedReplacementPath).delete({ ignoreNotFound: true }).catch(() => undefined);
      if (replacementStagingPath) await bucket.file(replacementStagingPath).delete({ ignoreNotFound: true }).catch(() => undefined);
    } else if (replacedSuccessfully && swapCommitted) {
      const committedSourceId = swapCommitted.sourceId;
      await bucket.file(`users/${uid}/analyses/${ref.id}/${committedSourceId}`).save(swapCommitted.bytes, {
        resumable: false,
        metadata: { contentType: swapCommitted.contentType, metadata: { sha256: swapCommitted.sha256 } },
      }).catch(() => console.warn("replacement-canonical-mirror-failed", { analysisId: ref.id, sourceId: committedSourceId }));
      await bucket.file(swapCommitted.stagingPath).delete({ ignoreNotFound: true }).catch(() => undefined);
    }
    return { id: ref.id, ready: committed, reusedCount, parsedCount };
  } catch (error) {
    const message = error instanceof FileValidationError ? error.message : "Belgeler hazırlanamadı. Dosyaları kontrol edip yeniden deneyin.";
    if (replacementStagingPath) await bucket.file(replacementStagingPath).delete({ ignoreNotFound: true }).catch(() => undefined);
    await bucket.file(`users/${uid}/analyses/${ref.id}/${work.replaceSource?.sourceId ?? "none"}.v-${attempt}`).delete({ ignoreNotFound: true }).catch(() => undefined);
    await bucket.deleteFiles({ prefix: artifactPrefix }).catch(() => undefined);
    const committed = await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      const quota = await tx.get(quotaRef);
      if (current.data()?.attempt !== attempt || current.data()?.status !== "processing") return false;
      // Değiştirme başarısızsa son geçerli inceleme durumunu koru; aksi halde failed yap.
      if (work.replaceSource && work.priorReview) {
        tx.update(ref, { status: "review", preparationReview: work.priorReview, updatedAt: Date.now() });
      } else {
        tx.update(ref, { status: "failed", error: message, preparationFailures: failures, updatedAt: Date.now() });
      }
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
