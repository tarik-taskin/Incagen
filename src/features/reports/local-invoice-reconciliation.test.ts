import { describe, expect, it } from "vitest";
import { reconcileInvoiceWithTable, type InvoiceDocumentClaim, type InvoiceTableTotal } from "./local-invoice-reconciliation";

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
});
