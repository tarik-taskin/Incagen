import { FieldPath, getFirestore, Timestamp } from "firebase-admin/firestore";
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
  lastExpiresAtSeconds?: number;
  lastExpiresAtNanos?: number;
  lastDocPath: string;
  version?: number;
  updatedAt: number;
}

// Saklama imlecinin tam Firestore zaman damgasını (saniye + nanosaniye) hassasiyet kaybı olmadan hesaplar.
function cursorTimestampParts(cursor: Pick<RetentionCursor, "lastExpiresAtMs" | "lastExpiresAtSeconds" | "lastExpiresAtNanos">): { seconds: number; nanoseconds: number } {
  const hasNanos = typeof cursor.lastExpiresAtNanos === "number"
    && Number.isInteger(cursor.lastExpiresAtNanos)
    && cursor.lastExpiresAtNanos >= 0
    && cursor.lastExpiresAtNanos < 1_000_000_000;
  if (typeof cursor.lastExpiresAtSeconds === "number" && Number.isSafeInteger(cursor.lastExpiresAtSeconds) && cursor.lastExpiresAtSeconds >= 0 && hasNanos) {
    return { seconds: cursor.lastExpiresAtSeconds, nanoseconds: cursor.lastExpiresAtNanos! };
  }
  if (hasNanos) {
    return { seconds: Math.floor(cursor.lastExpiresAtMs / 1000), nanoseconds: cursor.lastExpiresAtNanos! };
  }
  const ts = Timestamp.fromMillis(Math.floor(cursor.lastExpiresAtMs));
  return { seconds: ts.seconds, nanoseconds: ts.nanoseconds };
}

// İki saklama imleci konumunu (zaman damgası + tam belge yolu) sözlük sırasına göre karşılaştırır.
export function compareRetentionCursor(a: RetentionCursor, b: RetentionCursor): number {
  const ta = cursorTimestampParts(a);
  const tb = cursorTimestampParts(b);
  if (ta.seconds !== tb.seconds) return ta.seconds - tb.seconds;
  if (ta.nanoseconds !== tb.nanoseconds) return ta.nanoseconds - tb.nanoseconds;
  if (a.lastDocPath === b.lastDocPath) return 0;
  return a.lastDocPath < b.lastDocPath ? -1 : 1;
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

const validDocPathPattern = /^users\/[^/]+\/analyses\/[^/]+$/;

// Kalıcı imlecin yalnızca geçerli zaman damgası ve tam Firestore analiz belge yolu taşıdığını doğrular; ondalık ms değerinde nanosaniye kaybını önler.
export function parseRetentionCursor(raw: unknown, now: number): { cursor: RetentionCursor | null; fallback: boolean; legacy: boolean } {
  if (raw === null || raw === undefined) return { cursor: null, fallback: false, legacy: false };
  if (typeof raw !== "object" || Array.isArray(raw)) return { cursor: null, fallback: true, legacy: false };
  const record = raw as Partial<RetentionCursor>;
  const hasSeconds = typeof record.lastExpiresAtSeconds === "number"
    && Number.isSafeInteger(record.lastExpiresAtSeconds)
    && record.lastExpiresAtSeconds >= 0;
  const hasMs = typeof record.lastExpiresAtMs === "number"
    && Number.isFinite(record.lastExpiresAtMs)
    && record.lastExpiresAtMs > 0
    && record.lastExpiresAtMs <= now + 60_000;
  const validExpiry = hasMs || (hasSeconds && record.lastExpiresAtSeconds! * 1000 <= now + 60_000);
  const validPath = typeof record.lastDocPath === "string" && validDocPathPattern.test(record.lastDocPath);
  if (!validExpiry || !validPath) return { cursor: null, fallback: true, legacy: false };
  const hasNanos = typeof record.lastExpiresAtNanos === "number"
    && Number.isInteger(record.lastExpiresAtNanos)
    && record.lastExpiresAtNanos >= 0
    && record.lastExpiresAtNanos < 1_000_000_000;
  const derivedMs = hasMs ? Math.floor(record.lastExpiresAtMs!) : record.lastExpiresAtSeconds! * 1000;
  const derivedSeconds = hasSeconds ? record.lastExpiresAtSeconds! : Math.floor(derivedMs / 1000);
  const derivedNanos = hasNanos
    ? record.lastExpiresAtNanos!
    : hasMs && !Number.isInteger(record.lastExpiresAtMs!)
      ? Math.round((record.lastExpiresAtMs! - Math.floor(record.lastExpiresAtMs!)) * 1_000_000) + (Math.floor(record.lastExpiresAtMs!) % 1000) * 1_000_000
      : undefined;
  const isLegacy = record.version !== 2 || !hasNanos;
  return {
    cursor: {
      lastExpiresAtMs: derivedMs,
      lastExpiresAtSeconds: derivedSeconds,
      ...(derivedNanos !== undefined ? { lastExpiresAtNanos: Math.min(999_999_999, Math.max(0, derivedNanos)) } : {}),
      lastDocPath: record.lastDocPath!,
      ...(isLegacy ? {} : { version: 2 }),
      updatedAt: typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt) ? record.updatedAt : 0,
    },
    fallback: false,
    legacy: isLegacy,
  };
}

