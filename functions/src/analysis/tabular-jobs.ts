import { randomUUID } from "node:crypto";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { warn } from "firebase-functions/logger";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { getQuotaDay, resolveAnalysisSourcePath } from "../contracts";
import { createGeminiGenerate, GEMINI_LIMITS, GEMINI_MODEL, GeminiError, type GeminiGenerate } from "./gemini";
import { readGeminiKey } from "./gemini-secret";
import { NarrativeProviderError, type NarrativeProviderId } from "./narrative-provider";
import { createOpenAiGenerate, OPENAI_MODEL } from "./openai";
import { readOpenAiKey } from "./openai-secret";
import { AnalysisPacketBudgetError } from "./input-packet";
import { assertAiArtifactSourceBudget, encodeAiArtifact, preparedAnalysis, verifyPreparedSelection, type AiArtifact } from "./tabular-storage";
import { computeTable, WorkerError } from "./python-worker";
import { analysisFingerprint, createTabularPacket, interpretTable, NarrativeRejection } from "./tabular-result";
import { AI_JOB_LIMITS, hasActiveAnalysisLease, startAnalysisSchema, type AiJob, type AnalysisAccess, type AnalysisFailure } from "./tabular-contract";
import { isAnalysisEmulator, tabularAnalysisAccess } from "./tabular-rollout";
import { geminiQuotaDay, legacyProviderQuotaDays, nextQuotaReset, providerBackoffPath } from "./provider-calendar";
import { readOriginalTable } from "./analysis-source";
import { assertSyntheticSource, matchesSyntheticRequest, trialFixtures, verifySyntheticCells, type SyntheticGrant } from "./tabular-acceptance";
import { verifySyntheticLedger } from "./tabular-probe";

const maxInvocationSeconds = 180;

// Platform süresi dolmadan başarısız işin Firestore kaydı ve temizliği için pay bırakır.
export function analysisStageBudget(invokedAt: number, now: number, limit: number) {
  const available = invokedAt + (maxInvocationSeconds - 15) * 1000 - now;
  if (available < 1000) throw new WorkerError("timeout");
  return Math.min(available, limit);
}

// Eksik sayaç sıfırdır. Bozuk saklanmış sayaç yeni ücretli izin açamaz.
function quotaCount(value: unknown) {
  if (value === undefined) return 0;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new HttpsError("failed-precondition", "Analiz kotası doğrulanamadı.", { analysisFailure: "configuration" });
  }
  return value;
}

// Tekilleştirilmiş iş için hazır sonuç veya aktif deneme döner. Farklı kapsam mevcut işi değiştiremez.
function reuseAnalysis(previous: (AiJob & { fingerprint?: string }) | undefined, fingerprint: string, now: number) {
  if (previous?.status === "completed") {
    if (previous.fingerprint !== fingerprint) throw new HttpsError("failed-precondition", "Tamamlanan analiz korunur. Farklı bir kapsam için yeni çalışma oluşturun.");
    return { state: "completed" as const, job: previous };
  }
  if (previous && hasActiveAnalysisLease(previous, now)) {
    if (previous.fingerprint !== fingerprint) throw new HttpsError("failed-precondition", "Devam eden analizin kapsamı değiştirilemez.");
    return { state: "running" as const, job: previous };
  }
}

