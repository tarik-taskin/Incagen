import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { httpsCallable } from "firebase/functions";
import { ref, uploadBytesResumable, type UploadTask } from "firebase/storage";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { ANALYSIS_OBJECTIVE_MAX_LENGTH, createSchema, LIMITS, type CreateAnalysis, type UploadFileCheck } from "../../functions/src/contracts";
import { computeFileSha256 } from "../features/files/file-hash";
import { applyMonotonicProgress } from "../features/files/upload-progress";
import { useFileSelectionState } from "../hooks/use-file-selection";
import { type PreparedFile } from "../features/files/file-rules";
import { WorkspaceContext, type Draft, type PreparationOutcome, type PreparationPhase, type UploadingFile } from "../lib/workspace-context";
import type { PreviousScopeHint } from "../features/reports/scope-reuse";
import { useBeforeUnload } from "../hooks/use-before-unload";
import { getServices } from "../lib/firebase";
import { userError } from "../lib/errors";
import { authOnlyPreview } from "../lib/deployment-mode";
import { tr } from "../i18n/tr";

// Gönderilen taslağın dosya ve metin kimliğini değişim denetimi için serileştirir.
function buildDraftSignature(draft: Draft, files: readonly PreparedFile[]) {
  return JSON.stringify({
    body: {
      title: draft.title,
      business: draft.business,
      objective: draft.objective,
      files: files.map(({ file }) => ({ name: file.name, size: file.size, contentType: file.type || "application/octet-stream" })),
    },
    ids: files.map(f => f.id),
  });
}

