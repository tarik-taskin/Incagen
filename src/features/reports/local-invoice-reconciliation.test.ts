import { describe, expect, it } from "vitest";
import {
  buildClaimFromSummarySentence,
  extractClaimAmountCandidate,
  reconcileInvoiceWithTable,
  sumComparisonTableColumn,
  type InvoiceDocumentClaim,
  type InvoiceTableTotal,
} from "./local-invoice-reconciliation";

const baseClaim: InvoiceDocumentClaim = {
  sourceId: "file-0",
  fileName: "fatura.pdf",
  sha256: "a".repeat(64),
  preparationAttempt: "prep-1",
  rawAmount: "1.250,00",
  numberFormat: "tr",
  unit: "TRY",
  period: "2026-11",
  confidence: 0.98,
  citation: {
    sourceId: "file-0",
    fileName: "fatura.pdf",
    sha256: "a".repeat(64),
    chunkId: "file-0:ocr:page-1",
    locator: { page: 1 },
    origin: "ocr",
    bbox: { x: 0.1, y: 0.2, width: 0.3, height: 0.05 },
  },
};

const baseTable: InvoiceTableTotal = {
  sourceId: "file-1",
  fileName: "kalemler.csv",
  sha256: "b".repeat(64),
  preparationAttempt: "prep-1",
  totalScaled: 1_249_990_000n,
  unit: "TRY",
  period: "2026-11",
  physicalRows: [2, 3, 4],
};

describe("reconcileInvoiceWithTable (emulator-only)", () => {
  it("detects exact kuruş difference (1.250,00 vs 1.249,99 = 0.01) and exact match", () => {
    const mismatch = reconcileInvoiceWithTable(baseClaim, baseTable, "prep-1");
    expect(mismatch.status).toBe("amount-mismatch");
    expect(mismatch.documentAmount).toBe(1250);
    expect(mismatch.tableTotal).toBe(1249.99);
    expect(mismatch.difference).toBe(0.01);
    expect(mismatch.tablePhysicalRows).toEqual([2, 3, 4]);

    const exact = reconcileInvoiceWithTable({ ...baseClaim, rawAmount: "1.249,99" }, baseTable, "prep-1");
    expect(exact.status).toBe("exact-match");
    expect(exact.difference).toBe(0);
  });

  it("refuses currency fallback, blocks low OCR confidence, catches period mismatch, and invalidates after document replace", () => {
    expect(reconcileInvoiceWithTable({ ...baseClaim, unit: null }, baseTable).status).toBe("currency-mismatch");
    expect(reconcileInvoiceWithTable(baseClaim, { ...baseTable, unit: "USD" }).status).toBe("currency-mismatch");
    expect(reconcileInvoiceWithTable(baseClaim, { ...baseTable, period: "2026-10" }).status).toBe("period-mismatch");
    expect(reconcileInvoiceWithTable({ ...baseClaim, confidence: 0.5 }, baseTable).status).toBe("low-confidence");
    expect(reconcileInvoiceWithTable(baseClaim, baseTable, "prep-2").status).toBe("invalidated");
    expect(
      reconcileInvoiceWithTable(baseClaim, baseTable, "prep-1", new Map([["file-0", "c".repeat(64)], ["file-1", baseTable.sha256]])).status,
    ).toBe("invalidated");
  });

  it("0040/181-190: builds claims from real summary sentences, computes real physicalRow sums, and blocks missing OCR confidence", () => {
    expect(extractClaimAmountCandidate("Fatura Toplamı: 1.250,00 TL")).toEqual({ rawAmount: "1.250,00", unit: "TRY" });
    expect(extractClaimAmountCandidate("No numeric value")).toBeNull();

    const tableSum = sumComparisonTableColumn(
      {
        rows: [
          { row: 2, values: ["Web", "1.000,00"] },
          { row: 4, values: ["Store", "249,99"] },
          { row: 5, values: ["Empty", ""] },
        ],
      },
      1,
      "tr",
    );
    expect(tableSum.physicalRows).toEqual([2, 4]);
    expect(tableSum.skippedRows).toBe(1);

    const sentence = {
      text: "Toplam Fatura Tutarı: 1.250,00 TRY",
      sourceId: "file-0",
      fileName: "fatura.png",
      sha256: "a".repeat(64),
      chunkId: "file-0:ocr:image-1",
      locator: { section: "tam-görsel" },
      origin: "ocr" as const,
      sources: [],
    };
    const lowConfClaim = buildClaimFromSummarySentence(sentence, { preparationAttempt: "prep-1", numberFormat: "tr", regionConfidence: null });
    expect(lowConfClaim?.confidence).toBe(0);
    const verifiedClaim = buildClaimFromSummarySentence(sentence, { preparationAttempt: "prep-1", numberFormat: "tr", regionConfidence: 0.94 });
    const rec = reconcileInvoiceWithTable(
      verifiedClaim,
      { sourceId: "file-1", fileName: "satis.csv", sha256: "b".repeat(64), preparationAttempt: "prep-1", totalScaled: tableSum.totalScaled, unit: "TRY", period: null, physicalRows: tableSum.physicalRows },
      "prep-1",
    );
    expect(rec.status).toBe("amount-mismatch");
    expect(rec.difference).toBe(0.01);
    expect(rec.tablePhysicalRows).toEqual([2, 4]);
  });

  it("0040/171-200: blocks exact match when October invoice (2026-10) and November table (2026-11) share the same 11,500 USD amount", () => {
    const octClaim: InvoiceDocumentClaim = {
      ...baseClaim,
      rawAmount: "11,500.00",
      numberFormat: "en",
      unit: "USD",
      period: "2026-10",
    };
    const novTable: InvoiceTableTotal = {
      ...baseTable,
      totalScaled: 11_500_000_000n,
      unit: "USD",
      period: "2026-11",
    };
    const result = reconcileInvoiceWithTable(octClaim, novTable, "prep-1");
    expect(result.status).toBe("period-mismatch");
    expect(result.status).not.toBe("exact-match");
  });
});
