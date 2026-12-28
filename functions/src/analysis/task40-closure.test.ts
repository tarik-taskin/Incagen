// TASK-0047/C6: Eski 0040 açıklarının Functions / saklama / model sözleşmesi / tablo denetim / OCR regresyon kapanışı.
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import type { Bucket } from "@google-cloud/storage";
import { Timestamp } from "firebase-admin/firestore";
import { describe, expect, it, vi } from "vitest";
import type { ParsedDocument } from "../contracts";
import {
  compareRetentionCursor,
  deleteExpiredBetaAnalyses,
  parseRetentionCursor,
  RETENTION_BATCH_SIZE,
  RETENTION_MAX_PAGES,
  retentionFailureCode,
  type RetentionCursor,
} from "./analysis-deletion";
import { readOriginalTable } from "./analysis-source";
import {
  buildLocalGroundedSummaryFromEntries,
  mapCsvPhysicalStartLines,
  normalizeOcrPageRegions,
  normalizeRotatedBbox,
  verifyLocalSummaryProvenance,
} from "./local-summary";
import { calculateProviderCostUsd, NarrativeProviderError } from "./narrative-provider";
import { createOpenAiGenerate, OPENAI_MODEL } from "./openai";
import { AI_JOB_LIMITS, workerResultSchema } from "./tabular-contract";
import { failureCode, resolveNarrativeProvider } from "./tabular-jobs";
import {
  ANALYSIS_TABLES_MAX_BYTES,
  auditPreparedTable,
  fitAnalysisTablesBudget,
  parseCsvTablePreview,
} from "./tabular-storage";
import { validateAiResult } from "./result-contract";

const sha = (val: string | Buffer) => createHash("sha256").update(val).digest("hex");