// Oturum boyunca dosya taslağını ve yüklemeyi yaşatır; sayfa değişimi işi kesmez.
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const selection = useFileSelectionState();
  const [draftState, setDraftState] = useState<{ draft: Draft; originalObjective: string | null }>({ draft: { title: "", business: "", objective: "" }, originalObjective: null });
  const { draft, originalObjective } = draftState;
  const [phase, setPhase] = useState<PreparationPhase>("idle");
  const busy = phase !== "idle";
  const [uploadingFile, setUploadingFile] = useState<UploadingFile | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [activeId, setActiveId] = useState("");
  const [draftAnalysisId, setDraftAnalysisId] = useState("");
  const [outcome, setOutcome] = useState<PreparationOutcome | null>(null);
  const [reusedNotice, setReusedNotice] = useState(false);
  const [reusedScopeHint, setReusedScopeHint] = useState<PreviousScopeHint | null>(null);
  const [pendingJob, setPendingJob] = useState<{ id: string; seq: number } | null>(null);
  const active = useRef(true);
  const task = useRef<UploadTask | null>(null);
  const hashAbortRef = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const cancelled = useRef(false);
  const request = useRef<{ signature: string; id: string } | null>(null);
  const latestSignatureRef = useRef("");
  const draftInstanceRef = useRef(1);
  const jobSeqRef = useRef(0);
  const outcomeRef = useRef<PreparationOutcome | null>(null);
  const jobDraftBindingsRef = useRef(new Map<string, { instanceId: number; signature: string }>());
  useBeforeUnload(selection.files.length > 0 || busy);

  useLayoutEffect(() => {
    latestSignatureRef.current = buildDraftSignature(draft, selection.files);
    outcomeRef.current = outcome;
  }, [draft, selection.files, outcome]);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      cancelled.current = true;
      hashAbortRef.current?.abort();
      task.current?.cancel();
    };
  }, []);

  // Kullanıcının hedefi değişince eski geri alma kaydını bırakır; başlık/işletme düzenlemek bu kaydı bozmaz.
  function setDraft(update: (draft: Draft) => Draft) {
    setDraftState(current => {
      const next = update(current.draft);
      return { draft: next, originalObjective: next.objective === current.draft.objective ? current.originalObjective : null };
    });
  }

  // Birden fazla örnek denense de ilk kullanıcı metnini oturum içindeki taslakla birlikte korur.
  function applyObjectiveExample(objective: string) {
    if (lock.current) return;
    setDraftState(current => current.draft.objective === objective ? current : { draft: { ...current.draft, objective }, originalObjective: current.originalObjective ?? current.draft.objective });
  }

  // Yalnız örnek seçimiyle değişen hedefi geri alır; sonradan yazılmış kullanıcı metnine dokunmaz.
  function undoObjectiveExample() {
    if (lock.current) return;
    setDraftState(current => current.originalObjective === null ? current : { draft: { ...current.draft, objective: current.originalObjective }, originalObjective: null });
  }

  // Önceki bir analizin işletme ve hedef bilgisini seçili yerel dosyaları bozmadan yeni taslağa aktarır.
  function reuseSetup(setup: { business: string; objective: string; scopeHint?: PreviousScopeHint }) {
    if (lock.current) return false;
    const nextBusiness = setup.business.trim().slice(0, 100);
    const nextObjective = setup.objective.trim().slice(0, ANALYSIS_OBJECTIVE_MAX_LENGTH);
    setDraftState(current => {
      const objectiveChanged = nextObjective.length > 0 && nextObjective !== current.draft.objective;
      return {
        draft: {
          ...current.draft,
          business: nextBusiness || current.draft.business,
          objective: nextObjective || current.draft.objective,
        },
        originalObjective: objectiveChanged ? (current.originalObjective ?? current.draft.objective) : current.originalObjective,
      };
    });
    setReusedScopeHint(setup.scopeHint ?? null);
    setReusedNotice(true);
    return true;
  }

  function dismissReusedNotice() {
    setReusedNotice(false);
  }

  function dismissReusedScopeHint() {
    setReusedScopeHint(null);
  }

  // Yalnız rapor veya gezinmede bildirim görünürlüğünü gizler; arka plandaki tamamlama ve taslak temizleme takibini kesmez.
  function dismissOutcome() {
    setOutcome(null);
  }

  // Kullanıcı bildirimi "Kapat" ile açıkça kapattığında bildirimi gizler ve sürmekte olan Firestore takibini durdurur.
  function closeOutcome() {
    jobSeqRef.current += 1;
    setOutcome(null);
    setPendingJob(null);
  }

  const wrappedSelection = useMemo(() => ({
    ...selection,
    // Yerel dosyalar tamamen temizlendiğinde yeni taslak örneği başlar; eski inceleme kaydının sahipliği ve eşleşmesi geri gelmez.
    removeFile: (fileId: string) => {
      const removesLastFile = selection.files.length <= 1 && selection.files.some(file => file.id === fileId);
      if (removesLastFile) {
        draftInstanceRef.current += 1;
        request.current = null;
        if (draftAnalysisId) jobDraftBindingsRef.current.delete(draftAnalysisId);
        setDraftAnalysisId("");
      }
      selection.removeFile(fileId);
    },
    clearFiles: () => {
      draftInstanceRef.current += 1;
      request.current = null;
      if (draftAnalysisId) jobDraftBindingsRef.current.delete(draftAnalysisId);
      setDraftAnalysisId("");
      selection.clearFiles();
    },
  }), [selection, draftAnalysisId]);

  // Yalnız aynı taslak örneğinde gönderilenle hâlâ birebir eşleşen taslağın dosya, başlık ve hedefini temizler; işletme ve diğer işler kalır.
  function clearMatchedDraft(expectedInstanceId: number, expectedSignature: string) {
    if (draftInstanceRef.current !== expectedInstanceId || latestSignatureRef.current !== expectedSignature) return;
    draftInstanceRef.current += 1;
    selection.clearFiles();
    setDraftState(current => ({ draft: { ...current.draft, title: "", objective: "" }, originalObjective: null }));
    setDraftAnalysisId("");
    setProgress(0);
    setError("");
    if (request.current?.signature === expectedSignature) {
      request.current = null;
    }
  }

  const clearMatchedDraftRef = useRef(clearMatchedDraft);
  useLayoutEffect(() => {
    clearMatchedDraftRef.current = clearMatchedDraft;
  });

  const pendingJobId = pendingJob?.id ?? "";
  const pendingJobSeq = pendingJob?.seq ?? 0;
  // Rapor görünürlüğünden bağımsız olarak sürmekte olan kaydın Firestore belgesini tek dinleyiciyle izler; eski iş güncellemelerinin yeni işi ezmesini engeller.
  useEffect(() => {
    if (!pendingJobId || authOnlyPreview) return;
    const services = getServices();
    const uid = services.auth.currentUser?.uid;
    if (!uid) return;
    let watching = true;
    const isCurrentWatch = () => watching && active.current && services.auth.currentUser?.uid === uid && jobSeqRef.current === pendingJobSeq;
    const clearPending = () => {
      watching = false;
      setPendingJob(current => current?.id === pendingJobId && current.seq === pendingJobSeq ? null : current);
    };
    const clearProcessingOutcome = (nextOutcome: PreparationOutcome | null) => {
      setOutcome(current => current?.kind === "processing" && current.id === pendingJobId ? nextOutcome : current);
    };
    const unsubscribe = onSnapshot(
      doc(services.db, "users", uid, "analyses", pendingJobId),
      { includeMetadataChanges: true },
      snap => {
        // Geçici cache yokluğu veya eski bir terminal durum, kabul edilen sunucu işini kapatamaz.
        if (!isCurrentWatch() || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        if (!snap.exists()) {
          jobDraftBindingsRef.current.delete(pendingJobId);
          clearPending();
          clearProcessingOutcome(null);
          return;
        }
        const data = snap.data();
        const nextStatus = data?.status;
        if (nextStatus === "completed") {
          const binding = jobDraftBindingsRef.current.get(pendingJobId);
          if (binding) {
            jobDraftBindingsRef.current.delete(pendingJobId);
            clearMatchedDraftRef.current(binding.instanceId, binding.signature);
          }
          clearPending();
          clearProcessingOutcome({ kind: "ready", id: pendingJobId });
          return;
        }
        if (nextStatus === "review") {
          clearPending();
          clearProcessingOutcome({ kind: "review", id: pendingJobId });
          return;
        }
        if (nextStatus === "failed") {
          const message = typeof data?.error === "string" && data.error ? data.error : "Belgeler hazırlanamadı.";
          clearPending();
          if (outcomeRef.current?.kind === "processing" && outcomeRef.current.id === pendingJobId) {
            setError(message);
          }
          clearProcessingOutcome({ kind: "failed", id: pendingJobId, message });
          return;
        }
        if (nextStatus === "deleting") {
          jobDraftBindingsRef.current.delete(pendingJobId);
          clearPending();
          clearProcessingOutcome(null);
        }
      },
      () => {
        if (!isCurrentWatch()) return;
        clearPending();
        clearProcessingOutcome({ kind: "tracking-unavailable", id: pendingJobId });
      },
    );
    return () => {
      watching = false;
      unsubscribe();
    };
  }, [pendingJobId, pendingJobSeq]);

  // Aynı taslağı tekrar gönderirken aynı istek kimliğini kullanarak ağ belirsizliğinde çift iş açmaz.
  async function start() {
    if (lock.current) return;
    setError("");
    setOutcome(null);
    if (authOnlyPreview) { setError("Bu önizlemede belge hazırlama henüz etkin değil."); return; }
    if (!selection.files.length) { setError(tr.analysis.empty); return; }
    const body = {
      title: draft.title,
      business: draft.business,
      objective: draft.objective,
      files: selection.files.map(({ file }) => ({ name: file.name, size: file.size, contentType: file.type || "application/octet-stream" })),
    };
    const signature = buildDraftSignature(draft, selection.files);
    const isSamePendingRetry = request.current?.signature === signature;
    const candidateRequestId = isSamePendingRetry ? request.current!.id : crypto.randomUUID();
    const parsed = createSchema.safeParse({ ...body, requestId: candidateRequestId });
    if (!parsed.success) {
      setError(parsed.error.issues.some(issue => issue.path[0] === "objective")
        ? `Analiz hedefini belirtin (en fazla ${ANALYSIS_OBJECTIVE_MAX_LENGTH} karakter).`
        : `İşletme ve analiz başlığını doldurun. Free sınırları: ${LIMITS.files} dosya ve toplam ${LIMITS.totalBytes / 1024 ** 2} MB/analiz.`);
      return;
    }
    const submittedSeq = (jobSeqRef.current += 1);
    setPendingJob(null);
    if (!isSamePendingRetry) {
      request.current = { signature, id: candidateRequestId };
      draftInstanceRef.current += 1;
    }
    const submittedInstanceId = draftInstanceRef.current;
    const expectedUid = getServices().auth.currentUser?.uid;
    const isSameSession = () => active.current && getServices().auth.currentUser?.uid === expectedUid;
    let createdId = "";
    lock.current = true; cancelled.current = false; setDraftAnalysisId(""); setPhase("creating"); setUploadingFile(null); setProgress(0);
    hashAbortRef.current?.abort();
    const hashController = new AbortController();
    hashAbortRef.current = hashController;
    selection.dismissAcceptance();
    try {
      const services = getServices();
      const fileHashes = await Promise.all(selection.files.map(({ file }) => computeFileSha256(file, { signal: hashController.signal })));
      if (!isSameSession()) return;
      if (cancelled.current) throw new Error("Yükleme iptal edildi.");
      const createPayload: CreateAnalysis = {
        ...parsed.data,
        files: parsed.data.files.map((item, idx) => ({ ...item, sha256: fileHashes[idx] })),
      };
      const create = httpsCallable<CreateAnalysis, { id: string; paths: string[]; uploadedKeys?: string[]; fileChecks?: UploadFileCheck[] }>(services.functions, "createAnalysis");
      const { data } = await create(createPayload);
      if (!isSameSession()) return;
      if (cancelled.current) throw new Error("Yükleme iptal edildi.");
      createdId = data.id;
      jobDraftBindingsRef.current.set(createdId, { instanceId: submittedInstanceId, signature });
      setActiveId(createdId);
      setDraftAnalysisId(draftInstanceRef.current === submittedInstanceId && latestSignatureRef.current === signature ? createdId : "");
      const uid = services.auth.currentUser!.uid;
      const existing = await getDoc(doc(services.db, "users", uid, "analyses", createdId));
      if (!isSameSession()) return;
      const existingStatus = existing.data()?.status;
      if (["processing", "review", "completed"].includes(existingStatus)) {
        const ready = existingStatus === "completed";
        if (ready) {
          jobDraftBindingsRef.current.delete(createdId);
          clearMatchedDraft(submittedInstanceId, signature);
          setOutcome({ kind: "ready", id: createdId });
        } else if (existingStatus === "review") {
          setOutcome({ kind: "review", id: createdId });
        } else {
          setOutcome({ kind: "processing", id: createdId });
          setPendingJob({ id: createdId, seq: submittedSeq });
        }
        return { id: createdId, ready };
      }
      const unreadable = (data.fileChecks ?? []).find(item => item.state === "unreadable");
      if (unreadable) throw new Error("Sunucudaki dosya şu an doğrulanamadı; üzerine yazmadan yeniden deneyin.");
      const uploadedSet = new Set(data.uploadedKeys ?? []);
      const total = selection.files.reduce((n, f) => n + f.file.size, 0);
      let completed = 0;
      let maxBytesShown = 0;
      for (const [i, item] of selection.files.entries()) {
        if (!isSameSession()) return;
        if (cancelled.current) throw new Error("Yükleme iptal edildi.");
        const key = `file-${i}`;
        if (uploadedSet.has(key)) {
          completed += item.file.size;
          const next = applyMonotonicProgress(maxBytesShown, completed, total);
          maxBytesShown = next.bytes;
          setProgress(next.percent);
          continue;
        }
        setPhase("uploading");
        setUploadingFile({ name: item.file.name, index: i + 1, total: selection.files.length });
        await new Promise<void>((resolve, reject) => {
          const upload = uploadBytesResumable(ref(services.storage, data.paths[i]), item.file, {
            contentType: item.file.type || "application/octet-stream",
            customMetadata: { sha256: fileHashes[i] },
          });
          task.current = upload;
          upload.on("state_changed", snapshot => {
            if (isSameSession() && !cancelled.current) {
              const next = applyMonotonicProgress(maxBytesShown, completed + snapshot.bytesTransferred, total);
              maxBytesShown = next.bytes;
              setProgress(next.percent);
            }
          }, reject, () => {
            if (cancelled.current || !isSameSession()) reject(Object.assign(new Error("Yükleme iptal edildi."), { code: "storage/canceled" }));
            else resolve();
          });
        });
        completed += item.file.size;
      }
      task.current = null;
      if (!isSameSession()) return;
      if (cancelled.current) throw new Error("Yükleme iptal edildi.");
      setPhase("preparing");
      setUploadingFile(null);
      const result = await httpsCallable<{ id: string }, { needsReview?: boolean; ready: boolean }>(services.functions, "prepareAnalysis", { timeout: 310_000 })({ id: createdId });
      if (!isSameSession()) return;
      if (result.data.ready === true) {
        jobDraftBindingsRef.current.delete(createdId);
        clearMatchedDraft(submittedInstanceId, signature);
        setOutcome({ kind: "ready", id: createdId });
        return { id: createdId, ready: true };
      }
      if (result.data.needsReview === true) {
        setOutcome({ kind: "review", id: createdId });
        return { id: createdId, ready: false };
      }
      // Kabul edilen işin sonucunu tek abonelikten al. Bir kerelik önbellek okuması takibi engellemesin.
      setOutcome({ kind: "processing", id: createdId });
      setPendingJob({ id: createdId, seq: submittedSeq });
      return { id: createdId, ready: false };
    } catch (e) {
      if (!isSameSession()) return;
      if (cancelled.current) {
        const message = "Yükleme iptal edildi; dosyalarınız korundu.";
        setError(message);
        setOutcome({ kind: "cancelled", ...(createdId ? { id: createdId } : {}), message });
      } else {
        const message = userError(e);
        setError(message);
        setOutcome({ kind: "failed", ...(createdId ? { id: createdId } : {}), message });
      }
    } finally {
      task.current = null;
      lock.current = false;
      if (active.current) {
        setPhase("idle");
        setUploadingFile(null);
      }
    }
  }
  // Kesintiye uğrayan bir yüklemeyi sunucu manifesti ve mevcut dosyaları koruyarak yalnız eksik dosyalar için sürdürür.
  async function resumeUpload({
    analysisId,
    title,
    business,
    objective,
    manifest,
    filesByKey,
  }: {
    analysisId: string;
    title: string;
    business: string;
    objective: string;
    manifest: Record<string, { name: string; size: number; contentType: string; sha256?: string }>;
    filesByKey: Record<string, File>;
  }) {
    if (lock.current) return;
    setError("");
    setOutcome(null);
    const entries = Object.entries(manifest).sort(([a], [b]) => Number(a.replace("file-", "")) - Number(b.replace("file-", "")));
    const parsed = createSchema.safeParse({
      requestId: analysisId,
      title,
      business,
      objective,
      files: entries.map(([, entry]) => entry),
    });
    if (!parsed.success) {
      setError("Kayıtlı yükleme manifesti doğrulanamadı.");
      return;
    }

    const expectedUid = getServices().auth.currentUser?.uid;
    const isSameSession = () => active.current && getServices().auth.currentUser?.uid === expectedUid;
    if (!expectedUid) {
      setError("Kullanıcı oturumu bulunamadı.");
      return;
    }

    const submittedSeq = (jobSeqRef.current += 1);
    setPendingJob(null);
    lock.current = true;
    cancelled.current = false;
    setActiveId(analysisId);
    setPhase("creating");
    setUploadingFile(null);
    setProgress(0);
    try {
      const services = getServices();
      const create = httpsCallable<CreateAnalysis, { id: string; paths: string[]; uploadedKeys?: string[]; fileChecks?: UploadFileCheck[] }>(services.functions, "createAnalysis");
      // 012: Sürdürme çağrısı yalnız mevcut kaydı denetler; başka sekmede silinen kaydı yeniden oluşturmaz.
      const { data } = await create({ ...parsed.data, checkOnly: true });
      if (!isSameSession()) return;
      if (cancelled.current) throw new Error("Yükleme iptal edildi.");

      const checksByKey = new Map((data.fileChecks ?? []).map(item => [item.key, item]));
      const unreadable = (data.fileChecks ?? []).find(item => item.state === "unreadable");
      if (unreadable) throw new Error("Sunucudaki dosya şu an doğrulanamadı; üzerine yazmadan yeniden deneyin.");
      const legacyUnverified = (data.fileChecks ?? []).find(item => item.state === "legacy-unverified");
      if (legacyUnverified) throw new Error("Bu eski yarım yüklemenin içerik özeti bulunmuyor. Güvenli devam etmek için yeni bir analiz başlatın.");

      const uploadedSet = new Set(data.uploadedKeys ?? []);
      const missingEntries = entries.filter(([key]) => {
        const state = checksByKey.get(key)?.state;
        return state ? state !== "verified" : !uploadedSet.has(key);
      });
      const missingHashes: Record<string, string> = {};
      hashAbortRef.current?.abort();
      const hashController = new AbortController();
      hashAbortRef.current = hashController;
      for (const [key, entry] of missingEntries) {
        const candidate = filesByKey[key];
        if (!candidate) {
          throw new Error(`${entry.name}: Eksik dosya henüz seçilmedi.`);
        }
        const candidateType = candidate.type || "application/octet-stream";
        if (candidate.name !== entry.name || candidate.size !== entry.size || candidateType !== entry.contentType) {
          throw new Error(`${entry.name}: Seçilen dosya boyutu veya türü orijinal manifest ile eşleşmiyor.`);
        }
        const candidateHash = await computeFileSha256(candidate, { signal: hashController.signal });
        if (!isSameSession()) return;
        if (cancelled.current) throw new Error("Yükleme iptal edildi.");
        if (entry.sha256 && candidateHash !== entry.sha256) {
          throw new Error(`${entry.name}: Seçilen dosya içeriği orijinal manifest özetiyle eşleşmiyor.`);
        }
        missingHashes[key] = candidateHash;
      }

      const total = entries.reduce((sum, [, entry]) => sum + entry.size, 0);
      let completed = entries.reduce((sum, [key, entry]) => sum + (uploadedSet.has(key) ? entry.size : 0), 0);
      let maxBytesShown = completed;
      let uploadedBytes = 0;
      if (total > 0) setProgress(applyMonotonicProgress(0, completed, total).percent);

      for (const [idx, [key, entry]] of entries.entries()) {
        if (!isSameSession()) return;
        if (cancelled.current) throw new Error("Yükleme iptal edildi.");
        if (uploadedSet.has(key)) continue;
        const file = filesByKey[key];
        setPhase("uploading");
        setUploadingFile({ name: entry.name, index: idx + 1, total: entries.length });
        await new Promise<void>((resolve, reject) => {
          const upload = uploadBytesResumable(ref(services.storage, data.paths[idx]), file, {
            contentType: entry.contentType,
            ...(missingHashes[key] ? { customMetadata: { sha256: missingHashes[key] } } : {}),
          });
          task.current = upload;
          upload.on("state_changed", snapshot => {
            if (isSameSession() && !cancelled.current) {
              const next = applyMonotonicProgress(maxBytesShown, completed + snapshot.bytesTransferred, total);
              maxBytesShown = next.bytes;
              setProgress(next.percent);
            }
          }, reject, () => {
            if (cancelled.current || !isSameSession()) reject(Object.assign(new Error("Yükleme iptal edildi."), { code: "storage/canceled" }));
            else resolve();
          });
        });
        completed += entry.size;
        uploadedBytes += entry.size;
      }

      task.current = null;
      if (!isSameSession()) return;
      if (cancelled.current) throw new Error("Yükleme iptal edildi.");
      setPhase("preparing");
      setUploadingFile(null);
      const result = await httpsCallable<{ id: string }, { needsReview?: boolean; ready: boolean }>(services.functions, "prepareAnalysis", { timeout: 310_000 })({ id: analysisId });
      if (!isSameSession()) return;
      if (result.data.ready === true) {
        setOutcome({ kind: "ready", id: analysisId });
        return { id: analysisId, ready: true, skippedKeys: [...uploadedSet], uploadedBytes };
      }
      if (result.data.needsReview === true) {
        setOutcome({ kind: "review", id: analysisId });
        return { id: analysisId, ready: false, skippedKeys: [...uploadedSet], uploadedBytes };
      }
      setOutcome({ kind: "processing", id: analysisId });
      setPendingJob({ id: analysisId, seq: submittedSeq });
      return { id: analysisId, ready: false, skippedKeys: [...uploadedSet], uploadedBytes };
    } catch (e) {
      if (!isSameSession()) return;
      const message = cancelled.current ? "Yükleme iptal edildi; dosyalarınız korundu." : userError(e);
      setError(message);
      setOutcome({ kind: cancelled.current ? "cancelled" : "failed", id: analysisId, message });
    } finally {
      task.current = null;
      lock.current = false;
      if (active.current) {
        setPhase("idle");
        setUploadingFile(null);
      }
    }
  }
  // Yalnız onaylanan kaydın aynı taslak örneği ve imzası hâlâ eşleşiyorsa bir kez temizler; işletme ve yeni seçilen taslaklar korunur.
  function completeDraft(analysisId: string) {
    if (!analysisId) return;
    const binding = jobDraftBindingsRef.current.get(analysisId);
    if (!binding) return;
    jobDraftBindingsRef.current.delete(analysisId);
    clearMatchedDraft(binding.instanceId, binding.signature);
  }
  function cancel() { cancelled.current = true; hashAbortRef.current?.abort(); task.current?.cancel(); }
  const ownedDraftAnalysisId = selection.files.length > 0 ? draftAnalysisId : "";
  return <WorkspaceContext.Provider value={{ selection: wrappedSelection, draft, setDraft, canUndoObjectiveExample: originalObjective !== null, applyObjectiveExample, undoObjectiveExample, reuseSetup, reusedNotice, dismissReusedNotice, reusedScopeHint, dismissReusedScopeHint, busy, progress, error, activeId, draftAnalysisId: ownedDraftAnalysisId, phase, uploadingFile, outcome, dismissOutcome, closeOutcome, start, resumeUpload, completeDraft, cancel }}>{children}</WorkspaceContext.Provider>;
}