// Varsayılan Firestore imleç deposu; eşzamanlı çalıştırmaların ters sırada biterek imleci geri almasını veya sıfırlamasını önler.
function defaultCursorStore() {
  const ref = getFirestore().doc(cursorDocPath);
  return {
    async read(): Promise<RetentionCursor | null> {
      const snap = await ref.get().catch(() => null);
      if (!snap?.exists) return null;
      return snap.data() as RetentionCursor;
    },
    async write(cursor: RetentionCursor | null, expectedPrior?: RetentionCursor | null): Promise<void> {
      await getFirestore().runTransaction(async tx => {
        const currentSnap = await tx.get(ref);
        const current = currentSnap.exists ? currentSnap.data() as RetentionCursor : null;
        if (cursor === null) {
          // 006: Boş imleçle başlayan eski tur veya farklı imlece sahip tur daha yeni ilerlemeyi sıfırlayamaz.
          if (current) {
            if (!expectedPrior) return;
            const parsedCurrent = parseRetentionCursor(current, Math.max(current.updatedAt ?? 0, Date.now())).cursor;
            if (parsedCurrent && compareRetentionCursor(parsedCurrent, expectedPrior) !== 0) return;
          }
          if (currentSnap.exists) tx.delete(ref);
          return;
        }
        // Ters sırada biten eski çalışma daha ileri bir imleci geri alamaz.
        if (current) {
          const parsedCurrent = parseRetentionCursor(current, Math.max(cursor.updatedAt, current.updatedAt ?? 0, Date.now())).cursor;
          if (parsedCurrent && compareRetentionCursor(cursor, parsedCurrent) <= 0) return;
        }
        tx.set(ref, cursor);
      });
    },
  };
}

