import { createElement, type ReactNode } from "react";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { render, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTabularPacket, interpretTable } from "../functions/src/analysis/tabular-result";
import { probeSyntheticTable, verifySyntheticLedger } from "../functions/src/analysis/tabular-probe";
import { trialFixtures, verifySyntheticCells } from "../functions/src/analysis/tabular-acceptance";
import type { GeminiGenerate } from "../functions/src/analysis/gemini";
import { workerResultSchema, type ResultLocale, type TableSelection, type WorkerResult } from "../functions/src/analysis/tabular-contract";
import { buildAnalysisTables, parseCsvTablePreview } from "../functions/src/analysis/tabular-storage";
import { parseDocument } from "../functions/src/parsing";
import { AdaptiveReport } from "../src/features/reports/result-sections";
import { reportNumber } from "../src/features/reports/report-format";
import { setLocale } from "../src/i18n/runtime";
import { tabularFixture as fixture } from "./tabular-synthetic-fixtures.mjs";

vi.mock("../src/hooks/use-theme", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../src/features/reports/report-chart", () => ({
  ReportChart: ({ dataset }: { dataset: { id: string; unit: string; points: { label: string; value: number | null }[] } }) =>
    createElement("div", { "data-testid": `chart-${dataset.id}` }, `${dataset.unit}:${dataset.points.map(p => `${p.label}=${p.value}`).join(",")}`),
}));
vi.mock("../src/features/reports/report-primitives", () => ({
  ReportReveal: ({ children }: { children: ReactNode }) => createElement("div", null, children),
}));

const LOCALES: readonly ResultLocale[] = ["tr", "en", "de", "es", "ar"];

const CONTROLLED_NARRATIVES: Record<ResultLocale, { summary: string; title: string; finding: string; limitation: string }> = {
  tr: {
    summary: "Seçili hizmet satırları doğrulanmış grup toplamlarıyla özetlendi.",
    title: "Kayıtlı ölçüm dağılımı",
    finding: "Gruplar arası fark kaynak satırlarından doğrulandı.",
    limitation: "Maliyet verisi olmadığından kârlılık sonucu çıkarılamaz.",
  },
  en: {
    summary: "Selected service lines were summarized with verified group metrics.",
    title: "Recorded measure distribution",
    finding: "Differences across groups are verified directly from source rows.",
    limitation: "Profitability conclusions require cost data outside this table.",
  },
  de: {
    summary: "Ausgewählte Leistungszeilen wurden mit geprüften Gruppenwerten zusammengefasst.",
    title: "Erfasste Kennzahlenverteilung",
    finding: "Gruppenunterschiede sind anhand der Quellzeilen belegt.",
    limitation: "Aussagen zur Profitabilität erfordern fehlende Kostendaten.",
  },
  es: {
    summary: "Las líneas seleccionadas se resumieron con métricas de grupo verificadas.",
    title: "Distribución de la medida registrada",
    finding: "Las diferencias entre grupos se verifican en las filas de origen.",
    limitation: "Las conclusiones de rentabilidad requieren datos de costos ausentes.",
  },
  ar: {
    summary: "لُخِّصت بنود الخدمة المحددة بمقاييس مجموعات موثقة.",
    title: "توزيع المقياس المسجل",
    finding: "تُحقَّق الفروق بين المجموعات من صفوف المصدر مباشرة.",
    limitation: "استنتاجات الربحية تتطلب بيانات تكاليف غير متوفرة هنا.",
  },
};

// İzole Python işçisini gerçek CSV/XLSX baytları ve açık seçimle çalıştırıp çıkış kodunu ve JSON çıktısını döner.
function runPythonWorker(bytes: Buffer, fileName: string, selection: TableSelection): { status: number | null; body: { error?: string; result?: WorkerResult } } {
  const metadata = Buffer.from(JSON.stringify({ sourceId: "file-0", fileName, selection })).toString("base64");
  const child = spawnSync(resolve("python/.venv/bin/python"), ["-m", "incagen_extract.worker_cli"], {
    input: bytes,
    env: {
      PATH: process.env.PATH,
      PYTHONPATH: resolve("python/src"),
      INCAGEN_WORKER_METADATA: metadata,
      OPENBLAS_NUM_THREADS: "1",
    },
    encoding: "utf8",
    timeout: 30_000,
  });
  return { status: child.status, body: JSON.parse(child.stdout) as { error?: string; result?: WorkerResult } };
}