// Atomik kabul hem tekrar çağrıyı tekilleştirir hem kullanıcı/proje maliyet sınırını sunucuda uygular.
export async function reserveAnalysis(uid: string, input: ReturnType<typeof startAnalysisSchema.parse>, fingerprint: string, now = Date.now(), artifactAttempt?: string, syntheticExpiresAt?: number) {
  const db = getFirestore(), ref = db.doc(`users/${uid}/analyses/${input.id}`), day = getQuotaDay(new Date(now));
  const providerDay = geminiQuotaDay(now);
  return db.runTransaction(async tx => {
    const ownerRef = db.doc(`users/${uid}`), ownQuota = db.doc(`users/${uid}/aiQuotas/${day}`);
    const globalQuota = db.doc(`internalAnalysisQuotas/pacific-${providerDay}`);
    const legacy = legacyProviderQuotaDays(providerDay).map(date => db.doc(`internalAnalysisQuotas/${date}`));
    const [owner, current, own, global, backoff, ...old] = await tx.getAll(ownerRef, ref, ownQuota, globalQuota, db.doc(providerBackoffPath), ...legacy);
    if (!current.exists) throw new HttpsError("not-found", "Analiz bulunamadı.");
    if (owner.data()?.deletingAccount || current.data()?.status !== "completed") throw new HttpsError("failed-precondition", "Önce belge hazırlığını tamamlayın.");
    const previous = current.data()?.ai as (AiJob & { fingerprint?: string; quotaDay?: string }) | undefined;
    if (syntheticExpiresAt !== undefined && syntheticExpiresAt <= Date.now()) {
      throw new HttpsError("permission-denied", "Sentetik prova yetkisinin süresi doldu.");
    }
    const reused = reuseAnalysis(previous, fingerprint, now);
    if (reused) return reused;
    if (syntheticExpiresAt !== undefined && previous) {
      throw new HttpsError("resource-exhausted", "Bu sentetik prova için tek deneme hakkı kullanıldı.", { analysisLimit: "attempts" });
    }
    if (artifactAttempt !== undefined && current.data()?.artifactAttempt !== artifactAttempt) {
      throw new HttpsError("failed-precondition", "Belge hazırlığı bu sırada değişti. Tabloyu yeniden seçin.", { analysisFailure: "invalid-data" });
    }
    if ((previous?.attempts ?? 0) >= AI_JOB_LIMITS.attempts) throw new HttpsError("resource-exhausted", "Bu çalışma için analiz deneme sınırına ulaşıldı.", { analysisLimit: "attempts" });
    if (previous?.status === "failed" && Number.isFinite(previous.retryAfter) && now < previous.retryAfter!) {
      throw new HttpsError("resource-exhausted", "Yeniden denemeden önce kısa bir süre bekleyin.", { analysisFailure: previous.error, retryAfter: previous.retryAfter });
    }
    const newDayAdmission = previous?.quotaDay !== day;
    const ownCount = quotaCount(own.data()?.count), globalCount = quotaCount(global.data()?.count);
    if (newDayAdmission && ownCount >= AI_JOB_LIMITS.dailyPerUser) {
      throw new HttpsError("resource-exhausted", "Günlük kullanıcı analiz kotasına ulaşıldı.", {
        analysisLimit: "user-day", retryAfter: nextQuotaReset(now, time => getQuotaDay(new Date(time))),
      });
    }
    if (globalCount + old.reduce((sum, entry) => sum + quotaCount(entry.data()?.count), 0) >= AI_JOB_LIMITS.dailyGlobal) {
      throw new HttpsError("resource-exhausted", "Günlük analiz kapasitesine ulaşıldı.", {
        analysisLimit: "provider-day", retryAfter: nextQuotaReset(now, geminiQuotaDay),
      });
    }
    const pause = backoff.data();
    if (typeof pause?.retryAfter === "number" && Number.isFinite(pause.retryAfter) && now < pause.retryAfter) {
      const reason = pause.reason === "provider-rate-limit" ? "provider-rate-limit" : "provider-busy";
      throw new HttpsError("resource-exhausted", "Analiz servisi geçici olarak beklemede.", { analysisFailure: reason, retryAfter: pause.retryAfter });
    }
    const job = { status: "running" as const, attemptId: randomUUID(), attempts: (previous?.attempts ?? 0) + 1, startedAt: now,
      leaseUntil: now + AI_JOB_LIMITS.leaseMs, maxAttempts: AI_JOB_LIMITS.attempts, stage: "calculating" as const,
      locale: input.locale, sourceId: input.sourceId, selection: input.selection, fingerprint, quotaDay: day };
    tx.update(ref, { ai: job, updatedAt: now });
    if (newDayAdmission) tx.set(ownQuota, { count: ownCount + 1 });
    tx.set(globalQuota, { count: globalCount + 1 });
    return { state: "started" as const, job };
  });
}

// Canlı anlatı sağlayıcısını seçer; varsayılan her zaman gemini-3.8-flash kalır, geçersiz değer reddedilir.
export function resolveNarrativeProvider(raw = process.env.INCAGEN_NARRATIVE_PROVIDER): NarrativeProviderId {
  if (!raw || raw.trim() === "" || raw.trim() === "gemini") return "gemini";
  if (raw.trim() === "openai") return "openai";
  throw new HttpsError("failed-precondition", "Geçersiz anlatı sağlayıcı ayarı.", { analysisFailure: "configuration" });
}

