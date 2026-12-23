// TASK-0041/021-030: Yükleme durumları ve kesinti sonrası toparlanma için saf yerel yardımcılar.

export type FileTransferStatus = "pending" | "uploading" | "paused" | "verified" | "failed";

export interface FileTransferState {
  id: string;
  name: string;
  totalBytes: number;
  transferredBytes: number;
  verifiedBytes: number;
  status: FileTransferStatus;
  sessionId?: string;
}

export interface UploadTimingInput {
  uploadStartedAt: number;
  uploadFinishedAt: number;
  serverStartedAt: number;
  serverFinishedAt: number;
}

export type DurationEstimate =
  | { kind: "estimated"; remainingMs: number }
  | { kind: "indeterminate"; reason: "insufficient-data" | "slow-or-stalled" };

// 021: Her dosya için henüz aktarılmamış kalan bayt sayısını hesaplar.
export function computePendingBytesPerFile(files: readonly Pick<FileTransferState, "id" | "totalBytes" | "transferredBytes">[]) {
  return files.map(file => {
    const total = Math.max(0, file.totalBytes);
    const done = Math.min(total, Math.max(0, file.transferredBytes));
    return { id: file.id, pendingBytes: total - done, totalBytes: total, transferredBytes: done };
  });
}

// 022: Ağ kesildiğinde gösterilen ilerlemeyi son sunucu tarafından doğrulanmış baytta dondurur.
export function freezeVerifiedProgressOnDisconnect(files: readonly FileTransferState[]): FileTransferState[] {
  return files.map(file => ({
    ...file,
    transferredBytes: Math.min(file.totalBytes, Math.max(0, file.verifiedBytes)),
    status: file.status === "verified" ? "verified" : file.status === "failed" ? "failed" : "paused",
  }));
}

// 023: İstemci aktarım süresini ve sunucu işlem süresini birbirinden ayırır.
export function splitTransferAndServerDuration(timing: UploadTimingInput) {
  const transferMs = Math.max(0, timing.uploadFinishedAt - timing.uploadStartedAt);
  const serverMs = Math.max(0, timing.serverFinishedAt - timing.serverStartedAt);
  return { transferMs, serverMs, totalMs: transferMs + serverMs };
}

// 024: Yavaş veya duraklayan bağlantıda yanıltıcı süre tahmini yerine belirsiz durum döndürür.
export function estimateRemainingDuration(
  transferredBytes: number,
  totalBytes: number,
  elapsedMs: number,
  recentBytesPerSec: number,
  minReliableBytesPerSec = 1024,
): DurationEstimate {
  const remaining = Math.max(0, totalBytes - transferredBytes);
  if (remaining === 0) return { kind: "estimated", remainingMs: 0 };
  if (elapsedMs < 500 || transferredBytes <= 0 || !Number.isFinite(recentBytesPerSec)) {
    return { kind: "indeterminate", reason: "insufficient-data" };
  }
  if (recentBytesPerSec < minReliableBytesPerSec) {
    return { kind: "indeterminate", reason: "slow-or-stalled" };
  }
  return { kind: "estimated", remainingMs: Math.round((remaining / recentBytesPerSec) * 1000) };
}

// 025: Tek dosyanın aktarımını diğer dosyaları etkilemeden duraklatır.
export function pauseFileTransfer(files: readonly FileTransferState[], fileId: string): FileTransferState[] {
  return files.map(file => (file.id === fileId && file.status === "uploading" ? { ...file, status: "paused" } : file));
}

// 026: Duraklatılmış dosyayı yalnız aynı oturum kimliği eşleştiğinde sürdürür.
export function resumeFileTransfer(
  files: readonly FileTransferState[],
  fileId: string,
  sessionId: string,
): { ok: true; files: FileTransferState[] } | { ok: false; reason: "not-found" | "session-mismatch" | "not-paused" } {
  const target = files.find(file => file.id === fileId);
  if (!target) return { ok: false, reason: "not-found" };
  if (target.status !== "paused") return { ok: false, reason: "not-paused" };
  if (target.sessionId && target.sessionId !== sessionId) return { ok: false, reason: "session-mismatch" };
  return {
    ok: true,
    files: files.map(file => (file.id === fileId ? { ...file, status: "uploading", sessionId } : file)),
  };
}

// 027: Hatalı dosyayı diğer aktif aktarımları iptal etmeden listeden çıkarır.
export function removeFailedFileWithoutAbortingOthers(files: readonly FileTransferState[], fileId: string) {
  const target = files.find(file => file.id === fileId);
  if (!target || target.status !== "failed") {
    return { removed: null as FileTransferState | null, files: [...files] };
  }
  return {
    removed: target,
    files: files.filter(file => file.id !== fileId),
  };
}

// 028: Tarayıcı uyandığında yerel durumu sunucunun doğruladığı güncel durumla uzlaştırır.
export function reconcileAfterBrowserWake(
  localFiles: readonly FileTransferState[],
  serverSnapshot: Readonly<Record<string, { verifiedBytes: number; status: FileTransferStatus }>>,
): FileTransferState[] {
  return localFiles.map(file => {
    const server = serverSnapshot[file.id];
    if (!server) return file;
    const verifiedBytes = Math.min(file.totalBytes, Math.max(file.verifiedBytes, server.verifiedBytes));
    return {
      ...file,
      verifiedBytes,
      transferredBytes: Math.max(file.transferredBytes, verifiedBytes),
      status: server.status === "verified" ? "verified" : server.status,
    };
  });
}

// 029: Yinelenen veya sırasız ilerleme olaylarında bayt ve yüzde değerinin gerilemesini önler.
export function applyMonotonicProgress(prevBytes: number, nextBytes: number, totalBytes: number) {
  const safeTotal = Math.max(0, totalBytes);
  const clampedPrev = Math.min(safeTotal, Math.max(0, prevBytes));
  const clampedNext = Math.min(safeTotal, Math.max(0, nextBytes));
  const bytes = Math.max(clampedPrev, clampedNext);
  const percent = safeTotal > 0 ? Math.min(100, Math.floor((bytes / safeTotal) * 100)) : 0;
  return { bytes, percent };
}

// 030: Sekme kapanışında sunucuda kurtarılabilecek kısım ile yeniden seçilmesi gereken dosyaları özetler.
export function summarizeRecoverableOnTabClose(files: readonly FileTransferState[]) {
  const recoverableIds: string[] = [];
  const needsReselectIds: string[] = [];
  for (const file of files) {
    if (file.status === "verified" || (file.verifiedBytes > 0 && file.verifiedBytes >= file.totalBytes)) {
      recoverableIds.push(file.id);
    } else {
      needsReselectIds.push(file.id);
    }
  }
  return { recoverableIds, needsReselectIds, fullyRecoverable: needsReselectIds.length === 0 };
}