const smokeNarrative = JSON.stringify({ summary: [{ text: "The selected group totals differ.", metricIds: ["aggregate"] }],
  findings: [{ id: "finding-1", title: "Distribution", text: "Review the recorded amounts.", metricIds: ["aggregate"] }],
  recommendations: [], limitations: ["Costs are unavailable in this table."] });

it.each([["csv", 31], ["xlsx", 40]] as const)("runs the real Python ledger for the fixed %s provider smoke", async (format, aggregate) => {
  const model = vi.fn<GeminiGenerate>(async () => smokeNarrative);
  let tick = 0;
  const result = await probeSyntheticTable(format, onUsage => async request => {
    onUsage({ promptTokens: 120, outputTokens: 30, totalTokens: 150 });
    return model(request);
  }, async (bytes, _source, name, selection) => {
    return workerResultSchema.parse(runPythonWorker(bytes, name, selection).body.result);
  }, () => ++tick);
  expect(result).toMatchObject({ tableFormat: format, rows: 3, groups: 2, aggregate, sourceRowsVerified: true, usage: { totalTokens: 150 } });
  expect(model).toHaveBeenCalledOnce();
  expect(result).not.toHaveProperty("summary");
});

it("rejects changed physical source evidence before dispatching the smoke to Gemini", async () => {
  const model = vi.fn();
  await expect(probeSyntheticTable("csv", model, async (bytes, _source, name, selection) => {
    const worker = workerResultSchema.parse(runPythonWorker(bytes, name, selection).body.result);
    worker.metrics[1].evidence[0].locator.rowStart = 1;
    return worker;
  })).rejects.toMatchObject({ code: "invalid-data" });
  expect(model).not.toHaveBeenCalled();
});

it.each(["csv", "xlsx"] as const)("matches the complete saved-report %s fixture before sending model input", async format => {
  const input = await fixture(format);
  const expected = trialFixtures[format];
  expect(input.selection).toEqual(expected.selection);
  expect(input.objective).toBe(expected.objective);
  const worker = workerResultSchema.parse(runPythonWorker(input.bytes, input.name, expected.selection).body.result);
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  expect(() => verifySyntheticLedger(worker, expected, sha256)).not.toThrow();
  expect(verifySyntheticCells(worker, format)).toBe(true);
  worker.document.chunks[0].table!.rows[0][1] = 99;
  expect(verifySyntheticCells(worker, format)).toBe(false);
});

// Çıktı içindeki kaynak kanıtlarının beklenen sayfa ve fiziksel satır aralığıyla birebir eşleşmesini doğrular.
function collectPhysicalRows(
  evidence: readonly { sourceId: string; sha256: string; chunkId: string; locator: { sheet?: string; rowStart?: number; rowEnd?: number } }[],
  expectedSha256: string,
  expectedSheet: string | null,
) {
  const rows: number[] = [];
  for (const anchor of evidence) {
    expect(anchor.sourceId).toBe("file-0");
    expect(anchor.sha256).toBe(expectedSha256);
    expect(anchor.locator.sheet ?? null).toBe(expectedSheet);
    for (let row = anchor.locator.rowStart!; row <= anchor.locator.rowEnd!; row += 1) {
      rows.push(row);
    }
  }
  return rows.sort((a, b) => a - b);
}

afterEach(() => {
  cleanup();
  setLocale("tr");
});

