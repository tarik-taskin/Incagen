import type { AiArtifact } from "../../../functions/src/analysis/tabular-storage";

export type ResultLoadErrorKind = "recoverable" | "not-found" | "unauthorized";

const inFlightResults = new Map<string, Promise<AiArtifact>>();
let sessionObjectTokens = new WeakMap<object, string>();
let nextSessionCounter = 0;

// Aktif oturum nesnesine özgü belirteç üretir; aynı hesap tekrar giriş yaptığında eski Promise karışmaz.
export function userSessionToken(user: object | null | undefined) {
  if (!user || typeof user !== "object") return "anonymous";
  const existing = sessionObjectTokens.get(user);
  if (existing) return existing;
  nextSessionCounter += 1;
  const created = `s-${nextSessionCounter}`;
  sessionObjectTokens.set(user, created);
  return created;
}

// Aynı kullanıcı, oturum, kayıt, hazırlık sürümü, deneme ve artefakt parmak izi için tekilleştirme anahtarı üretir.
export function analysisResultRequestKey(
  uid: string,
  analysisId: string,
  attemptId?: string,
  artifactSha256?: string,
  sessionToken = "",
  preparationAttempt = "",
) {
  return JSON.stringify([uid, analysisId, attemptId ?? "", artifactSha256 ?? "", sessionToken, preparationAttempt]);
}

export interface ExpectedArtifactIdentity {
  preparationAttempt?: string;
  attemptId?: string;
  artifactSha256?: string;
}

// Normal ve kurtarılan sonuç yanıtlarını kayıt kimliği, hazırlık sürümü, deneme ve artefakt özeti açısından ortak kontrol eder.
export function verifyArtifactIdentity(
  meta: AiArtifact["meta"] | undefined,
  expected: ExpectedArtifactIdentity,
): boolean {
  if (expected.preparationAttempt && meta?.preparationAttempt && meta.preparationAttempt !== expected.preparationAttempt) {
    return false;
  }
  if (expected.attemptId && meta?.attemptId && meta.attemptId !== expected.attemptId) {
    return false;
  }
  if (expected.artifactSha256 && meta?.artifactSha256 && meta.artifactSha256 !== expected.artifactSha256) {
    return false;
  }
  return true;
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

// Test ve oturum sıfırlama senaryolarında bekleyen istek haritasını ve oturum belirteçlerini temizler.
export function resetAnalysisResultLoader() {
  inFlightResults.clear();
  sessionObjectTokens = new WeakMap<object, string>();
  nextSessionCounter = 0;
}
