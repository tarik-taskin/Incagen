import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Analysis } from "../../../functions/src/contracts";
import type { LocalSummaryArtifact } from "../../../functions/src/analysis/local-summary";
import { LocalGroundedSummaryPanel } from "./local-summary-panel";
import { createLocalSummaryMarkdown } from "./local-summary-markdown";

const mocks = vi.hoisted(() => ({
  getSummary: vi.fn(),
  runSummary: vi.fn(),
  getSource: vi.fn(),
  downloadBlob: vi.fn(),
}));

vi.mock("../../lib/firebase", () => ({ getServices: () => ({ functions: {} }) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_fns: unknown, name: string) =>
    name === "getLocalGroundedSummary"
      ? mocks.getSummary
      : name === "runLocalGroundedSummary"
        ? mocks.runSummary
        : mocks.getSource,
}));
vi.mock("./download-blob", () => ({ downloadBlob: mocks.downloadBlob }));

const shaA = "a".repeat(64);
const shaB = "b".repeat(64);

const sampleArtifact: LocalSummaryArtifact = {
  schemaVersion: 1,
  analysisId: "11111111-1111-4111-8111-111111111111",
  preparationAttempt: "prep-1",
  objective: "Bulut geliri ve dönem karşılaştırması",
  status: "partial",
  engine: "apple-vision",
  preparedCount: 3,
  summarizedDocumentCount: 2,
  usedBytes: 512,
  budgetBytes: 24576,
  summary: [
    {
      text: "Bulut Geliri: 11.500 USD",
      sourceId: "file-0",
      fileName: "monthly-report.png",
      sha256: shaA,
      chunkId: "file-0:ocr:image-1",
      locator: { section: "tam-görsel" },
      origin: "ocr",
      textRange: { start: 0, end: 24 },
      sources: [
        {
          sourceId: "file-0",
          fileName: "monthly-report.png",
          sha256: shaA,
          chunkId: "file-0:ocr:image-1",
          locator: { section: "tam-görsel" },
          origin: "ocr",
          textRange: { start: 0, end: 24 },
        },
        {
          sourceId: "file-1",
          fileName: "monthly-report.png",
          sha256: shaB,
          chunkId: "file-1:page-1:text:0001",
          locator: { page: 1 },
          origin: "text-layer",
          textRange: { start: 10, end: 34 },
        },
      ],
    },
  ],
  conflicts: [
    {
      kind: "currency-mismatch",
      values: ["USD", "TRY"],
      sources: [
        { sourceId: "file-0", fileName: "monthly-report.png", sha256: shaA, chunkId: "file-0:ocr:image-1", locator: { section: "tam-görsel" }, origin: "ocr" },
        { sourceId: "file-1", fileName: "monthly-report.png", sha256: shaB, chunkId: "file-1:page-1:text:0001", locator: { page: 1 }, origin: "text-layer" },
      ],
      entries: [
        { value: "USD", source: { sourceId: "file-0", fileName: "monthly-report.png", sha256: shaA, chunkId: "file-0:ocr:image-1", locator: { section: "tam-görsel" }, origin: "ocr" } },
        { value: "TRY", source: { sourceId: "file-1", fileName: "monthly-report.png", sha256: shaB, chunkId: "file-1:page-1:text:0001", locator: { page: 1 }, origin: "text-layer" } },
      ],
      note: "Kaynaklarda farklı para birimleri yer alıyor; tutarlar ortak birim doğrulanmadan birleştirilmez.",
    },
  ],
  omittedSources: [{ sourceId: "file-2", fileName: "blank.png", sha256: "c".repeat(64), reason: "empty-ocr" }],
  omittedChunks: [],
  limitations: [],
  extractedTexts: [
    { sourceId: "file-0", fileName: "monthly-report.png", sha256: shaA, chunkId: "file-0:ocr:image-1", locator: { section: "tam-görsel" }, origin: "ocr", text: "Bulut Geliri: 11.500 USD" },
    { sourceId: "file-1", fileName: "monthly-report.png", sha256: shaB, chunkId: "file-1:page-1:text:0001", locator: { page: 1 }, origin: "text-layer", text: "Özet\nBulut Geliri: 11.500 USD" },
  ],
  provenance: { valid: true, errors: [] },
  createdAt: 1,
};