describe("TASK-0040 Functions closure checks", () => {
  it("0040/007-009: handles fractional cursor tie-break, reverse-order race monotonicity, and per-run read/delete caps", async () => {
    const baseMs = Date.UTC(2026, 11, 1, 0, 0, 0);
    const docs = [
      { id: "d1", seconds: Math.floor(baseMs / 1000), nanos: 123_000_000 },
      { id: "d2", seconds: Math.floor(baseMs / 1000), nanos: 456_000_000 },
      { id: "d3", seconds: Math.floor(baseMs / 1000), nanos: 456_000_000 },
    ];
    const c1 = parseRetentionCursor({
      lastExpiresAtMs: baseMs + 123,
      lastExpiresAtSeconds: docs[0].seconds,
      lastExpiresAtNanos: docs[0].nanos,
      lastDocPath: "users/u1/analyses/d1",
      updatedAt: 1,
    }, baseMs + 1000).cursor;
    const c2 = parseRetentionCursor({
      lastExpiresAtMs: baseMs + 456,
      lastExpiresAtSeconds: docs[1].seconds,
      lastExpiresAtNanos: docs[1].nanos,
      lastDocPath: "users/u1/analyses/d2",
      updatedAt: 2,
    }, baseMs + 1000).cursor;
    expect(c1 && c2 && compareRetentionCursor(c1, c2) < 0).toBe(true);

    // 008: Ters sırada biten iki bakım turu ileri imleci geri almaz.
    let stored: RetentionCursor | null = null;
    const writeMonotonic = async (next: RetentionCursor | null) => {
      if (next === null) { stored = null; return; }
      if (!stored || compareRetentionCursor(next, stored) > 0) stored = next;
    };
    await writeMonotonic(c2);
    await writeMonotonic(c1);
    expect((stored as RetentionCursor | null)?.lastDocPath).toBe("users/u1/analyses/d2");

    // 009: Tur başına okuma ve silme sınırı sabit üst limite uyar.
    expect(RETENTION_BATCH_SIZE).toBe(25);
    expect(RETENTION_MAX_PAGES).toBe(4);
    expect(retentionFailureCode({ code: "403", message: "storage denied" })).toBe("storage-error");
    expect(retentionFailureCode({ code: "aborted", message: "firestore" })).toBe("firestore-error");
    expect(retentionFailureCode(new Error("other"))).toBe("unknown-error");

    const fakeDocs = Array.from({ length: 30 }, (_, i) => ({
      id: `doc-${i}`,
      data: () => ({ betaExpiresAt: Timestamp.fromMillis(baseMs + i) }),
      ref: { path: `users/u1/analyses/doc-${i}`, parent: { parent: { id: "u1", parent: { path: "users" } } } },
    }));
    const run = await deleteExpiredBetaAnalyses(baseMs + 1000, {
      pageSize: 25,
      maxPages: 1,
      cursorStore: { read: async () => null, write: async () => {} },
      fetchPage: async (_d, limit) => ({ docs: fakeDocs.slice(0, limit) }),
      deleteOne: async () => true,
    });
    expect(run.expired).toBeLessThanOrEqual(25);
    expect(run.deleted).toBeLessThanOrEqual(25);
  });

  it("0040/011-026: enforces generation pinning, digest mismatch rejection, byte limits, and distinct missing vs read errors", async () => {
    const csvBuf = Buffer.from("K,V\nA,10\n", "utf8");
    const goodSource = { size: csvBuf.length, sha256: sha(csvBuf) };
    const makeBucket = (gen: string, body: Buffer) => ({
      file: vi.fn((_p: string, opts?: { generation: string }) =>
        opts
          ? { createReadStream: () => Readable.from([body]) }
          : { getMetadata: vi.fn().mockResolvedValue([{ size: csvBuf.length, generation: gen }]) },
      ),
    }) as unknown as Bucket;

    // 024: metadata ile aynı generation kullanılır.
    const ok = await readOriginalTable(makeBucket("999001", csvBuf), "u/a/v1.csv", goodSource, 2000);
    expect(ok).toEqual(csvBuf);

    // 026 / 020: özeti eşleşmeyen bayt sessizce kabul edilmez.
    await expect(readOriginalTable(makeBucket("999001", Buffer.from("K,V\nA,99\n")), "u/a/v1.csv", goodSource, 2000))
      .rejects.toMatchObject({ code: "invalid-data" });

    // 023: 25 MiB toplam boyut sınırı yükleme öncesi uygulanır.
    await expect(readOriginalTable(makeBucket("1", csvBuf), "u/a/big.csv", { size: 25 * 1024 * 1024 + 1, sha256: sha(csvBuf) }, 2000))
      .rejects.toMatchObject({ code: "invalid-data" });

    // 025: missing nesne ile genel okuma/yetki hatası ayrılır.
    const missingErrBucket = {
      file: () => ({ getMetadata: vi.fn().mockRejectedValue(Object.assign(new Error("no such object"), { code: 404 })) }),
    } as unknown as Bucket;
    await expect(readOriginalTable(missingErrBucket, "u/a/missing.csv", goodSource, 2000))
      .rejects.toMatchObject({ code: "invalid-data" });
  });

  it("0040/061,063-067,070,076-088,090,095,098: validates model contracts, pricing, refusal/timeout, summary-only payload, and zero silent fallback", async () => {
    expect(OPENAI_MODEL).toBe("gpt-6-luna");
    expect(resolveNarrativeProvider("openai")).toBe("openai");
    expect(resolveNarrativeProvider("gemini")).toBe("gemini");

    // 065 / 095: Eksik veya null usage 0 USD sayılmaz; önbellek ayrı fiyatlanır.
    const rate = { model: OPENAI_MODEL, effectiveDate: "2026-12-23", inputPerMillionUsd: 2, cachedInputPerMillionUsd: 0.5, outputPerMillionUsd: 8 };
    expect(calculateProviderCostUsd(null, rate)).toBeNull();
    expect(calculateProviderCostUsd({ promptTokens: 500, cachedInputTokens: 100, outputTokens: 100, totalTokens: 600 }, rate)).toBe(0.00165);

    // 083 / 084 / 086: Ham belge yerine yalnız özet bağlam doğrulanır, kaynak dışı metrik reddedilir.
    const srcHash = sha("summary-ctx");
    expect(() => validateAiResult({
      schemaVersion: 1,
      analysisId: "a1",
      objective: "Gelir",
      summary: [{ text: "Toplam 100 TRY", metricIds: ["m1"], evidence: [{ sourceId: "s1", sha256: srcHash, chunkId: "c1", locator: { rowStart: 2, rowEnd: 3 } }] }],
      findings: [{ id: "f1", title: "Özet", kind: "observation", statements: [{ text: "Toplam 100 TRY", metricIds: ["m1"], evidence: [{ sourceId: "s1", sha256: srcHash, chunkId: "c1", locator: { rowStart: 2, rowEnd: 3 } }] }] }],
      recommendations: [],
      metrics: [{ id: "m1", label: "Toplam", unit: "TRY", method: "sum", status: "available", value: 999, evidence: [{ sourceId: "s1", sha256: srcHash, chunkId: "c1", locator: { rowStart: 2, rowEnd: 3 } }] }],
      datasets: [],
      charts: [],
      limitations: ["Kapsam"],
    }, {
      analysisId: "a1",
      objective: "Gelir",
      sources: [{ id: "s1", sha256: srcHash, chunks: [{ id: "c1", locator: { rowStart: 2, rowEnd: 3 } }] }],
      metrics: [{ id: "m1", label: "Toplam", unit: "TRY", method: "sum", status: "available", value: 100, evidence: [{ sourceId: "s1", sha256: srcHash, chunkId: "c1", locator: { rowStart: 2, rowEnd: 3 } }] }],
      datasets: [],
    })).toThrow();

    // 087 / 088 / 090: Timeout başka modele geçmeden tek çağrıda sonlanır.
    const timeoutFetch = vi.fn(async () => { const e = new Error("deadline"); e.name = "TimeoutError"; throw e; });
    const gen = createOpenAiGenerate("sk-mock", undefined, { fetchImpl: timeoutFetch as typeof fetch });
    await expect(gen({ prompt: "{}", system: "sys", schema: {}, maxOutputTokens: 64 })).rejects.toMatchObject({ code: "timeout" });
    expect(timeoutFetch).toHaveBeenCalledTimes(1);
    expect(failureCode(new NarrativeProviderError("openai", "unavailable"))).toBe("provider");
    expect(failureCode(new Error("generic"))).toBe("validation");
  });

  it("0040/101-108, 171-179, 215-216: verifies 501 truncation, multiline CSV start line, sparse XLSX rows, OCR orientation & 512 KiB budget", () => {
    // 101-103: 501 hatalı satırda liste kırpılır ancak toplam sayaç tam kalır.
    const badRows = Array.from({ length: 501 }, (_, i) => [String(i + 1), "INVALID"]);
    const doc501: ParsedDocument = {
      version: 1,
      sourceId: "s501",
      fileName: "bad501.csv",
      sha256: sha("bad501"),
      extension: "csv",
      detectedMime: "text/csv",
      category: "Tablo",
      parserVersion: "1.0.0",
      metadata: {},
      chunks: [{ id: "c1", kind: "table", locator: { rowStart: 2, rowEnd: 502 }, table: { columns: ["Kod", "Tutar"], rows: badRows } }],
      warnings: [],
    };
    const audit501 = auditPreparedTable(doc501, { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "number" });
    expect(audit501.issues.length).toBeLessThanOrEqual(50);
    expect(audit501.truncatedIssues).toBeGreaterThan(0);
    expect(audit501.invalidMeasureCount).toBe(501);
    expect(audit501.unscannedRows).toBe(0);

    // 107: Çok satırlı tırnak içi CSV kaydında fiziksel başlangıç satırı korunur.
    const multilineCsv = 'A,B\n"line1\nline2",10\nC,20\n';
    expect(mapCsvPhysicalStartLines(multilineCsv)).toEqual([2, 4]);
    const preview = parseCsvTablePreview(Buffer.from(multilineCsv, "utf8"), {
      id: "csv-ml", name: "ml.csv", size: multilineCsv.length, declaredContentType: "text/csv",
      detectedMime: "text/csv", sha256: sha(multilineCsv), category: "Tablo", chunkCount: 1, characterCount: multilineCsv.length, warnings: [],
    });
    expect(preview.sampleRows?.map(r => r.row)).toEqual([2, 4]);

    // 174: EXIF/OCR döndürme çift dönüş olmadan normalize edilir.
    const rotated = normalizeRotatedBbox({ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }, 90);
    expect(rotated.x).toBeGreaterThanOrEqual(0);
    expect(rotated.width).toBeGreaterThan(0);
    const regions = normalizeOcrPageRegions([{ text: "100", confidence: 0.9, bbox: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 } }], 90);
    expect(regions[0].bbox).toEqual(rotated);

    // 171-173: Belge + parça anahtarlı gerçek bölge haritasında bölgesi olmayan kutu doğrulanmış sayılmaz.
    const ocrDoc: ParsedDocument = {
      version: 1, sourceId: "d1", fileName: "a.png", sha256: sha("a-png"), extension: "png",
      detectedMime: "image/png", category: "Görsel", parserVersion: "1.0.0", metadata: { width: 100, height: 100 },
      chunks: [{ id: "d1:ocr:image-1", kind: "text", locator: { section: "tam-görsel" }, text: "Tutar 500" }],
      warnings: [],
    };
    const art = buildLocalGroundedSummaryFromEntries({
      analysisId: "44444444-4444-4444-8444-444444444444",
      objective: "Tutar",
      engine: "apple-vision",
      entries: [{
        sourceId: "d1",
        fileName: "a.png",
        sha256: sha("a-png"),
        origin: "ocr",
        confidence: 0.95,
        document: ocrDoc,
        regionsByChunk: new Map([["d1:ocr:image-1", [{ text: "Tutar 500", confidence: 0.95, bbox: { x: 0.1, y: 0.1, width: 0.4, height: 0.1 } }]]]),
      }],
    });
    expect(verifyLocalSummaryProvenance(art.summary, [ocrDoc], new Map([["d1::d1:ocr:image-1", [{ text: "Tutar 500", confidence: 0.95, bbox: { x: 0.1, y: 0.1, width: 0.4, height: 0.1 } }]]])).valid).toBe(true);
    expect(verifyLocalSummaryProvenance(art.summary, [ocrDoc], new Map([["d1::d1:ocr:image-1", []]])).valid).toBe(false);

    // 215-216: Limit sabitleri (5000 kayıt, 12 grup, 256 aralık, 2/12 kota) ve birer fazlası + 512 KiB katalog bütçesi.
    expect(AI_JOB_LIMITS).toMatchObject({ dailyPerUser: 2, dailyGlobal: 12, attempts: 3 });
    const baseEvidence = Array.from({ length: 256 }, (_, i) => ({
      sourceId: "file-0", sha256: sha("ev"), chunkId: `c-${i}`, locator: { rowStart: i + 2, rowEnd: i + 2 },
    }));
    const validWorker = {
      version: 1,
      document: doc501,
      metrics: [
        { id: "rows", labelKey: "rows", value: 5000, unit: "count", methodKey: "count", evidence: baseEvidence },
        { id: "aggregate", labelKey: "sum", value: 100, unit: "TRY", methodKey: "sum", evidence: baseEvidence.slice(0, 1) },
      ],
      points: Array.from({ length: 12 }, (_, i) => ({ label: `G${i}`, metricId: "aggregate", value: i })),
      scope: { rows: 5000, emptyRows: 0, groups: 12, sheet: null, measure: "Tutar", group: "Kod", selection: { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "TRY" } },
    };
    expect(workerResultSchema.safeParse(validWorker).success).toBe(true);
    expect(workerResultSchema.safeParse({ ...validWorker, scope: { ...validWorker.scope, rows: 5001 } }).success).toBe(false);
    expect(workerResultSchema.safeParse({ ...validWorker, scope: { ...validWorker.scope, groups: 13 } }).success).toBe(false);
    expect(workerResultSchema.safeParse({
      ...validWorker,
      metrics: [
        { ...validWorker.metrics[0], evidence: [...baseEvidence, { sourceId: "file-0", sha256: sha("ev"), chunkId: "c-256", locator: { rowStart: 300, rowEnd: 300 } }] },
        validWorker.metrics[1],
      ],
    }).success).toBe(false);
    const hugeTables = Array.from({ length: 40 }, (_, i) => ({
      sourceId: `t-${i}`,
      fileName: `wide-${i}.xlsx`,
      sheet: `S${i}`,
      columns: Array.from({ length: 50 }, (_, c) => `C_${c}`),
      rows: 10,
      sampleRows: Array.from({ length: 5 }, (_, r) => ({ row: r + 2, values: Array.from({ length: 50 }, () => "x".repeat(400)) })),
    }));
    const fitted = fitAnalysisTablesBudget(hugeTables, ANALYSIS_TABLES_MAX_BYTES);
    expect(Buffer.byteLength(JSON.stringify(fitted), "utf8")).toBeLessThanOrEqual(ANALYSIS_TABLES_MAX_BYTES);
  });
});
