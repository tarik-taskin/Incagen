import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { warn } from "firebase-functions/logger";
import { HttpsError } from "firebase-functions/v2/https";
import { randomUUID } from "node:crypto";
import { PREPARATION_LEASE_MS } from "../preparation-lease";
import { AI_JOB_LIMITS } from "./tabular-contract";

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const deletionLeaseMs = 10 * 60_000;
export const RETENTION_BATCH_SIZE = 25;
export const RETENTION_MAX_PAGES = 4;

// Planlı temizlik hatalarından yalnızca PII içermeyen sınırlı neden kodu üretir.
export function retentionFailureCode(error: unknown): "storage-error" | "firestore-error" | "unknown-error" {
  const code = String((error as { code?: unknown })?.code ?? "").toLowerCase();
  const message = String((error as { message?: unknown })?.message ?? "").toLowerCase();
  if (code.includes("storage") || code === "403" || code === "404" || message.includes("bucket") || message.includes("storage")) {
    return "storage-error";
  }
  if (code.includes("firestore") || code.includes("aborted") || code.includes("unavailable") || code.includes("deadline")) {
    return "firestore-error";
  }
  return "unknown-error";
}

// Süre, davetli modda oluşturulan tablo kaydının oluşturulma anından başlar.
export function betaAnalysisExpiry(createdAt: number) {
  return Timestamp.fromMillis(createdAt + retentionMs);
}

// Etkin işi korur, yeni yazmayı kilitler ve kayıt silinmeden önce iki dosya yolunu temizler.
export async function deleteOwnedAnalysis(uid: string, id: string, expiredAsOf?: Timestamp) {
  const db = getFirestore();
  const owner = db.doc(`users/${uid}`);
  const ref = owner.collection("analyses").doc(id);
  const deletionAttempt = randomUUID();
  const exists = await db.runTransaction(async tx => {
    const [account, snap] = await tx.getAll(owner, ref);
    if (account.data()?.deletingAccount) {
      if (expiredAsOf) return false;
      throw new HttpsError("failed-precondition", "Hesap siliniyor.");
    }
    if (!snap.exists) return false;
    const data = snap.data()!;
    if (expiredAsOf && (!(data.betaExpiresAt instanceof Timestamp) || data.betaExpiresAt.toMillis() > expiredAsOf.toMillis())) return false;
    const now = Date.now();
    const preparing = data.status === "processing" && now - data.updatedAt < PREPARATION_LEASE_MS;
    const analyzing = data.ai?.status === "running" && now - data.ai.startedAt < AI_JOB_LIMITS.leaseMs;
    const deleting = data.status === "deleting" && typeof data.deletionLeaseUntil === "number" && data.deletionLeaseUntil > now;
    if (preparing || analyzing || deleting) {
      if (expiredAsOf) return false;
      if (preparing) throw new HttpsError("failed-precondition", "İşlem sürerken silinemez.");
      if (analyzing) throw new HttpsError("failed-precondition", "Analiz sürerken silinemez.");
      throw new HttpsError("failed-precondition", "Analiz zaten siliniyor.");
    }
    if (data.status === "processing" && data.quotaDay) {
      const quotaRef = owner.collection("quotas").doc(data.quotaDay);
      const quota = await tx.get(quotaRef);
      tx.set(quotaRef, { used: Math.max(0, (quota.data()?.used ?? 0) - 1) });
    }
    tx.update(ref, { status: "deleting", updatedAt: now, deletionAttempt, deletionLeaseUntil: now + deletionLeaseMs });
    return true;
  });
  if (!exists) return false;
  const bucket = getStorage().bucket();
  try {
    await bucket.deleteFiles({ prefix: `users/${uid}/analyses/${id}/` });
    await bucket.deleteFiles({ prefix: `derived/${uid}/analyses/${id}/` });
    await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      if (current.data()?.deletionAttempt === deletionAttempt) tx.delete(ref);
    });
  } catch (error) {
    await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      if (current.data()?.deletionAttempt === deletionAttempt) tx.update(ref, { deletionLeaseUntil: 0 });
    }).catch(() => undefined);
    throw error;
  }
  return true;
}

// Süresi dolan işaretli kayıtları sınırlı sayfalarla tarar; aktif lease veya hatalı kayıt sonrakileri aç bırakmaz.
export async function deleteExpiredBetaAnalyses(
  now = Date.now(),
  deps: {
    pageSize?: number;
    maxPages?: number;
    deleteOne?: (uid: string, id: string, deadline: Timestamp) => Promise<boolean>;
    logWarn?: (event: string, payload: Record<string, unknown>) => void;
    fetchPage?: (deadline: Timestamp, limit: number, cursor: unknown) => Promise<{ docs: Array<{ id: string; ref: { parent: { parent: { id: string; parent: { path: string } } | null } } }> }>;
  } = {},
) {
  const deadline = Timestamp.fromMillis(now);
  const pageSize = deps.pageSize ?? RETENTION_BATCH_SIZE;
  const maxPages = deps.maxPages ?? RETENTION_MAX_PAGES;
  const deleteOne = deps.deleteOne ?? deleteOwnedAnalysis;
  const logWarn = deps.logWarn ?? warn;
  const fetchPage = deps.fetchPage ?? (async (limitDeadline, limit, cursor) => {
    let query = getFirestore()
      .collectionGroup("analyses")
      .where("betaExpiresAt", "<=", limitDeadline)
      .orderBy("betaExpiresAt", "asc")
      .limit(limit);
    if (cursor) query = query.startAfter(cursor);
    return query.get();
  });

  let scanned = 0;
  let deleted = 0;
  let skipped = 0;
  let failures = 0;
  let cursor: unknown = null;

  for (let page = 0; page < maxPages && deleted < pageSize; page += 1) {
    const batch = await fetchPage(deadline, pageSize, cursor);
    if (!batch.docs.length) break;
    scanned += batch.docs.length;
    for (const docSnap of batch.docs) {
      if (deleted >= pageSize) break;
      const owner = docSnap.ref.parent.parent;
      if (!owner || owner.parent.path !== "users") {
        skipped += 1;
        continue;
      }
      try {
        if (await deleteOne(owner.id, docSnap.id, deadline)) deleted += 1;
        else skipped += 1;
      } catch (error) {
        failures += 1;
        logWarn("beta-retention-cleanup-failed", { reason: retentionFailureCode(error) });
      }
    }
    if (batch.docs.length < pageSize) break;
    cursor = batch.docs[batch.docs.length - 1];
  }

  if (failures) throw new Error(`Beta cleanup needs a retry for ${failures} analyses.`);
  return { expired: scanned, deleted };
}
