import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError } from "firebase-functions/v2/https";
import { randomUUID } from "node:crypto";
import { PREPARATION_LEASE_MS } from "../preparation-lease";
import { AI_JOB_LIMITS } from "./tabular-contract";

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const deletionLeaseMs = 10 * 60_000;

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

// Süresi dolan işaretli kayıtları sınırlı gruplarla yönetir. Yarım kalan kayıt bir sonraki çalışmaya kalır.
export async function deleteExpiredBetaAnalyses(now = Date.now()) {
  const deadline = Timestamp.fromMillis(now);
  const expired = await getFirestore().collectionGroup("analyses").where("betaExpiresAt", "<=", deadline).limit(25).get();
  let deleted = 0;
  let failures = 0;
  for (const { id, ref } of expired.docs) {
    const owner = ref.parent.parent;
    if (!owner || owner.parent.path !== "users") continue;
    try { if (await deleteOwnedAnalysis(owner.id, id, deadline)) deleted++; }
    catch { failures++; }
  }
  if (failures) throw new Error(`Beta cleanup needs a retry for ${failures} analyses.`);
  return { expired: expired.size, deleted };
}
