import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateProviderCostUsd, NarrativeProviderError, type NarrativeUsage } from "./narrative-provider";
import { createOpenAiGenerate, extractResponsesOutputText, OPENAI_LIMITS, OPENAI_MODEL } from "./openai";
import { readOpenAiKey } from "./openai-secret";
import { failureCode, resolveNarrativeProvider } from "./tabular-jobs";

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.OPENAI_API_KEY;
  delete process.env.FUNCTIONS_EMULATOR;
  delete process.env.GCLOUD_PROJECT;
});

describe("gpt-6-luna adapter & cost accounting (0040/068-098)", () => {
  it("targets gpt-6-luna with store:false, strict json_schema, and captures cached input tokens without double billing", async () => {
    let capturedUsage: NarrativeUsage | null = null;
    const fakeToken = "sk-synthetic-test-token-do-not-use";
    let capturedBody: Record<string, unknown> = {};
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({
        status: "completed",
        output_text: '{"summary":[],"findings":[],"recommendations":[],"limitations":[]}',
        usage: {
          input_tokens: 1000,
          input_tokens_details: { cached_tokens: 400 },
          output_tokens: 200,
          total_tokens: 1200,
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });

    const generate = createOpenAiGenerate(fakeToken, usage => { capturedUsage = usage; }, { fetchImpl: fetchMock as typeof fetch });
    const out = await generate({ prompt: "{}", system: "sys", schema: { type: "object" }, maxOutputTokens: 512 });
    expect(out).toContain("summary");
    expect(capturedBody.model).toBe(OPENAI_MODEL);
    expect(capturedBody.store).toBe(false);
    expect(capturedUsage).toEqual({
      promptTokens: 1000,
      cachedInputTokens: 400,
      outputTokens: 200,
      totalTokens: 1200,
    });

    // 092-094: Önbellekteki 400 token ayrıca indirimli fiyattan hesaplanır; eksik usage null (0 değil!) döner.
    const cost = calculateProviderCostUsd(capturedUsage, {
      model: OPENAI_MODEL,
      effectiveDate: "2026-12-23",
      inputPerMillionUsd: 2.0,
      cachedInputPerMillionUsd: 0.5,
      outputPerMillionUsd: 8.0,
    });
    // (600 * 2.0 + 400 * 0.5 + 200 * 8.0) / 1_000_000 = (1200 + 200 + 1600) / 1e6 = 0.003
    expect(cost).toBe(0.003);
    expect(calculateProviderCostUsd(null, { model: OPENAI_MODEL, effectiveDate: "2026-12-23", inputPerMillionUsd: 2, cachedInputPerMillionUsd: 0.5, outputPerMillionUsd: 8 })).toBeNull();
    expect(calculateProviderCostUsd(capturedUsage, null)).toBeNull();
  });

  it("078, 087-090: classifies errors cleanly, never leaks API key or raw body, and never falls back to another model", async () => {
    const fakeToken = "sk-secret-marker-99999";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch401 = vi.fn(async () => new Response(`invalid key ${fakeToken} raw body`, { status: 401 }));
    const gen401 = createOpenAiGenerate(fakeToken, undefined, { fetchImpl: fetch401 as typeof fetch });
    await expect(gen401({ prompt: "{}", system: "sys", schema: {}, maxOutputTokens: 100 }))
      .rejects.toMatchObject({ name: "NarrativeProviderError", provider: "openai", code: "credential-rejected" });
    expect(fetch401).toHaveBeenCalledTimes(1);

    const fetchIncomplete = vi.fn(async () => new Response(JSON.stringify({ status: "incomplete", output_text: "{}" }), { status: 200 }));
    const genInc = createOpenAiGenerate(fakeToken, undefined, { fetchImpl: fetchIncomplete as typeof fetch });
    await expect(genInc({ prompt: "{}", system: "sys", schema: {}, maxOutputTokens: 100 }))
      .rejects.toMatchObject({ code: "invalid-response" });

    const fetchTimeout = vi.fn(async () => {
      const err = new Error(`timeout ${fakeToken}`);
      err.name = "TimeoutError";
      throw err;
    });
    const genTimeout = createOpenAiGenerate(fakeToken, undefined, { fetchImpl: fetchTimeout as typeof fetch });
    await expect(genTimeout({ prompt: "{}", system: "sys", schema: {}, maxOutputTokens: 100 }))
      .rejects.toMatchObject({ code: "timeout" });

    const allLogs = JSON.stringify(warnSpy.mock.calls);
    expect(allLogs).not.toContain(fakeToken);
    expect(allLogs).not.toContain("raw body");
  });

  it("076-077: readOpenAiKey blocks cloud access in emulator/demo projects and throws not-configured without key", async () => {
    process.env.FUNCTIONS_EMULATOR = "true";
    await expect(readOpenAiKey()).rejects.toBeInstanceOf(NarrativeProviderError);
    await expect(readOpenAiKey()).rejects.toMatchObject({ code: "not-configured" });

    delete process.env.FUNCTIONS_EMULATOR;
    process.env.GCLOUD_PROJECT = "demo-incagen";
    await expect(readOpenAiKey()).rejects.toMatchObject({ code: "not-configured" });
  });

  it("098: handles synthetic 5-locale payloads deterministically", async () => {
    const fetchOk = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({
        status: "completed",
        output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ locale: JSON.parse(String(parsed.input)).locale }) }] }],
      }), { status: 200 });
    });
    const gen = createOpenAiGenerate("sk-mock", undefined, { fetchImpl: fetchOk as typeof fetch });
    for (const locale of ["tr", "en", "de", "es", "ar"]) {
      const res = JSON.parse(await gen({ prompt: JSON.stringify({ locale }), system: "sys", schema: {}, maxOutputTokens: 100 }));
      expect(res.locale).toBe(locale);
    }
  });

  it("0040/061-100: parses official Responses API output[] multi-part text, rejects refusal/oversized output, and wires provider selection", async () => {
    const multiPart = {
      status: "completed",
      output: [
        { type: "reasoning", content: [] },
        {
          type: "message",
          role: "assistant",
          content: [
            { type: "output_text", text: '{"summary":[' },
            { type: "output_text", text: '],"findings":[]}' },
          ],
        },
      ],
    };
    expect(extractResponsesOutputText(multiPart)).toEqual({ text: '{"summary":[],"findings":[]}', refused: false });

    const fetchOfficial = vi.fn(async () => new Response(JSON.stringify(multiPart), { status: 200 }));
    const genOfficial = createOpenAiGenerate("sk-mock", undefined, { fetchImpl: fetchOfficial as typeof fetch });
    expect(await genOfficial({ prompt: "{}", system: "sys", schema: {}, maxOutputTokens: 128 }))
      .toBe('{"summary":[],"findings":[]}');

    // Ret (refusal) bloğu ham metni sızdırmadan reddedilir.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchRefusal = vi.fn(async () => new Response(JSON.stringify({
      status: "completed",
      output: [{ type: "message", role: "assistant", content: [{ type: "refusal", text: "sensitive-refusal-detail" }] }],
    }), { status: 200 }));
    const genRefusal = createOpenAiGenerate("sk-mock", undefined, { fetchImpl: fetchRefusal as typeof fetch });
    await expect(genRefusal({ prompt: "{}", system: "sys", schema: {}, maxOutputTokens: 128 }))
      .rejects.toMatchObject({ provider: "openai", code: "invalid-response" });
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain("sensitive-refusal-detail");

    // Aşırı büyük çıktı reddedilir.
    const oversized = "x".repeat(OPENAI_LIMITS.outputBytes + 10);
    const fetchHuge = vi.fn(async () => new Response(JSON.stringify({
      status: "completed",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: oversized }] }],
    }), { status: 200 }));
    const genHuge = createOpenAiGenerate("sk-mock", undefined, { fetchImpl: fetchHuge as typeof fetch });
    await expect(genHuge({ prompt: "{}", system: "sys", schema: {}, maxOutputTokens: 128 }))
      .rejects.toMatchObject({ code: "invalid-response" });

    // Sağlayıcı seçimi varsayılan olarak gemini kalır; geçersiz ayar reddedilir.
    expect(resolveNarrativeProvider(undefined)).toBe("gemini");
    expect(resolveNarrativeProvider("gemini")).toBe("gemini");
    expect(resolveNarrativeProvider("openai")).toBe("openai");
    expect(() => resolveNarrativeProvider("unknown-provider")).toThrow();

    // NarrativeProviderError kodları tabular-jobs hata sözleşmesine eksiksiz eşlenir.
    expect(failureCode(new NarrativeProviderError("openai", "credential-rejected"))).toBe("configuration");
    expect(failureCode(new NarrativeProviderError("openai", "rate-limited"))).toBe("provider-rate-limit");
    expect(failureCode(new NarrativeProviderError("openai", "busy"))).toBe("provider-busy");
    expect(failureCode(new NarrativeProviderError("openai", "timeout"))).toBe("timeout");
    expect(failureCode(new NarrativeProviderError("openai", "invalid-response"))).toBe("validation");
    expect(failureCode(new NarrativeProviderError("openai", "unavailable"))).toBe("provider");
  });
});