const baseAnalysis: Analysis = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Karma Yerel Özet",
  business: "Sentetik",
  status: "completed",
  createdAt: 1,
  updatedAt: 2,
  artifactAttempt: "prep-1",
  localSummary: {
    version: 1,
    status: "partial",
    attemptId: "sum-1",
    attempts: 1,
    startedAt: 1,
    finishedAt: 2,
    preparationAttempt: "prep-1",
    artifactPath: "derived/u/analyses/11111111-1111-4111-8111-111111111111/local-summary-v1/sum-1.json.gz",
    artifactSha256: "d".repeat(64),
  },
};

describe("LocalGroundedSummaryPanel multi-document evidence inspector", () => {
  beforeEach(() => {
    mocks.getSummary.mockReset();
    mocks.runSummary.mockReset();
    mocks.getSource.mockReset();
    mocks.downloadBlob.mockReset();
  });

  it("disambiguates duplicate filenames by sourceId/hash, preserves active claim across file filtering, handles Escape focus return, and exports Markdown", async () => {
    const user = userEvent.setup();
    mocks.getSummary.mockResolvedValue({ data: { id: baseAnalysis.id, artifact: sampleArtifact } });
    mocks.getSource.mockResolvedValue({
      data: {
        sourceId: "file-0",
        fileName: "monthly-report.png",
        sha256: shaA,
        detectedMime: "image/png",
        chunkId: "file-0:ocr:image-1",
        locator: { section: "tam-görsel" },
        text: "Bulut Geliri: 11.500 USD",
        regions: [],
        imageDataUrl: null,
      },
    });

    const view = render(<LocalGroundedSummaryPanel analysis={baseAnalysis} />);
    expect(await screen.findByText("Bulut Geliri: 11.500 USD")).toBeVisible();
    expect(screen.getByTestId("local-summary-status")).toHaveAttribute("aria-live", "polite");

    // 123 & 124: Aynı adlı iki dosya sourceId + sha8 ile ayrılır, iki kaynak da tıklanabilir.
    expect(screen.getByText("2 kaynak")).toBeVisible();
    const summaryList = screen.getByRole("list", { name: "Özet cümleleri" });
    const firstSourceBtn = within(summaryList).getByRole("button", { name: new RegExp(`file-0 · ${shaA.slice(0, 8)}`) });
    await user.click(firstSourceBtn);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(`file-0 · SHA-256: ${shaA.slice(0, 16)}`);

    // 129: Escape ile kapanınca odak açan kaynak düğmesine döner ve seçili bulgu korunur.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(firstSourceBtn).toHaveFocus();
    expect(firstSourceBtn.closest("[data-claim-selected]")).toHaveAttribute("data-claim-selected", "true");

    // 127: Dosya filtresi yalnız kanıt inceleyici listesini daraltır; seçili bulgunun bağlamı sıfırlanmaz.
    const filterGroup = screen.getByRole("group", { name: "Dosyaya göre filtrele" });
    await user.click(within(filterGroup).getByRole("button", { name: new RegExp(`file-1 · ${shaB.slice(0, 8)}`) }));
    const evidenceList = screen.getByRole("list", { name: "Dosyaya göre kanıt konumları" });
    expect(within(evidenceList).getAllByRole("listitem")).toHaveLength(1);
    expect(within(evidenceList).getByText(`file-1 · ${shaB.slice(0, 8)}`)).toBeVisible();
    expect(firstSourceBtn.closest("[data-claim-selected]")).toHaveAttribute("data-claim-selected", "true");

    // 125: Çelişkiler yan yana ayrı kaynak kartlarıyla gösterilir.
    expect(screen.getByRole("heading", { name: "Kaynaklar arası çelişkiler" })).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Kaynağı incele" })).toHaveLength(2);

    // 132: Markdown dışa aktarma kaynakları ve çelişkileri korur.
    await user.click(screen.getByRole("button", { name: "Yerel özeti indir (.md)" }));
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    const md = createLocalSummaryMarkdown(sampleArtifact);
    expect(md).toContain("file-0");
    expect(md).toContain("file-1");
    expect(md).toContain("USD · TRY");
    expect(md).toContain("prep-1");

    // 130: Hazırlık sürümü değişince eski özet temizlenir ve önceki belgeye bağlanmaz.
    view.rerender(<LocalGroundedSummaryPanel analysis={{ ...baseAnalysis, artifactAttempt: "prep-2" }} />);
    expect(screen.queryByText("Bulut Geliri: 11.500 USD")).not.toBeInTheDocument();
    expect(screen.getByText(/Hazırlık sürümü güncellendiği için/)).toBeVisible();
  });
});
