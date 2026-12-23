import { afterEach } from "vitest";
import { setLocale, t } from "../../i18n/runtime";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import type { AiResult } from "../../../functions/src/analysis/result-contract";
import example from "./feedback-example.json";
import { AdaptiveReport, ReportDetails } from "./result-sections";

const downloadBlobMock = vi.hoisted(() => vi.fn());

vi.mock("../../hooks/use-theme", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("./download-blob", () => ({ downloadBlob: downloadBlobMock }));
vi.mock("./report-chart", () => ({
  ReportChart: ({ dataset, onExportReady }: { dataset: { label: string }; onExportReady?: (exporter: (() => string | null) | null) => void }) => {
    useEffect(() => {
      onExportReady?.(() => `<svg data-label="${dataset.label}"></svg>`);
      return () => onExportReady?.(null);
    }, [dataset.label, onExportReady]);
    return <div data-testid="adaptive-chart">{dataset.label}</div>;
  },
}));
vi.mock("./report-primitives", () => ({ ReportReveal: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

describe("uyarlanabilir sonuç sunumu", () => {
  afterEach(() => setLocale("tr"));
  it("Arapça ikil sayımın yerel ifadesine gereksiz sayı eklemez", () => {
    setLocale("ar");
    const result = structuredClone(example.result) as AiResult;
    result.metrics.find(metric => metric.id === "comments")!.value = 2;
    render(<AdaptiveReport result={result} sources={example.sources} featuredMetricIds={["comments"]} />);
    const metric = screen.getByRole("button", { name: new RegExp(t("İncelenen yorum")) });
    expect(metric).toHaveAccessibleName(new RegExp("تعليقان"));
    expect(metric).not.toHaveTextContent("٢");
  });
  it("finans kimlikleri gerektirmeden farklı metrik ve grafikler sunar; eksik değeri sıfır yapmaz", () => {
    render(<AdaptiveReport result={example.result as AiResult} sources={example.sources} featuredMetricIds={["comments", "csat"]} />);
    expect(screen.getByRole("button", { name: /Memnuniyet puanı/ })).toHaveTextContent("—");
    expect(screen.getByRole("button", { name: /Memnuniyet puanı/ })).not.toHaveTextContent("0%");
    expect(screen.getAllByTestId("adaptive-chart")).toHaveLength(3);
    expect(screen.queryByText("Net satış")).not.toBeInTheDocument();
    expect(screen.getAllByText("Yorum", { exact: true })).toHaveLength(2);
  });
  it("sayısal veri içermeyen raporu boş grafik veya uydurma kart olmadan gösterir", () => {
    const result = structuredClone(example.result) as AiResult;
    result.metrics = []; result.datasets = []; result.charts = [];
    for (const statement of [...result.summary, ...result.findings.flatMap(item => item.statements)]) statement.metricIds = [];
    render(<AdaptiveReport result={result} sources={example.sources} metricsCsv={{ fileName: "metrics.csv" }} />);
    expect(screen.queryByRole("button", { name: "Hesapları CSV olarak indir" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Öne çıkan metrikler")).not.toBeInTheDocument();
    expect(screen.queryByTestId("adaptive-chart")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Özetleri ve önerileri netleştirin" })).toBeVisible();
  });
  it("öneriyi onu destekleyen bulguyla birleştirir ve ayrıntıları kapalı başlatır", () => {
    const { container } = render(<AdaptiveReport result={example.result as AiResult} sources={example.sources} />);
    const detail = [...container.querySelectorAll("details")].find(item => item.textContent?.includes("Sonraki adımlar"))!;
    expect(detail.open).toBe(false);
    fireEvent.click(detail.querySelector("summary")!);
    expect(detail.open).toBe(true);
    expect(screen.getByRole("button", { name: "Özetleri ve önerileri netleştirin" })).toBeVisible();
  });
  it("closes an old evidence dialog when a different report replaces the result", async () => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    const { rerender } = render(<AdaptiveReport result={example.result as AiResult} sources={example.sources} />);
    fireEvent.click(screen.getByRole("button", { name: /İncelenen yorum/ }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeVisible());
    rerender(<AdaptiveReport result={{ ...example.result, analysisId: "another-report" } as AiResult} sources={example.sources} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });
  it("ayrıntı içeriğini DOM'da koruyan yerel disclosure kullanır", () => {
    const { container } = render(<ReportDetails title="Ayrıntılar" description="Hesap ve kanıt"><p>Korunmuş bilgi</p></ReportDetails>);
    expect(container.querySelector("details")?.open).toBe(false);
    expect(screen.getByText("Korunmuş bilgi")).toBeInTheDocument();
  });

  it("grafik SVG dışa aktarır, veri tablosunu eksik değerleri sonda tutarak sıralar ve doğrulanmış raporda bölüm geçişini gösterir", () => {
    downloadBlobMock.mockClear();
    const result = structuredClone(example.result) as AiResult;
    result.datasets[0].points.push({ label: "Eksik grup", value: null, metricId: result.metrics[0].id });
    render(<AdaptiveReport result={result} sources={example.sources} verifiedBoundary />);

    const nav = screen.getByRole("navigation", { name: "Rapor bölümleri" });
    expect(within(nav).getByRole("link", { name: "Metrikler" })).toHaveAttribute("href", "#metrikler");
    expect(within(nav).getByRole("link", { name: "Grafikler" })).toHaveAttribute("href", "#grafikler");

    const svgButtons = screen.getAllByRole("button", { name: /grafiğini SVG olarak indir/i });
    fireEvent.click(svgButtons[0]);
    expect(downloadBlobMock).toHaveBeenCalledWith(expect.objectContaining({ type: "image/svg+xml;charset=utf-8" }), expect.stringMatching(/^incagen-chart-.*\.svg$/));

    const firstTable = screen.getAllByRole("table")[0];
    const valueHeader = within(firstTable).getByRole("columnheader", { name: "Değer" });
    expect(valueHeader).toHaveAttribute("aria-sort", "none");
    fireEvent.click(within(valueHeader).getByRole("button"));
    expect(valueHeader).toHaveAttribute("aria-sort", "ascending");
    const bodyRowsAsc = within(firstTable).getAllByRole("row").slice(1);
    expect(bodyRowsAsc[bodyRowsAsc.length - 1]).toHaveTextContent("Eksik grup");

    fireEvent.click(within(valueHeader).getByRole("button"));
    expect(valueHeader).toHaveAttribute("aria-sort", "descending");
    const bodyRowsDesc = within(firstTable).getAllByRole("row").slice(1);
    expect(bodyRowsDesc[bodyRowsDesc.length - 1]).toHaveTextContent("Eksik grup");
  });

  it("0040/051-060: keeps search-filtered findings printable when unselected and hides excluded scope on print when selected", () => {
    const result = structuredClone(example.result) as AiResult;
    const f1 = result.findings[0];
    const f2 = result.findings[1];
    // Seçim yokken aktif arama filtresi olsa bile ikinci bulgu baskıda korunur (hidden print:flex).
    const { rerender, container } = render(
      <AdaptiveReport result={result} sources={example.sources} visibleFindings={[f1]} selectedFindingIds={[]} />,
    );
    const card2Unselected = container.querySelector(`[data-finding-id="${f2.id}"]`);
    expect(card2Unselected?.className).toContain("hidden");
    expect(card2Unselected?.className).toContain("print:flex");

    // Seçim varken yalnız seçili bulgu baskıda kalır; seçilmeyen bulgu ve dayanağı dışarıda kalan öneri print:hidden alır.
    rerender(
      <AdaptiveReport result={result} sources={example.sources} visibleFindings={[f1]} selectedFindingIds={[f1.id]} />,
    );
    const card1Selected = container.querySelector(`[data-finding-id="${f1.id}"]`);
    const card2Excluded = container.querySelector(`[data-finding-id="${f2.id}"]`);
    expect(card1Selected?.className).toContain("print:flex");
    expect(card2Excluded?.className).toContain("print:hidden");
    for (const rec of result.recommendations) {
      const recEl = container.querySelector(`[data-recommendation-id="${rec.id}"]`);
      if (rec.basisFindingIds.every(id => id === f1.id)) {
        expect(recEl?.className).not.toContain("print:hidden");
      } else {
        expect(recEl?.className).toContain("print:hidden");
      }
    }
  });
});