// Teknik istisnaları sınırlı kullanıcı durumlarına çevirir; ham model/parser/anahtar hatası kaydedilmez.
export function failureCode(error: unknown): AnalysisFailure {
  if (error instanceof WorkerError) return error.code;
  if (error instanceof AnalysisPacketBudgetError) return "scope-limit";
  if (error instanceof NarrativeProviderError) {
    if (error.code === "not-configured" || error.code === "credential-rejected") return "configuration";
    if (error.code === "busy") return "provider-busy";
    if (error.code === "rate-limited") return "provider-rate-limit";
    if (error.code === "timeout") return "timeout";
    if (error.code === "invalid-response" || error.code === "invalid-input") return "validation";
    return "provider";
  }
  if (error instanceof GeminiError) {
    if (error.code === "not-configured" || error.code === "credential-rejected") return "configuration";
    if (error.code === "busy") return "provider-busy";
    if (error.code === "rate-limited") return "provider-rate-limit";
    if (error.code === "timeout") return "timeout";
    if (error.code === "invalid-response" || error.code === "invalid-input") return "validation";
    return "provider";
  }
  return "validation";
}

// Silinen/kapanan veya yeni denemeye geçmiş kayda geç gelen bir sonuç yazılamaz.
export async function completeAnalysis(uid: string, id: string, attemptId: string, completed: AiJob) {
  const db = getFirestore(), ref = db.doc(`users/${uid}/analyses/${id}`);
  return db.runTransaction(async tx => {
    const [owner, current] = await Promise.all([tx.get(db.doc(`users/${uid}`)), tx.get(ref)]);
    const data = current.data(), now = Date.now();
    if (owner.data()?.deletingAccount || data?.status !== "completed" || data.ai?.attemptId !== attemptId || !hasActiveAnalysisLease(data.ai, now)) return false;
    tx.update(ref, { ai: completed, updatedAt: now });
    return true;
  });
}

// Bir sonraki dış işlemden önce sahiplik ve deneme hâlâ geçerliyse gerçek aşamayı günceller.
async function advanceAnalysis(uid: string, id: string, attemptId: string, stage: AiJob["stage"]) {
  const db = getFirestore(), ref = db.doc(`users/${uid}/analyses/${id}`);
  const valid = await db.runTransaction(async tx => {
    const [owner, current] = await Promise.all([tx.get(db.doc(`users/${uid}`)), tx.get(ref)]);
    const data = current.data();
    if (owner.data()?.deletingAccount || data?.status !== "completed" || data.ai?.attemptId !== attemptId || data.ai.status !== "running") return false;
    if (!hasActiveAnalysisLease(data.ai, Date.now())) throw new WorkerError("timeout");
    tx.update(ref, { "ai.stage": stage }); return true;
  });
  if (!valid) throw new HttpsError("aborted", "Çalışma değişti veya silindi; işlem durduruldu.");
}

// Kararsız commit yanıtında yayındaki nesneyi silmeden önce kayıt bağlantısını tekrar denetler.
export function failureDisposition(record: { status?: string; ai?: Partial<AiJob> } | undefined, attemptId: string, path: string, savedHash?: string) {
  const job = record?.ai;
  if (job?.artifactPath === path) {
    if (record?.status === "completed" && job.attemptId === attemptId && job.status === "completed"
      && savedHash !== undefined && job.artifactSha256 === savedHash) return "published";
    return "preserve";
  }
  if (record?.status === "completed" && job?.attemptId === attemptId && job.status === "running") return "fail";
  return "unreferenced";
}

export interface StartAnalysisOptions {
  access?: AnalysisAccess;
  provider?: NarrativeProviderId;
  generate?: GeminiGenerate;
  readKey?: () => Promise<string>;
  readOpenAiKey?: () => Promise<string>;
  openAiFetch?: typeof fetch;
  syntheticGrant?: SyntheticGrant;
}

