import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateProviderCostUsd, NarrativeProviderError, type NarrativeUsage } from "./narrative-provider";
import { createOpenAiGenerate, OPENAI_MODEL } from "./openai";
import { readOpenAiKey } from "./openai-secret";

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
        output_text: JSON.stringify({ locale: JSON.parse(String(parsed.input)).locale }),
      }), { status: 200 });
    });
    const gen = createOpenAiGenerate("sk-mock", undefined, { fetchImpl: fetchOk as typeof fetch });
    for (const locale of ["tr", "en", "de", "es", "ar"]) {
      const res = JSON.parse(await gen({ prompt: JSON.stringify({ locale }), system: "sys", schema: {}, maxOutputTokens: 100 }));
      expect(res.locale).toBe(locale);
    }
  });
});
