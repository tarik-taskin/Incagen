import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiArtifact } from "../../../functions/src/analysis/tabular-storage";
import {
  analysisResultRequestKey,
  classifyResultLoadError,
  inspectArtifactIdentity,
  loadAnalysisResult,
  resetAnalysisResultLoader,
  userSessionToken,
  verifyArtifactIdentity,
} from "./analysis-result-loader";

afterEach(() => {
  resetAnalysisResultLoader();
});

describe("analysis-result-loader", () => {
  it("coalesces concurrent requests with the same report fingerprint into one backend call", async () => {
    let resolveFetch!: (value: AiArtifact) => void;
    const fetcher = vi.fn(() => new Promise<AiArtifact>(resolve => { resolveFetch = resolve; }));
    const key = analysisResultRequestKey("user-1", "analysis-1", "attempt-1", "sha-1");

    const consumerA = loadAnalysisResult(key, fetcher);
    const consumerB = loadAnalysisResult(key, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    const artifact = { version: 1 } as AiArtifact;
    resolveFetch(artifact);
    const [a, b] = await Promise.all([consumerA, consumerB]);
    expect(a).toBe(artifact);
    expect(b).toBe(artifact);

    // Tamamlandıktan sonra yeniden yükleme taze istek açar.
    const nextFetcher = vi.fn().mockResolvedValue(artifact);
    await loadAnalysisResult(key, nextFetcher);
    expect(nextFetcher).toHaveBeenCalledTimes(1);
  });

  it("isolates requests across users, records, attempts, and artifact digests", async () => {
    const k1 = analysisResultRequestKey("user-a", "rec-1", "att-1", "sha-1");
    const k2 = analysisResultRequestKey("user-b", "rec-1", "att-1", "sha-1");
    const k3 = analysisResultRequestKey("user-a", "rec-2", "att-1", "sha-1");
    const k4 = analysisResultRequestKey("user-a", "rec-1", "att-2", "sha-1");
    const k5 = analysisResultRequestKey("user-a", "rec-1", "att-1", "sha-2");
    expect(new Set([k1, k2, k3, k4, k5]).size).toBe(5);

    const fetchA = vi.fn().mockResolvedValue({ version: 1, locale: "tr" } as AiArtifact);
    const fetchB = vi.fn().mockResolvedValue({ version: 1, locale: "en" } as AiArtifact);
    const [resA, resB] = await Promise.all([loadAnalysisResult(k1, fetchA), loadAnalysisResult(k2, fetchB)]);
    expect(fetchA).toHaveBeenCalledTimes(1);
    expect(fetchB).toHaveBeenCalledTimes(1);
    expect(resA.locale).toBe("tr");
    expect(resB.locale).toBe("en");
  });

  it("classifies unavailable, not-found, and permission-denied errors separately", () => {
    expect(classifyResultLoadError({ code: "functions/unavailable" })).toBe("recoverable");
    expect(classifyResultLoadError({ code: "functions/internal" })).toBe("recoverable");
    expect(classifyResultLoadError({ code: "functions/not-found" })).toBe("not-found");
    expect(classifyResultLoadError({ code: "functions/permission-denied" })).toBe("unauthorized");
    expect(classifyResultLoadError({ code: "functions/unauthenticated" })).toBe("unauthorized");
  });

  it("assigns distinct session tokens across re-logins to the same uid and clears failed in-flight entries", async () => {
    const firstSession = { uid: "same-user" };
    const secondSession = { uid: "same-user" };
    expect(userSessionToken(firstSession)).toBe(userSessionToken(firstSession));
    expect(userSessionToken(firstSession)).not.toBe(userSessionToken(secondSession));

    const k1 = analysisResultRequestKey("same-user", "rec-1", "att-1", "sha-1", userSessionToken(firstSession));
    const failingFetcher = vi.fn().mockRejectedValueOnce(new Error("transient"));
    await expect(loadAnalysisResult(k1, failingFetcher)).rejects.toThrow("transient");

    const retryFetcher = vi.fn().mockResolvedValue({ version: 1 } as AiArtifact);
    await expect(loadAnalysisResult(k1, retryFetcher)).resolves.toMatchObject({ version: 1 });
    expect(retryFetcher).toHaveBeenCalledTimes(1);
  });

  it("031-034: distinguishes legacy v1 from missing current identity and rejects mismatched analysisId or SHA", () => {
    // Eski v1 kaydı (kimlik zorunlu değil) legacy-unverified olarak ayrılır.
    expect(inspectArtifactIdentity(undefined, { requireIdentity: false })).toBe("legacy-unverified");
    expect(verifyArtifactIdentity(undefined, { requireIdentity: false })).toBe(true);

    // Güncel kayıt kimlik beklerken eksik metadata missing-identity döner ve doğrulanmış sayılmaz.
    expect(inspectArtifactIdentity(undefined, { requireIdentity: true, attemptId: "att-1", artifactSha256: "sha-1" })).toBe("missing-identity");
    expect(verifyArtifactIdentity(undefined, { requireIdentity: true, attemptId: "att-1", artifactSha256: "sha-1" })).toBe(false);

    // Aynı denemede SHA değişimi her iki sıra için reddedilir.
    expect(inspectArtifactIdentity(
      { attemptId: "att-1", artifactSha256: "sha-old", preparationAttempt: "prep-1" },
      { attemptId: "att-1", artifactSha256: "sha-new", preparationAttempt: "prep-1" },
    )).toBe("mismatch");
    expect(inspectArtifactIdentity(
      { attemptId: "att-1", artifactSha256: "sha-new", preparationAttempt: "prep-1" },
      { attemptId: "att-1", artifactSha256: "sha-old", preparationAttempt: "prep-1" },
    )).toBe("mismatch");

    // Yanıtın analysisId uyuşmazlığı reddedilir.
    expect(inspectArtifactIdentity(
      { attemptId: "att-1", artifactSha256: "sha-1", preparationAttempt: "prep-1" },
      { analysisId: "rec-expected", attemptId: "att-1", artifactSha256: "sha-1", preparationAttempt: "prep-1" },
      "rec-other",
    )).toBe("mismatch");
  });
});
