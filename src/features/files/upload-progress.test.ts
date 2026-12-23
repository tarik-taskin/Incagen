import { describe, expect, it } from "vitest";
import {
  applyMonotonicProgress,
  computePendingBytesPerFile,
  estimateRemainingDuration,
  freezeVerifiedProgressOnDisconnect,
  pauseFileTransfer,
  reconcileAfterBrowserWake,
  removeFailedFileWithoutAbortingOthers,
  resumeFileTransfer,
  splitTransferAndServerDuration,
  summarizeRecoverableOnTabClose,
  type FileTransferState,
} from "./upload-progress";

const fileState = (overrides: Partial<FileTransferState>): FileTransferState => ({
  id: "f1",
  name: "data.csv",
  totalBytes: 1000,
  transferredBytes: 400,
  verifiedBytes: 250,
  status: "uploading",
  sessionId: "s1",
  ...overrides,
});

describe("upload-progress (TASK-0041/021-030)", () => {
  it("021-024: computes pending bytes, freezes verified progress, splits durations, and marks slow ETA indeterminate", () => {
    expect(computePendingBytesPerFile([fileState({ transferredBytes: 1200 })])).toEqual([
      { id: "f1", pendingBytes: 0, totalBytes: 1000, transferredBytes: 1000 },
    ]);
    const frozen = freezeVerifiedProgressOnDisconnect([
      fileState({ id: "a", transferredBytes: 800, verifiedBytes: 300, status: "uploading" }),
      fileState({ id: "b", transferredBytes: 1000, verifiedBytes: 1000, status: "verified" }),
    ]);
    expect(frozen[0]).toMatchObject({ id: "a", transferredBytes: 300, status: "paused" });
    expect(frozen[1]).toMatchObject({ id: "b", transferredBytes: 1000, status: "verified" });

    expect(splitTransferAndServerDuration({
      uploadStartedAt: 100,
      uploadFinishedAt: 650,
      serverStartedAt: 700,
      serverFinishedAt: 1000,
    })).toEqual({ transferMs: 550, serverMs: 300, totalMs: 850 });

    expect(estimateRemainingDuration(500, 1000, 2000, 250)).toEqual({ kind: "indeterminate", reason: "slow-or-stalled" });
    expect(estimateRemainingDuration(0, 1000, 100, 5000)).toEqual({ kind: "indeterminate", reason: "insufficient-data" });
    expect(estimateRemainingDuration(500, 1500, 1000, 2000)).toEqual({ kind: "estimated", remainingMs: 500 });
  });

  it("025-027: pauses/resumes single file by session and removes failed file without stopping others", () => {
    const base = [fileState({ id: "a" }), fileState({ id: "b", status: "uploading" })];
    const paused = pauseFileTransfer(base, "a");
    expect(paused[0].status).toBe("paused");
    expect(paused[1].status).toBe("uploading");

    expect(resumeFileTransfer(paused, "a", "wrong-session")).toEqual({ ok: false, reason: "session-mismatch" });
    const resumed = resumeFileTransfer(paused, "a", "s1");
    expect(resumed.ok).toBe(true);
    if (resumed.ok) expect(resumed.files[0].status).toBe("uploading");

    const withFailure = [fileState({ id: "ok", status: "uploading" }), fileState({ id: "bad", status: "failed" })];
    const cleaned = removeFailedFileWithoutAbortingOthers(withFailure, "bad");
    expect(cleaned.removed?.id).toBe("bad");
    expect(cleaned.files).toEqual([withFailure[0]]);
    expect(removeFailedFileWithoutAbortingOthers(withFailure, "ok").removed).toBeNull();
  });

  it("028-030: reconciles on browser wake, prevents progress regression, and summarizes recoverable files", () => {
    const reconciled = reconcileAfterBrowserWake(
      [fileState({ id: "a", transferredBytes: 300, verifiedBytes: 200, status: "paused" })],
      { a: { verifiedBytes: 1000, status: "verified" } },
    );
    expect(reconciled[0]).toMatchObject({ verifiedBytes: 1000, transferredBytes: 1000, status: "verified" });

    expect(applyMonotonicProgress(600, 400, 1000)).toEqual({ bytes: 600, percent: 60 });
    expect(applyMonotonicProgress(600, 1200, 1000)).toEqual({ bytes: 1000, percent: 100 });

    expect(summarizeRecoverableOnTabClose([
      fileState({ id: "v", status: "verified", verifiedBytes: 1000, totalBytes: 1000 }),
      fileState({ id: "p", status: "paused", verifiedBytes: 200, totalBytes: 1000 }),
    ])).toEqual({
      recoverableIds: ["v"],
      needsReselectIds: ["p"],
      fullyRecoverable: false,
    });
  });
});
