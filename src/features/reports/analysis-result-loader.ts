import type { AiArtifact } from "../../../functions/src/analysis/tabular-storage";

export type ResultLoadErrorKind = "recoverable" | "not-found" | "unauthorized";

const inFlightResults = new Map<string, Promise<AiArtifact>>();

// Aynı kullanıcı, kayıt, deneme ve artefakt parmak izi için tekilleştirme anahtarı üretir.
export function analysisResultRequestKey(uid: string, analysisId: string, attemptId?: string, artifactSha256?: string) {
  return JSON.stringify([uid, analysisId, attemptId ?? "", artifactSha256 ?? ""]);
}

// Aynı rapor parmak izi için eşzamanlı sonuç isteklerini tek çağrıda birleştirir; tamamlanınca önbelleği temizler.
export function loadAnalysisResult(key: string, fetcher: () => Promise<AiArtifact>): Promise<AiArtifact> {
  const existing = inFlightResults.get(key);
  if (existing) return existing;
  const promise = fetcher().finally(() => {
    if (inFlightResults.get(key) === promise) inFlightResults.delete(key);
  });
  inFlightResults.set(key, promise);
  return promise;
}

// Hata kodunu geri kazanılabilir bağlantı hatası, silinmiş kayıt ve yetki kaybı arasında ayırır.
export function classifyResultLoadError(error: unknown): ResultLoadErrorKind {
  const code = String((error as { code?: string })?.code ?? "");
  if (code === "functions/not-found" || code === "not-found") return "not-found";
  if (code === "functions/permission-denied" || code === "permission-denied"
    || code === "functions/unauthenticated" || code === "unauthenticated") {
    return "unauthorized";
  }
  return "recoverable";
}

// Test ve oturum sıfırlama senaryolarında bekleyen istek haritasını temizler.
export function resetAnalysisResultLoader() {
  inFlightResults.clear();
}