// Süresi dolan işaretli kayıtları kalıcı imleçle Firestore sorgusu üzerinden sınırlı sayfalarda tarar; bütçe dolduğunda hiçbir kaydı atlamaz.
export async function deleteExpiredBetaAnalyses(
  now = Date.now(),
  deps: {
    pageSize?: number;
    maxPages?: number;
    deleteOne?: (uid: string, id: string, deadline: Timestamp) => Promise<boolean>;
    logWarn?: (event: string, payload: Record<string, unknown>) => void;
    logInfo?: (event: string, payload: Record<string, unknown>) => void;
    cursorStore?: {
      read(): Promise<RetentionCursor | null>;
      write(cursor: RetentionCursor | null, expectedPrior?: RetentionCursor | null): Promise<void>;
    };
    fetchPage?: (
      deadline: Timestamp,
      limit: number,
      afterDoc: unknown,
      minExpiresAt?: Timestamp,
      startAfterCursor?: RetentionCursor | null,
      legacyCursor?: boolean,
    ) => Promise<{ docs: RetentionDoc[] }>;
  } = {},
) {
  const deadline = Timestamp.fromMillis(now);
  const pageSize = deps.pageSize ?? RETENTION_BATCH_SIZE;
  const maxPages = deps.maxPages ?? RETENTION_MAX_PAGES;
  const deleteOne = deps.deleteOne ?? deleteOwnedAnalysis;
  const logWarn = deps.logWarn ?? warn;
  const logInfo = deps.logInfo ?? info;
  const cursorStore = deps.cursorStore ?? defaultCursorStore();
  let cursorReadFailed = false;
  const rawSavedCursor = await cursorStore.read().catch(error => {
    cursorReadFailed = true;
    logWarn("beta-retention-cursor-read-failed", { reason: retentionFailureCode(error) });
    return null;
  });
  const { cursor: savedCursor, fallback: cursorFallback, legacy: legacyCursor } = parseRetentionCursor(rawSavedCursor, now);

  const fetchPage = deps.fetchPage ?? (async (limitDeadline, limit, afterDoc, minExpiresAt, startAfterCursor, isLegacyCursor) => {
    let query = getFirestore()
      .collectionGroup("analyses")
      .where("betaExpiresAt", "<=", limitDeadline);
    if (minExpiresAt) query = query.where("betaExpiresAt", ">=", minExpiresAt);
    query = query.orderBy("betaExpiresAt", "asc").orderBy(FieldPath.documentId(), "asc").limit(limit);
    if (afterDoc) {
      query = query.startAfter(afterDoc);
    } else if (startAfterCursor) {
      const parts = cursorTimestampParts(startAfterCursor);
      const ts = new Timestamp(parts.seconds, parts.nanoseconds);
      // Eski ms imlecinde alt-milisaniye kayıtlarını atlamamak için startAt kullanılır.
      query = isLegacyCursor
        ? query.startAt(Timestamp.fromMillis(startAfterCursor.lastExpiresAtMs))
        : query.startAfter(ts, startAfterCursor.lastDocPath);
    }
    return query.get();
  });

  const minExpiresAt = savedCursor ? Timestamp.fromMillis(Math.min(savedCursor.lastExpiresAtMs, now)) : undefined;
  let scanned = 0;
  let deleted = 0;
  let skippedLease = 0;
  let skippedInvalidOwner = 0;
  let storageFailures = 0;
  let firestoreFailures = 0;
  let otherFailures = 0;
  let pageCursor: unknown = null;
  let lastProcessedDoc: { expiresAtMs: number; expiresAtSeconds: number; expiresAtNanos: number; path: string } | null = null;
  let oldestOverdueMs: number | null = null;
  let wrapped = false;
  let budgetExhausted = false;
  let brokeForBudget = false;

  let page = 0;
  let legacySkipPages = legacyCursor ? 10 : 0;
  let legacyExtraReads = 0;
  while (page < maxPages) {
    const batch = await fetchPage(deadline, pageSize, pageCursor, minExpiresAt, pageCursor ? null : savedCursor, legacyCursor);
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
      const docExpiresAtSeconds = rawExpiry instanceof Timestamp ? rawExpiry.seconds : Math.floor((savedCursor?.lastExpiresAtMs ?? now) / 1000);
      const docExpiresAtNanos = rawExpiry instanceof Timestamp ? rawExpiry.nanoseconds : 0;

      if (savedCursor && docExpiresAtMs !== null) {
        const cmp = compareRetentionCursor(
          { lastExpiresAtMs: docExpiresAtMs, lastExpiresAtSeconds: docExpiresAtSeconds, lastExpiresAtNanos: docExpiresAtNanos, lastDocPath: docPath, updatedAt: 0 },
          savedCursor,
        );
        if (cmp <= 0) continue;
      }

      // Silme bütçesi dolduğunda işlenmemiş sonraki kaydı imlece almadan dur; sonraki tur ilk bu kaydı görsün.
      if (deleted >= pageSize) {
        budgetExhausted = true;
        brokeForBudget = true;
        break;
      }

      processedInBatch += 1;
      scanned += 1;
      if (docExpiresAtMs !== null && (oldestOverdueMs === null || docExpiresAtMs < oldestOverdueMs)) {
        oldestOverdueMs = docExpiresAtMs;
      }
      lastProcessedDoc = {
        expiresAtMs: docExpiresAtMs ?? savedCursor?.lastExpiresAtMs ?? now,
        expiresAtSeconds: docExpiresAtMs !== null ? docExpiresAtSeconds : (savedCursor?.lastExpiresAtSeconds ?? Math.floor(now / 1000)),
        expiresAtNanos: docExpiresAtMs !== null ? docExpiresAtNanos : (savedCursor?.lastExpiresAtNanos ?? 0),
        path: docPath,
      };
      if (!owner || owner.parent.path !== "users") {
        skippedLease += 1;
        skippedInvalidOwner += 1;
        continue;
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
    if (brokeForBudget) break;
    if (batch.docs.length < pageSize) {
      if (deleted >= pageSize) {
        budgetExhausted = true;
      } else {
        wrapped = true;
      }
      break;
    }
    if (deleted >= pageSize) {
      budgetExhausted = true;
      break;
    }
    pageCursor = batch.docs[batch.docs.length - 1];
    if (processedInBatch === 0 && legacySkipPages > 0) {
      legacySkipPages -= 1;
      legacyExtraReads += batch.docs.length;
      continue;
    }
    page += 1;
    if (page >= maxPages) budgetExhausted = true;
  }

  const nextCursor: RetentionCursor | null = !wrapped && budgetExhausted && lastProcessedDoc
    ? {
        lastExpiresAtMs: lastProcessedDoc.expiresAtMs,
        lastExpiresAtSeconds: lastProcessedDoc.expiresAtSeconds,
        lastExpiresAtNanos: lastProcessedDoc.expiresAtNanos,
        lastDocPath: lastProcessedDoc.path,
        version: 2,
        updatedAt: now,
      }
    : null;
  let cursorWriteFailed = false;
  if (nextCursor !== null || savedCursor !== null || cursorFallback) {
    try {
      await cursorStore.write(nextCursor, savedCursor);
    } catch (error) {
      cursorWriteFailed = true;
      logWarn("beta-retention-cursor-write-failed", { reason: retentionFailureCode(error) });
    }
  }

  logInfo("beta-retention-cleanup-summary", {
    scanned,
    deleted,
    skippedLease,
    skippedInvalidOwner,
    storageFailures,
    firestoreFailures,
    otherFailures,
    wrapped,
    budgetExhausted,
    cursorFallback,
    cursorReadFailed,
    cursorWriteFailed,
    legacyExtraReads,
    oldestOverdueAgeMs: oldestOverdueMs !== null ? Math.max(0, now - oldestOverdueMs) : 0,
  });

  const failures = storageFailures + firestoreFailures + otherFailures;
  if (failures) throw new Error(`Beta cleanup needs a retry for ${failures} analyses.`);
  return { expired: scanned, deleted };
}