// İstek doğrulama, rollout kapısı, Python hesabı, model çağrısı ve sonucu Atomik hata kaydıyla yürütür.
export async function executeStartAnalysis(uid: string | undefined, rawData: unknown, options: StartAnalysisOptions = {}) {
  const invokedAt = Date.now();
  const parsed = startAnalysisSchema.safeParse(rawData);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Analiz kapsamını kontrol edin.");
  const input = parsed.data;
  const grant = options.syntheticGrant;
  const { data, ref } = await preparedAnalysis(uid, input.id);
  const access = options.access ?? tabularAnalysisAccess();
  if (access === "closed") throw new HttpsError("failed-precondition", "Analiz servisi şu anda kullanılamıyor.", { analysisFailure: "configuration" });
  if (access === "invite-required") throw new HttpsError("permission-denied", "Bu hesap tablo analizi betasına dahil değil.", { analysisAccess: access });
  const source = data.report.sources.find(source => source.id === input.sourceId && /\.(csv|xlsx)$/i.test(source.name));
  if (!source || !data.objective?.trim()) throw new HttpsError("failed-precondition", "Analiz için CSV veya XLSX tablosu ve bir hedef seçin.");
  if (grant) {
    assertSyntheticSource(grant, source, data);
    if (!matchesSyntheticRequest(grant, input)) {
      throw new HttpsError("permission-denied", "Sentetik prova yetkisi kapsamla eşleşmiyor.");
    }
  }
  if (input.checkOnly) {
    await verifyPreparedSelection(uid!, input.id, data.artifactAttempt, source, input.selection);
    return { id: input.id, status: "available" as const, checkOnly: true };
  }
  const fingerprint = analysisFingerprint(source.sha256, source.id, input.selection, input.locale);
  const reused = reuseAnalysis(data.ai, fingerprint, Date.now());
  if (reused) return { id: input.id, status: reused.state, reused: true };
  await verifyPreparedSelection(uid!, input.id, data.artifactAttempt, source, input.selection);
  const reservation = await reserveAnalysis(uid!, input, fingerprint, Date.now(), data.artifactAttempt, grant?.expiresAt);
  if (reservation.state !== "started") return { id: input.id, status: reservation.state, reused: true };
  const job = reservation.job, bucket = getStorage().bucket(), startedAt = Date.now();
  const artifactPath = `derived/${uid}/analyses/${input.id}/ai/${job.attemptId}.json.gz`;
  let savedHash: string | undefined;
  let phase: "source" | "python" | "model" | "save" = "source";
  const measurement: Pick<AiJob, "inputBytes" | "pythonMs" | "modelMs" | "usage" | "model"> = {};
  try {
    const budget = (limit: number) => analysisStageBudget(invokedAt, Date.now(), limit);
    const raw = await readOriginalTable(bucket, resolveAnalysisSourcePath(uid!, input.id, source.id, data.manifest), source, budget(25_000));
    phase = "python";
    const pythonStarted = Date.now();
    const worker = await computeTable(raw, source.id, source.name, input.selection, budget(70_000)).finally(() => {
      measurement.pythonMs = Date.now() - pythonStarted;
    });
    if (worker.document.sourceId !== source.id || worker.document.sha256 !== source.sha256 || worker.document.fileName !== source.name
      || worker.scope.sheet !== input.selection.sheet || worker.document.chunks.some(chunk => (chunk.locator.sheet ?? null) !== input.selection.sheet)
      || analysisFingerprint(source.sha256, source.id, worker.scope.selection, input.locale) !== fingerprint) throw new WorkerError("invalid-data");
    if (grant) {
      const fixture = trialFixtures[grant.format];
      verifySyntheticLedger(worker, fixture, grant.sha256);
      if (!verifySyntheticCells(worker, grant.format)) throw new WorkerError("invalid-data");
    }
    const packet = createTabularPacket(input.id, data.objective, worker, input.locale);
    const artifactBase: Omit<AiArtifact, "result"> = { version: 1, sources: [worker.document], scope: worker.scope, locale: input.locale };
    assertAiArtifactSourceBudget(artifactBase);
    await advanceAnalysis(uid!, input.id, job.attemptId, "interpreting");
    phase = "model";
    const emulator = isAnalysisEmulator();
    const provider = options.provider ?? resolveNarrativeProvider();
    const activeModel = emulator ? "emulator" : provider === "openai" ? OPENAI_MODEL : GEMINI_MODEL;
    let generateFn: GeminiGenerate;
    let useFixedEmulatorText = false;
    if (options.generate) {
      generateFn = options.generate;
    } else if (emulator) {
      useFixedEmulatorText = true;
      generateFn = async () => "";
    } else if (provider === "openai") {
      // 061-100: OpenAI seçiliyse sessiz Gemini yedeklemesi yapılmaz; anahtar ayrı sırdan okunur.
      const key = await (options.readOpenAiKey ?? readOpenAiKey)();
      generateFn = createOpenAiGenerate(
        key,
        usage => { measurement.usage = usage; },
        options.openAiFetch ? { fetchImpl: options.openAiFetch } : undefined,
      );
    } else {
      const key = await (options.readKey ?? readGeminiKey)();
      generateFn = createGeminiGenerate(key, usage => { measurement.usage = usage; });
    }
    const result = await interpretTable(packet, input.locale, async request => {
      const started = Date.now();
      if (grant && grant.expiresAt <= Date.now()) throw new HttpsError("permission-denied", "Sentetik prova yetkisinin süresi doldu.");
      const timeoutMs = budget(request.timeoutMs ?? GEMINI_LIMITS.analysisTimeoutMs);
      measurement.inputBytes = packet.inputBytes;
      measurement.model = activeModel;
      try { return await generateFn({ ...request, timeoutMs }); }
      finally { measurement.modelMs = Date.now() - started; }
    }, useFixedEmulatorText);
    phase = "save";
    budget(5000);
    await advanceAnalysis(uid!, input.id, job.attemptId, "saving");
    if (Buffer.byteLength(JSON.stringify(result)) > AI_JOB_LIMITS.outputBytes) throw new WorkerError("scope-limit");
    const { compressed, sha256 } = encodeAiArtifact({ ...artifactBase, result });
    await bucket.file(artifactPath).save(compressed, { resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType: "application/gzip", cacheControl: "private, no-store" } });
    savedHash = sha256;
    const completed: AiJob = { ...job, ...measurement, stage: "saving", status: "completed", finishedAt: Date.now(),
      artifactPath, artifactSha256: savedHash, model: activeModel, durationMs: Date.now() - startedAt };
    const committed = await completeAnalysis(uid!, input.id, job.attemptId, completed);
    if (!committed) {
      if (!hasActiveAnalysisLease(job, Date.now())) throw new WorkerError("timeout");
      throw new HttpsError("aborted", "Çalışma değişti veya silindi; sonuç kaydedilmedi.");
    }
    return { id: input.id, status: "completed", reused: false };
  } catch (error) {
    const failure = failureCode(error), finishedAt = Date.now();
    const retryDelay = failure === "provider-rate-limit" ? AI_JOB_LIMITS.rateLimitDelayMs
      : failure === "provider-busy" || failure === "timeout" ? AI_JOB_LIMITS.retryDelayMs : 0;
    const failureDetails = { analysisFailure: failure, ...(retryDelay ? { retryAfter: finishedAt + retryDelay } : {}) };
    const disposition = await getFirestore().runTransaction(async tx => {
      const current = await tx.get(ref);
      const next = failureDisposition(current.data(), job.attemptId, artifactPath, savedHash);
      if (next === "fail" && failureDetails.retryAfter !== undefined && (failure === "provider-busy" || failure === "provider-rate-limit")) {
        const backoff = getFirestore().doc(providerBackoffPath);
        const previous = (await tx.get(backoff)).data();
        if (!Number.isFinite(previous?.retryAfter) || previous!.retryAfter < failureDetails.retryAfter) {
          tx.set(backoff, { reason: failure, retryAfter: failureDetails.retryAfter });
        }
      }
      if (next === "fail") tx.update(ref, { ai: { ...job, ...measurement, status: "failed", finishedAt, error: failure, durationMs: finishedAt - startedAt,
        ...(error instanceof NarrativeRejection ? { validationReason: error.reason, ...(error.fieldGroup ? { validationField: error.fieldGroup } : {}) } : {}),
        ...(failureDetails.retryAfter !== undefined ? { retryAfter: failureDetails.retryAfter } : {}) }, updatedAt: finishedAt });
      return next;
    }).catch(() => {
      warn("analysis-finalization-unconfirmed", { failure });
      return "preserve" as const;
    });
    if (disposition === "published") return { id: input.id, status: "completed", reused: false };
    if (disposition === "fail") warn("tabular-analysis-failed", { failure, phase, durationMs: finishedAt - startedAt,
      ...(error instanceof NarrativeRejection ? { narrativeReason: error.reason, ...(error.fieldGroup ? { narrativeField: error.fieldGroup } : {}), locale: input.locale } : {}),
      ...(measurement.pythonMs === undefined ? {} : { pythonMs: measurement.pythonMs }),
      ...(measurement.modelMs === undefined ? {} : { modelMs: measurement.modelMs }) });
    if (savedHash && (disposition === "fail" || disposition === "unreferenced")) {
      await bucket.file(artifactPath).delete({ ignoreNotFound: true }).catch(() => {
        warn("analysis-artifact-cleanup-failed", { failure });
      });
    }
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("failed-precondition", "Analiz tamamlanamadı. Kaynakları ve analiz kapsamını kontrol edip yeniden deneyin.", failureDetails);
  }
}

// Kullanıcı onayıyla tek tabloyu hesaplar ve yorumlar; otomatik ücretli retry veya metrik tahmini yapmaz.
export const startAnalysis = onCall({ region: "europe-west1", timeoutSeconds: maxInvocationSeconds, memory: "1GiB", maxInstances: 2, concurrency: 1 }, async request => {
  return executeStartAnalysis(request.auth?.uid, request.data, { access: tabularAnalysisAccess(request.auth?.token.incagenTabularBeta) });
});