describe("gerçek Python hesaplayıcısından beş dilli üretim rapor biçimine uçtan uca akış", () => {
  it("hazırlık, önizleme ve Python baştaki boş satırda, ayraçta ve yinelenen başlıklarda anlaşır", async () => {
    const sourceId = "file-0";
    const fileName = "gelir.csv";
    const data = Buffer.from('\r\n"Ekip; adı";Gelir;Gelir;Gelir (2);\r\n"Alfa\r\nekip";2;3;4;a\r\n\r\nBeta;4;5;6;b\r\n');
    const prepared = await parseDocument({ sourceId, fileName, contentType: "text/csv", data });
    const preview = parseCsvTablePreview(data, { id: sourceId, name: fileName });
    const selection = { sheet: null, valueColumn: 1, groupColumn: null, aggregation: "sum", numberFormat: "plain", unit: "number" } as const;
    const { status, body } = runPythonWorker(data, fileName, selection);
    expect(status).toBe(0);
    const worker = workerResultSchema.parse(body.result);
    const columns = ["Ekip; adı", "Gelir", "Gelir (2)", "Gelir (2) (2)", "Sütun 5"];
    expect(prepared.chunks[0].table?.columns).toEqual(columns);
    expect(preview.columns).toEqual(columns);
    expect(worker.document.chunks[0].table?.columns).toEqual(columns);
    expect(preview.sampleRows?.map(row => row.row)).toEqual([3, 5, 6]);
    const metric = worker.metrics.find(item => item.id === "aggregate")!;
    expect(metric.value).toBe(6);
    expect(collectPhysicalRows(metric.evidence, worker.document.sha256, null)).toEqual([3, 6]);
  });

  it("XLSX hazırlığı, önizleme ve Python boşluklardan sonraki ölçüm sütununda ve fiziksel satırlarda anlaşır", async () => {
    const ExcelJS = createRequire(resolve("functions/package.json"))("exceljs");
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Excluded").addRows([["Service", "Amount"], ["Excluded", 999]]);
    const sheet = workbook.addWorksheet("Services");
    sheet.getCell("A1").value = "Service";
    sheet.getCell("D1").value = "Amount";
    sheet.getCell("A4").value = "Cloud";
    sheet.getCell("D4").value = 10;
    sheet.getCell("A7").value = "Consulting";
    sheet.getCell("D7").value = 20;

    const sourceId = "file-0", fileName = "sparse-services.xlsx";
    const contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const data = Buffer.from(await workbook.xlsx.writeBuffer());
    const parsed = await parseDocument({ sourceId, fileName, contentType, data });
    const tables = await buildAnalysisTables([{
      id: sourceId, name: fileName, size: data.length, declaredContentType: contentType, detectedMime: parsed.detectedMime,
      sha256: parsed.sha256, category: parsed.category, chunkCount: parsed.chunks.length, characterCount: 0,
      warnings: parsed.warnings, metadata: parsed.metadata,
    }], async () => parsed);
    const table = tables.find(entry => entry.sheet === "Services");
    expect(table).toMatchObject({
      columns: ["Service", "Sütun 2", "Sütun 3", "Amount"], rows: 6, nonEmptyRows: 2, sampleRowNumbering: "file-line",
    });
    expect(table?.sampleRows).toContainEqual({ row: 4, values: ["Cloud", null, null, 10] });

    const selection = { sheet: "Services", valueColumn: 3, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "EUR" } as const;
    const { status, body } = runPythonWorker(data, fileName, selection);
    expect(status).toBe(0);
    const worker = workerResultSchema.parse(body.result);
    expect(worker.document.chunks[0].table?.columns).toEqual(table?.columns);
    const metric = worker.metrics.find(item => item.id === "aggregate")!;
    expect(metric.value).toBe(30);
    expect(worker.document.sha256).toBe(parsed.sha256);
    expect(collectPhysicalRows(metric.evidence, parsed.sha256, "Services")).toEqual([4, 7]);
  });

  it("CSV ve çok sayfalı XLSX vakalarını Python işçisi, createTabularPacket, interpretTable ve üretim biçimleyicisinden beş dilde geçirir", async () => {
    for (const kind of ["csv", "xlsx"] as const) {
      const sample = await fixture(kind);
      const expectedSha256 = createHash("sha256").update(sample.bytes).digest("hex");
      const { status, body: rawResponse } = runPythonWorker(sample.bytes, sample.name, sample.selection);
      expect(status).toBe(0);
      expect(rawResponse.error).toBeUndefined();
      const worker = workerResultSchema.parse(rawResponse.result);

      expect(worker.scope.sheet).toBe(sample.selection.sheet);
      expect(worker.scope.rows).toBe(sample.rows);
      expect(worker.document.sha256).toBe(expectedSha256);
      expect(worker.document.chunks.every(chunk => (chunk.locator.sheet ?? null) === sample.selection.sheet)).toBe(true);
      expect(JSON.stringify(worker)).not.toContain("Out of scope");
      expect(JSON.stringify(worker)).not.toContain("999999");

      for (const locale of LOCALES) {
        const packet = createTabularPacket(`py-to-report-${kind}-${locale}`, sample.objective, worker, locale);
        const text = CONTROLLED_NARRATIVES[locale];
        const result = await interpretTable(packet, locale, async () => JSON.stringify({
          summary: [{ text: text.summary, metricIds: ["aggregate", "group-1"] }],
          findings: [{ id: "finding-1", title: text.title, text: text.finding, metricIds: ["aggregate", "group-2"] }],
          recommendations: [],
          limitations: [text.limitation],
        }));

        expect(result.metrics.find(m => m.id === "aggregate")?.value).toBe(sample.total);
        expect(result.metrics.find(m => m.id === "aggregate")?.unit).toBe(sample.selection.unit);
        expect(result.charts).toHaveLength(1);
        expect(result.charts[0].type).toBe("horizontal-bar");
        expect(result.datasets[0].unit).toBe(sample.selection.unit);
        expect(result.datasets[0].points.map(p => [p.label, p.value])).toEqual(sample.points);

        for (const [groupLabel, expectedRows] of Object.entries(sample.groupRows)) {
          const metric = result.metrics.find(m => m.label === groupLabel);
          expect(metric).toBeDefined();
          expect(collectPhysicalRows(metric!.evidence, expectedSha256, sample.selection.sheet)).toEqual(expectedRows);
        }

        setLocale(locale);
        const formattedAggregate = reportNumber(sample.total, sample.selection.unit);
        const view = render(createElement(AdaptiveReport, {
          result,
          sources: [worker.document],
          featuredMetricIds: ["aggregate", "rows"],
          translateContent: false,
          compactMetrics: false,
        }));
        expect(view.container.textContent).toContain(formattedAggregate);
        expect(view.getByTestId("chart-groups").textContent).toBe(`${sample.selection.unit}:${sample.points.map(([l, v]) => `${l}=${v}`).join(",")}`);
        for (const [label] of sample.points) {
          expect(view.container.textContent).toContain(label);
        }
        view.unmount();
      }
    }
  });

  it("yanlış Excel çalışma sayfasını ve bozulmuş kaynak/sayfa kanıt bağını reddeder", async () => {
    const xlsxSample = await fixture("xlsx");
    const wrongSheetRun = runPythonWorker(xlsxSample.bytes, xlsxSample.name, { ...xlsxSample.selection, sheet: "WrongSheet" });
    expect(wrongSheetRun.status).toBe(1);
    expect(wrongSheetRun.body.error).toBe("table-not-found");
    expect(() => workerResultSchema.parse(wrongSheetRun.body.result)).toThrow();

    const validRun = runPythonWorker(xlsxSample.bytes, xlsxSample.name, xlsxSample.selection);
    expect(validRun.status).toBe(0);
    const worker = workerResultSchema.parse(validRun.body.result);

    const brokenAnchorWorker = structuredClone(worker);
    brokenAnchorWorker.metrics[2].evidence[0].locator.sheet = "Out of scope";
    expect(() => createTabularPacket("bad-sheet-anchor", xlsxSample.objective, brokenAnchorWorker, "tr")).toThrow();

    const wrongRowWorker = structuredClone(worker);
    wrongRowWorker.metrics[1].evidence[0].locator.rowEnd = 99;
    expect(() => createTabularPacket("bad-row-anchor", xlsxSample.objective, wrongRowWorker, "en")).toThrow();
  });

  it("gerçek Python XLSX üzerinde temelsiz iddiaları reddeder ve özgün çalışma sayfasını korur", async () => {
    // 3. Gerçek Python çok sayfalı XLSX ("Support" sayfası + "Out of scope"):
    const ExcelJS = createRequire(resolve("functions/package.json"))("exceljs");
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Out of scope").addRows([["Team", "Amount"], ["Other", 999999]]);
    wb.addWorksheet("Support").addRows([["Team", "Amount"], ["A", 10], ["A", 20], ["B", 90]]);
    const supportBytes = Buffer.from(await wb.xlsx.writeBuffer());
    const supportSelection: TableSelection = { sheet: "Support", valueColumn: 1, groupColumn: 0, aggregation: "mean", numberFormat: "plain", unit: "EUR" };
    const supportRun = runPythonWorker(supportBytes, "support-teams.xlsx", supportSelection);
    expect(supportRun.status).toBe(0);
    const supportWorker = workerResultSchema.parse(supportRun.body.result);
    expect(supportWorker.scope.sheet).toBe("Support");
    expect(supportWorker.metrics.find(m => m.id === "aggregate")?.value).toBe(40);

    // 3a. Hedefte "performance" geçse bile Amount ölçümünde performans farkı iddiası reddedilir (tek çağrı).
    const enPerfPacket = createTabularPacket("py-en-perf", "Evaluate team performance from recorded amounts.", supportWorker, "en");
    const badEnGen = vi.fn<GeminiGenerate>(async () => JSON.stringify({
      summary: [{ text: "The teams show performance differences.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Team comparison", text: "Team B has a higher recorded average than team A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Only recorded Amount averages are available."],
    }));
    await expect(interpretTable(enPerfPacket, "en", badEnGen)).rejects.toThrow(/performance/i);
    expect(badEnGen).toHaveBeenCalledTimes(1);

    // 3b. Support sayfasının Arapça metinde "ورقة الدعم" diye çevrilmesi reddedilir (tek çağrı).
    const arSupportPacket = createTabularPacket("py-ar-support", "Compare team averages on Support.", supportWorker, "ar");
    const badArGen = vi.fn<GeminiGenerate>(async () => JSON.stringify({
      summary: [{ text: "يعرض الملخص متوسط المبالغ في ورقة الدعم.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "مقارنة المجموعات", text: "متوسط B أعلى من متوسط A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["البيانات تقتصر على الورقة المحددة."],
    }));
    await expect(interpretTable(arSupportPacket, "ar", badArGen)).rejects.toThrow(/worksheet/i);
    expect(badArGen).toHaveBeenCalledTimes(1);

    // 3c. Güvenli nötr anlatım geçer ve arayüzde gerçek "Support", "A" ve "B" kimlikleri korunur.
    const neutralGen = vi.fn<GeminiGenerate>(async () => JSON.stringify({
      summary: [{ text: "يعرض الملخص متوسط المبالغ المسجلة في ورقة العمل المحددة فقط.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "ملخص القياس", text: "تختلف المتوسطات المسجلة بين المجموعات ضمن النطاق المحدد.", metricIds: ["aggregate"] }],
      recommendations: [],
      limitations: ["لا تقيس هذه المبالغ الأداء التشغيلي."],
    }));
    const neutralResult = await interpretTable(arSupportPacket, "ar", neutralGen);
    expect(neutralGen).toHaveBeenCalledTimes(1);
    setLocale("ar");
    const view = render(createElement(AdaptiveReport, {
      result: neutralResult,
      sources: [supportWorker.document],
      featuredMetricIds: ["aggregate", "rows"],
      translateContent: false,
      compactMetrics: false,
    }));
    expect(view.getByTestId("chart-groups").textContent).toBe("EUR:B=90,A=15");
    expect(neutralResult.metrics.find(m => m.id === "aggregate")?.evidence[0].locator.sheet).toBe("Support");
    view.unmount();
  });
});
