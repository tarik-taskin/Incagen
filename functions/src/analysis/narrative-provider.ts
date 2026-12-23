export type NarrativeProviderId = "gemini" | "openai";

export type NarrativeFailureCode =
  | "not-configured"
  | "credential-rejected"
  | "unavailable"
  | "busy"
  | "rate-limited"
  | "timeout"
  | "invalid-response"
  | "invalid-input";

export interface NarrativeUsage {
  promptTokens: number;
  cachedInputTokens?: number;
  outputTokens: number;
  totalTokens: number;
}

export interface NarrativeRequest {
  prompt: string;
  system: string;
  schema: unknown;
  maxOutputTokens: number;
  timeoutMs?: number;
}

export type NarrativeGenerate = (request: NarrativeRequest) => Promise<string>;

// Sağlayıcıdan bağımsız kontrollü hata; ham API gövdesi ve anahtar taşımaz.
export class NarrativeProviderError extends Error {
  constructor(readonly provider: NarrativeProviderId, readonly code: NarrativeFailureCode) {
    super(`${provider}: ${code}`);
    this.name = "NarrativeProviderError";
  }
}

export interface DatedModelPricing {
  model: string;
  effectiveDate: string;
  inputPerMillionUsd: number;
  cachedInputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

// 092-094: Önbellekteki giriş token'larını çift ücretlendirmez; kullanım bilgisi eksikse null (0 USD değil!) döner.
export function calculateProviderCostUsd(
  usage: NarrativeUsage | null | undefined,
  pricing: DatedModelPricing | null | undefined,
): number | null {
  if (!usage || !pricing) return null;
  if (
    !Number.isSafeInteger(usage.promptTokens) || usage.promptTokens < 0
    || !Number.isSafeInteger(usage.outputTokens) || usage.outputTokens < 0
  ) {
    return null;
  }
  const cached = usage.cachedInputTokens ?? 0;
  if (!Number.isSafeInteger(cached) || cached < 0 || cached > usage.promptTokens) {
    return null;
  }
  const uncachedInput = usage.promptTokens - cached;
  const cost = (
    uncachedInput * pricing.inputPerMillionUsd
    + cached * pricing.cachedInputPerMillionUsd
    + usage.outputTokens * pricing.outputPerMillionUsd
  ) / 1_000_000;
  return Number(cost.toFixed(8));
}
