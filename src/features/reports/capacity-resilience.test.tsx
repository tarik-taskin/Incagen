import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Analysis } from "../../../functions/src/contracts";
import { PreparedDocuments } from "../../components/prepared-documents";
import { buildHistoryView, DEFAULT_HISTORY_VIEW } from "../history/history-view";
import { localOcrSummaryEnabled } from "./local-summary-flag";

describe("capacity, legacy compatibility, and feature-flag isolation", () => {
  it("renders legacy Analysis records missing newer preparationReview/manifest/betaExpiresAt fields cleanly", () => {
    const legacyAnalysis: Analysis = {
      id: "legacy-1",
      title: "Eski Dönem Raporu",
      business: "Synthetic Co",
      status: "completed",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_010_000,
      report: {
        version: 2 as unknown as 3,
        fileCount: 1,
        totalBytes: 256,
        totalChunks: 1,
        totalCharacters: 120,
        sources: [{
          id: "file-0",
          name: "eski-satis.csv",
          size: 256,
          declaredContentType: "text/csv",
          detectedMime: "text/csv",
          sha256: "b".repeat(64),
          category: "Tablo",
          chunkCount: 1,
          characterCount: 120,
          warnings: undefined as unknown as string[],
          metadata: {},
        }],
      },
    };

    expect(legacyAnalysis.preparationReview).toBeUndefined();
    expect(legacyAnalysis.manifest).toBeUndefined();
    expect("betaExpiresAt" in legacyAnalysis).toBe(false);
    render(<PreparedDocuments report={legacyAnalysis.report!} tabularClosed={false} />);
    expect(screen.getAllByText("eski-satis.csv")[0]).toBeVisible();
  });

  it("keeps experimental local OCR/comparison flag disabled unless VITE_LOCAL_OCR_SUMMARY_ENABLED is explicitly enabled", () => {
    expect(import.meta.env.VITE_LOCAL_OCR_SUMMARY_ENABLED === "true").toBe(localOcrSummaryEnabled);
    if (import.meta.env.VITE_LOCAL_OCR_SUMMARY_ENABLED !== "true") {
      expect(localOcrSummaryEnabled).toBe(false);
    }
  });

  it("filters and sorts 150 synthetic History analyses cleanly within interactive budget", () => {
    const now = 1_765_000_000_000;
    const rows: Analysis[] = Array.from({ length: 150 }, (_, index) => ({
      id: `hist-${index}`,
      title: index % 10 === 0 ? `İstanbul Şube Özeti ${index}` : `Diğer Rapor ${index}`,
      business: "Synthetic Holding",
      objective: "Net gelir karşılaştırması",
      status: index % 3 === 0 ? "completed" : "failed",
      createdAt: now - index * 3_600_000,
      updatedAt: now - index * 3_600_000,
    }));

    const start = performance.now();
    const filtered = buildHistoryView(rows, {
      ...DEFAULT_HISTORY_VIEW,
      query: "istanbul sube",
      status: "completed",
      period: "7d",
      sort: "title",
    }, now);
    const elapsedMs = performance.now() - start;

    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every(item => item.status === "completed")).toBe(true);
    expect(elapsedMs).toBeLessThan(100);
  });
});
