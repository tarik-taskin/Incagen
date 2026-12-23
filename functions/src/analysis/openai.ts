import {
  NarrativeProviderError,
  type DatedModelPricing,
  type NarrativeFailureCode,
  type NarrativeGenerate,
  type NarrativeUsage,
} from "./narrative-provider";

export const OPENAI_MODEL = "gpt-6-luna";
export const OPENAI_LIMITS = {
  timeoutMs: 45_000,
  inputBytes: 256 * 1024,
  outputBytes: 64 * 1024,
} as const;

// Fiyatlandırma tablosu canlı hesap/tarife doğrulaması yapılana kadar null tutulur (uydurma ücret üretilmez).
export const OPENAI_PRICING_UNVERIFIED: DatedModelPricing | null = null;

// 089: Sağlayıcı hata gövdesini kullanıcıya veya loga sızdırmadan güvenli durum koduna çevirir.
function classifyOpenAiStatus(status: number): NarrativeFailureCode {
  if (status === 401 || status === 403) return "credential-rejected";
  if (status === 408 || status === 504) return "timeout";
  if (status === 429) return "rate-limited";
  if (status === 503) return "busy";
  return "unavailable";
}

interface OpenAiResponsesContentBlock {
  type?: string;
  text?: string;
}

interface OpenAiResponsesOutputItem {
  type?: string;
  role?: string;
  content?: OpenAiResponsesContentBlock[];
}

interface OpenAiResponsesPayload {
  status?: string;
  output?: OpenAiResponsesOutputItem[];
  output_text?: string;
  usage?: {
    input_tokens?: number;
    input_tokens_details?: { cached_tokens?: number };
    output_tokens?: number;
    total_tokens?: number;
  };
}

// Resmî OpenAI Responses API output[] -> message -> content[] -> output_text.text yapısını ayrıştırır; ret bloğunu açıkça reddeder.
export function extractResponsesOutputText(payload: OpenAiResponsesPayload): { text: string; refused: boolean } {
  if (Array.isArray(payload.output)) {
    const parts: string[] = [];
    for (const item of payload.output) {
      if (item?.type !== "message" || !Array.isArray(item.content)) continue;
      for (const block of item.content) {
        if (block?.type === "refusal") return { text: "", refused: true };
        if (block?.type === "output_text" && typeof block.text === "string") {
          parts.push(block.text);
        }
      }
    }
    return { text: parts.join(""), refused: false };
  }
  return {
    text: typeof payload.output_text === "string" ? payload.output_text : "",
    refused: false,
  };
}

// 081-090: Yalnız backend'de kapalı bayrak arkasında çalışan gpt-6-luna adaptörü; otomatik yedek model çağrısı yapmaz.
export function createOpenAiGenerate(
  apiKey: string,
  onUsage?: (usage: NarrativeUsage) => void,
  options: { fetchImpl?: typeof fetch; baseUrl?: string } = {},
): NarrativeGenerate {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) throw new NarrativeProviderError("openai", "not-configured");
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = `${(options.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "")}/responses`;

  return async request => {
    const promptBytes = Buffer.byteLength(request.prompt, "utf8");
    const systemBytes = Buffer.byteLength(request.system, "utf8");
    if (promptBytes + systemBytes > OPENAI_LIMITS.inputBytes) {
      throw new NarrativeProviderError("openai", "invalid-input");
    }
    const timeout = request.timeoutMs ?? OPENAI_LIMITS.timeoutMs;
    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${trimmedKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: OPENAI_MODEL,
          instructions: request.system,
          input: request.prompt,
          max_output_tokens: request.maxOutputTokens,
          store: false,
          text: {
            format: {
              type: "json_schema",
              name: "incagen_analysis_result",
              strict: true,
              schema: request.schema,
            },
          },
        }),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      const timedOut = error instanceof Error
        && ["AbortError", "TimeoutError"].includes(error.name);
      console.warn("openai-request-failed", { reason: timedOut ? "timeout" : "network" });
      throw new NarrativeProviderError("openai", timedOut ? "timeout" : "unavailable");
    }

    if (!response.ok) {
      const code = classifyOpenAiStatus(response.status);
      console.warn("openai-request-failed", { status: response.status, reason: code });
      throw new NarrativeProviderError("openai", code);
    }

    let payload: OpenAiResponsesPayload;
    try {
      payload = await response.json();
    } catch {
      throw new NarrativeProviderError("openai", "invalid-response");
    }

    const usage = payload.usage;
    if (
      usage
      && Number.isSafeInteger(usage.input_tokens) && (usage.input_tokens ?? -1) >= 0
      && Number.isSafeInteger(usage.output_tokens) && (usage.output_tokens ?? -1) >= 0
      && Number.isSafeInteger(usage.total_tokens) && (usage.total_tokens ?? -1) >= 0
    ) {
      const cached = usage.input_tokens_details?.cached_tokens;
      onUsage?.({
        promptTokens: usage.input_tokens!,
        ...(Number.isSafeInteger(cached) && (cached ?? -1) >= 0 && cached! <= usage.input_tokens!
          ? { cachedInputTokens: cached! }
          : {}),
        outputTokens: usage.output_tokens!,
        totalTokens: usage.total_tokens!,
      });
    }

    const extracted = extractResponsesOutputText(payload);
    if (
      payload.status !== "completed"
      || extracted.refused
      || !extracted.text.trim()
      || Buffer.byteLength(extracted.text, "utf8") > OPENAI_LIMITS.outputBytes
    ) {
      console.warn("openai-rejected-response", {
        status: payload.status && ["completed", "incomplete", "failed", "cancelled"].includes(payload.status) ? payload.status : "unknown",
        refused: extracted.refused,
        hasText: Boolean(extracted.text),
      });
      throw new NarrativeProviderError("openai", "invalid-response");
    }

    return extracted.text;
  };
}
