import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { info, warn } from "firebase-functions/logger";
import { HttpsError } from "firebase-functions/v2/https";
import { randomUUID } from "node:crypto";
import { PREPARATION_LEASE_MS } from "../preparation-lease";
import { AI_JOB_LIMITS } from "./tabular-contract";

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const deletionLeaseMs = 10 * 60_000;
const cursorDocPath = "internalMaintenance/betaRetentionCursor";
export const RETENTION_BATCH_SIZE = 25;
export const RETENTION_MAX_PAGES = 4;

export interface RetentionCursor {
  lastExpiresAtMs: number;
  lastDocPath: string;
  updatedAt: number;
}

type RetentionFailureCategory = "storage-error" | "firestore-error" | "unknown-error";

// Planlı temizlik hatalarından yalnızca PII içermeyen sınırlı neden kodu üretir.
export function retentionFailureCode(error: unknown): RetentionFailureCategory {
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

type RetentionDoc = {
  id: string;
  data?: () => { betaExpiresAt?: unknown };
  ref: {
    path?: string;
    parent: { parent: { id: string; parent: { path: string } } | null };
  };
};

// Varsayılan Firestore imleç deposu; eşzamanlı çalıştırmalar arası ilerlemeyi saklar ve tur bitince sıfırlar.
function defaultCursorStore() {
  const ref = getFirestore().doc(cursorDocPath);
  return {
    async read(): Promise<RetentionCursor | null> {
      const snap = await ref.get().catch(() => null);
      const data = snap?.data();
      if (snap?.exists && typeof data?.lastExpiresAtMs === "number" && typeof data?.lastDocPath === "string") {
        return { lastExpiresAtMs: data.lastExpiresAtMs, lastDocPath: data.lastDocPath, updatedAt: Number(data.updatedAt ?? 0) };
      }
      return null;
    },
    async write(cursor: RetentionCursor | null): Promise<void> {
      if (cursor === null) await ref.delete().catch(() => undefined);
      else await ref.set(cursor).catch(() => undefined);
    },
  };
}

// Süresi dolan işaretli kayıtları kalıcı imleçle sınırlı sayfalarda tarar; önceki lease veya hatalar sonrakileri kilitlemez.
export async function deleteExpiredBetaAnalyses(
  now = Date.now(),
  deps: {
    pageSize?: number;
    maxPages?: number;
    deleteOne?: (uid: string, id: string, deadline: Timestamp) => Promise<boolean>;
    logWarn?: (event: string, payload: Record<string, unknown>) => void;
    logInfo?: (event: string, payload: Record<string, unknown>) => void;
    cursorStore?: { read(): Promise<RetentionCursor | null>; write(cursor: RetentionCursor | null): Promise<void> };
    fetchPage?: (deadline: Timestamp, limit: number, cursor: unknown, minExpiresAt?: Timestamp) => Promise<{ docs: RetentionDoc[] }>;
  } = {},
) {
  const deadline = Timestamp.fromMillis(now);
  const pageSize = deps.pageSize ?? RETENTION_BATCH_SIZE;
  const maxPages = deps.maxPages ?? RETENTION_MAX_PAGES;
  const deleteOne = deps.deleteOne ?? deleteOwnedAnalysis;
  const logWarn = deps.logWarn ?? warn;
  const logInfo = deps.logInfo ?? info;
  const cursorStore = deps.cursorStore ?? defaultCursorStore();
  const savedCursor = await cursorStore.read();

  const fetchPage = deps.fetchPage ?? (async (limitDeadline, limit, afterDoc, minExpiresAt) => {
    let query = getFirestore()
      .collectionGroup("analyses")
      .where("betaExpiresAt", "<=", limitDeadline);
    if (minExpiresAt) query = query.where("betaExpiresAt", ">=", minExpiresAt);
    query = query.orderBy("betaExpiresAt", "asc").limit(limit);
    if (afterDoc) query = query.startAfter(afterDoc);
    return query.get();
  });

  const minExpiresAt = savedCursor ? Timestamp.fromMillis(Math.min(savedCursor.lastExpiresAtMs, now)) : undefined;
  let scanned = 0;
  let deleted = 0;
  let skippedLease = 0;
  let storageFailures = 0;
  let firestoreFailures = 0;
  let otherFailures = 0;
  let pageCursor: unknown = null;
  let lastScannedDoc: { expiresAtMs: number; path: string } | null = null;
  let wrapped = false;
  let budgetExhausted = false;

  let page = 0;
  let cursorSkipsRemaining = 10;
  while (page < maxPages) {
    const batch = await fetchPage(deadline, pageSize, pageCursor, minExpiresAt);
    if (!batch.docs.length) {
      wrapped = true;
      break;
    }
    let processedInBatch = 0;
    for (const docSnap of batch.docs) {
      const owner = docSnap.ref.parent.parent;
      const docPath = docSnap.ref.path ?? (owner ? `users/${owner.id}/analyses/${docSnap.id}` : docSnap.id);
      const rawExpiry = docSnap.data?.().betaExpiresAt;
      const docExpiresAtMs = rawExpiry instanceof Timestamp ? rawExpiry.toMillis() : null;

      if (savedCursor && docExpiresAtMs !== null
        && (docExpiresAtMs < savedCursor.lastExpiresAtMs
          || (docExpiresAtMs === savedCursor.lastExpiresAtMs && docPath <= savedCursor.lastDocPath))) {
        continue;
      }

      processedInBatch += 1;
      scanned += 1;
      lastScannedDoc = { expiresAtMs: docExpiresAtMs ?? savedCursor?.lastExpiresAtMs ?? now, path: docPath };
      if (!owner || owner.parent.path !== "users") {
        skippedLease += 1;
        continue;
      }
      if (deleted >= pageSize) {
        budgetExhausted = true;
        break;
      }
      try {
        if (await deleteOne(owner.id, docSnap.id, deadline)) deleted += 1;
        else skippedLease += 1;
      } catch (error) {
        const category = retentionFailureCode(error);
        if (category === "storage-error") storageFailures += 1;
        else if (category === "firestore-error") firestoreFailures += 1;
        else otherFailures += 1;
        logWarn("beta-retention-cleanup-failed", { reason: category });
      }
    }
    if (budgetExhausted) break;
    if (batch.docs.length < pageSize) {
      wrapped = true;
      break;
    }
    pageCursor = batch.docs[batch.docs.length - 1];
    if (processedInBatch === 0 && cursorSkipsRemaining > 0) {
      cursorSkipsRemaining -= 1;
      continue;
    }
    page += 1;
    if (page >= maxPages) budgetExhausted = true;
  }

  const nextCursor: RetentionCursor | null = !wrapped && budgetExhausted && lastScannedDoc
    ? { lastExpiresAtMs: lastScannedDoc.expiresAtMs, lastDocPath: lastScannedDoc.path, updatedAt: now }
    : null;
  if (nextCursor !== null || savedCursor !== null) {
    await cursorStore.write(nextCursor);
  }

  logInfo("beta-retention-cleanup-summary", {
    scanned,
    deleted,
    skippedLease,
    storageFailures,
    firestoreFailures,
    otherFailures,
    wrapped,
    budgetExhausted,
  });

  const failures = storageFailures + firestoreFailures + otherFailures;
  if (failures) throw new Error(`Beta cleanup needs a retry for ${failures} analyses.`);
  return { expired: scanned, deleted };
}
