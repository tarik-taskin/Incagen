import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { GeminiGenerate } from "./gemini";
import { createTabularPacket, interpretTable, analysisFingerprint } from "./tabular-result";
import type { WorkerResult, TableSelection } from "./tabular-contract";

const selection: TableSelection = { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "en", unit: "USD" };
const evidence = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 3 } }];
const worker: WorkerResult = {
  version: 1, document: { version: 1, sourceId: "file-0", fileName: "sales.csv", sha256: "a".repeat(64), extension: "csv", detectedMime: "text/csv", category: "Tablo", parserVersion: "test", metadata: {}, warnings: [], chunks: [{ id: "file-0:table:0001", kind: "table", locator: evidence[0].locator, table: { columns: ["Channel", "Amount"], rows: [["Web", "10.10"], ["Store", "20.20"]] } }] },
  metrics: [{ id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 2, evidence }, { id: "aggregate", labelKey: "sum", methodKey: "sum", unit: "USD", value: 30.3, evidence }, { id: "group-1", label: "Web", methodKey: "sum", unit: "USD", value: 10.1, evidence }, { id: "group-2", label: "Store", methodKey: "sum", unit: "USD", value: 20.2, evidence }],
  points: [{ label: "Store", metricId: "group-2", value: 20.2 }, { label: "Web", metricId: "group-1", value: 10.1 }],
  scope: { rows: 2, emptyRows: 0, groups: 2, sheet: null, measure: "Amount", group: "Channel", selection },
};
const narrative = { summary: [{ text: "Store leads the selected measure.", metricIds: ["group-2"] }], findings: [{ id: "finding-1", title: "A concentration worth reviewing", text: "Compare the underlying drivers before changing investment.", metricIds: ["aggregate", "group-2"] }], recommendations: [{ id: "action-1", action: "Review the supporting records with the commercial team.", basisFindingIds: ["finding-1"] }], limitations: ["Costs and campaign effects are outside the source scope."] };

describe("real table result boundary", () => {
  it.each([
    ["tr", "Seçili çalışma sayfası ölçümü gösterir."],
    ["en", "The selected worksheet shows the measured amount."],
    ["de", "Das ausgewählte Arbeitsblatt zeigt den gemessenen Betrag."],
    ["es", "La hoja de trabajo seleccionada contiene los importes."],
    ["zh", "在所选工作表中，选定行没有空白行。"],
    ["ar", "تعرض ورقة العمل المحددة المبلغ المقاس."],
  ] as const)("rejects an unsupported active worksheet in %s CSV prose", async (locale, text) => {
    const packet = createTabularPacket("csv", "Compare by channel.", worker, locale);
    const generate = vi.fn<GeminiGenerate>(async () => JSON.stringify({ ...narrative, summary: [{ text, metricIds: ["aggregate"] }] }));
    await expect(interpretTable(packet, locale, generate)).rejects.toMatchObject({ reason: "unsupported-worksheet" });
    expect(generate.mock.calls[0][0].system).toContain("There is no worksheet in this source.");
  });

  it("hydrates exact metrics and source anchors instead of accepting model calculations", async () => {
    const packet = createTabularPacket("analysis-1", "Compare revenue by channel", worker, "en");
    const result = await interpretTable(packet, "en", async () => JSON.stringify(narrative));
    expect(result.metrics.find(metric => metric.id === "aggregate")!.value).toBe(30.3);
    expect(result.summary[0].evidence).toEqual(evidence);
    expect(result.charts).toHaveLength(1);
    expect(result.findings.at(-1)?.kind).toBe("observation");
  });
  it.each([["tr", "Turkish"], ["en", "English"], ["de", "German"], ["es", "Spanish"], ["zh", "Simplified Chinese"], ["ar", "Arabic"]] as const)(
    "sends the explicit language and a compact, measured data projection for %s", async (locale, language) => {
      const table = structuredClone(worker);
      table.document.chunks[0].table!.rows[0][0] = "PRIVATE RAW CELL";
      const packet = createTabularPacket("private-analysis-id", "收入和服务", table, locale);
      const generate = vi.fn<GeminiGenerate>(async () => JSON.stringify(narrative));
      const result = await interpretTable(packet, locale, generate);
      const prompt = generate.mock.calls[0][0].prompt;
      expect(JSON.parse(prompt)).toMatchObject({ language, objective: "收入和服务", scope: {
        measure: "Amount", group: "Channel", rows: 2, emptyRows: 0, aggregation: "sum", unit: "USD",
      } });
      expect(prompt).not.toMatch(/PRIVATE RAW CELL|sales\.csv|private-analysis-id|file-0|rowStart/);
      expect(prompt).not.toContain(worker.document.sha256);
      expect(packet.inputBytes).toBe(Buffer.byteLength(prompt, "utf8"));
      expect(packet.inputBytes).toBeGreaterThan(prompt.length);
      expect(result.summary[0].evidence).toEqual(evidence);
    },
  );
  it("accepts a source larger than the old prompt cap without sending its cells", async () => {
    const table = structuredClone(worker);
    const rows = Array.from({ length: 600 }, () => ["敏".repeat(180), "150.20"]);
    table.document.chunks[0].table!.rows = rows;
    const chunk = table.document.chunks[0];
    chunk.locator = { ...chunk.locator, rowEnd: rows.length + 1 };
    table.scope.rows = rows.length;
    table.metrics[0].value = rows.length;
    expect(Buffer.byteLength(JSON.stringify(rows))).toBeGreaterThan(256 * 1024);
    const packet = createTabularPacket("a", "Review the computed measure", table, "en");
    expect(packet.inputBytes).toBeLessThan(2048);
    expect(packet.prompt).not.toContain("敏");
    const result = await interpretTable(packet, "en", async () => JSON.stringify(narrative));
    expect(result.metrics[0].value).toBe(rows.length);
    expect(result.summary[0].evidence).toEqual(evidence);
  });
  it("limits the provider and local narrative to verified metric IDs and three model findings", async () => {
    const packet = createTabularPacket("a", "Compare", worker, "en");
    const generate = vi.fn<GeminiGenerate>(async () => JSON.stringify(narrative));
    await interpretTable(packet, "en", generate);
    const schema = JSON.stringify(generate.mock.calls[0][0].schema);
    expect(schema).toContain('"enum":["rows","aggregate","group-1","group-2"]');
    const findings = [1, 2, 3, 4].map(index => ({ ...narrative.findings[0], id: `finding-${index}` }));
    await expect(interpretTable(packet, "en", async () => JSON.stringify({ ...narrative, findings }))).rejects.toThrow();
    await expect(interpretTable(packet, "de", generate)).rejects.toThrow("Mismatched report locale");
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it.each(["The total is 999 dollars.", "الإجمالي ٩٩٩", "There are ２ records."])("rejects unverified numeric prose: %s", async text => {
    await expect(interpretTable(createTabularPacket("a", "Compare", worker, "en"), "en", async () => JSON.stringify({ ...narrative, summary: [{ text, metricIds: ["aggregate"] }] }))).rejects.toMatchObject({ reason: "number-in-prose" });
  });

  it("separates malformed JSON and schema rejection without retaining provider text", async () => {
    const packet = createTabularPacket("a", "Compare", worker, "es");
    for (const [response, reason] of [
      ["synthetic invalid JSON", "invalid-json"],
      [JSON.stringify({ summary: "synthetic invalid structure" }), "invalid-structure"],
    ]) {
      await expect(interpretTable(packet, "es", async () => response)).rejects.toMatchObject({ reason });
      try {
        await interpretTable(packet, "es", async () => response);
      } catch (error) {
        expect(String(error)).not.toContain("synthetic");
        expect(JSON.stringify(error)).toBe(JSON.stringify({ reason }));
      }
    }
  });
  it("rejects invented metric IDs, calculations and detached recommendation IDs", async () => {
    const packet = createTabularPacket("a", "Compare", worker, "en");
    for (const response of [
      { ...narrative, summary: [{ text: "Unsupported conclusion", metricIds: ["invented"] }] },
      { ...narrative, metrics: [{ id: "aggregate", value: 999 }] },
      { ...narrative, recommendations: [{ id: "action-1", action: "Do this", basisFindingIds: ["missing"] }] },
    ]) await expect(interpretTable(packet, "en", async () => JSON.stringify(response))).rejects.toThrow();
  });
  it("rejects corrupt calculation evidence and ledger dimensions", () => {
    const corrupted = structuredClone(worker); corrupted.metrics[1].evidence[0].sha256 = "b".repeat(64);
    expect(() => createTabularPacket("a", "Compare", corrupted, "en")).toThrow();
    expect(() => createTabularPacket("a", "Compare", { ...worker, scope: { ...worker.scope, rows: 99 } }, "en")).toThrow();
  });
  it("binds idempotency to exact source, semantic selection and result language", () => {
    const key = analysisFingerprint("a", "file-0", selection, "en");
    expect(analysisFingerprint("a", "file-0", { ...selection }, "en")).toBe(key);
    expect(analysisFingerprint("a", "file-0", { ...selection, numberFormat: "tr" }, "en")).not.toBe(key);
    expect(analysisFingerprint("a", "file-0", selection, "de")).not.toBe(key);
  });

  it("rejects semantic drift observed in live 6e972d8 reports: performance attribution, broad completeness, translated/ordinal group IDs, and translated sheet names", async () => {
    const csvSelection: TableSelection = { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "USD" };
    const csvEvAll = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 5 } }];
    const csvEvCloud = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 3 } }];
    const csvEvCons = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 4, rowEnd: 5 } }];
    const csvWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "synthetic-service-revenue.csv", sha256: "a".repeat(64), extension: "csv",
        detectedMime: "text/csv", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: {}, warnings: [],
        chunks: [{ id: "file-0:table:0001", kind: "table", locator: { section: "table", rowStart: 2, rowEnd: 5 }, table: { columns: ["Service", "NetRevenue"], rows: [["Cloud", "12000.10"], ["Cloud", "-500.10"], ["Consulting", "5000.20"], ["Consulting", "2500.30"]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 4, evidence: csvEvAll },
        { id: "aggregate", labelKey: "sum", methodKey: "sum", unit: "USD", value: 19000.5, evidence: csvEvAll },
        { id: "group-1", label: "Cloud", methodKey: "sum", unit: "USD", value: 11500, evidence: csvEvCloud },
        { id: "group-2", label: "Consulting", methodKey: "sum", unit: "USD", value: 7500.5, evidence: csvEvCons },
      ],
      points: [{ label: "Cloud", metricId: "group-1", value: 11500 }, { label: "Consulting", metricId: "group-2", value: 7500.5 }],
      scope: { rows: 4, emptyRows: 0, groups: 2, sheet: null, measure: "NetRevenue", group: "Service", selection: csvSelection },
    };

    const xlsxSelection: TableSelection = { sheet: "Services", valueColumn: 1, groupColumn: 0, aggregation: "mean", numberFormat: "plain", unit: "EUR" };
    const xlsxEvAll = [{ sourceId: "file-0", sha256: "b".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Services", rowStart: 2, rowEnd: 4 } }];
    const xlsxEvA = [{ sourceId: "file-0", sha256: "b".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Services", rowStart: 2, rowEnd: 3 } }];
    const xlsxEvB = [{ sourceId: "file-0", sha256: "b".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Services", rowStart: 4, rowEnd: 4 } }];
    const xlsxWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "synthetic-service-teams.xlsx", sha256: "b".repeat(64), extension: "xlsx",
        detectedMime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: { sheets: 2 }, warnings: [],
        chunks: [{ id: "file-0:sheet-2:table:0001", kind: "table", locator: { sheet: "Services", rowStart: 2, rowEnd: 4 }, table: { columns: ["Team", "Amount"], rows: [["A", 10], ["A", 20], ["B", 90]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 3, evidence: xlsxEvAll },
        { id: "aggregate", labelKey: "mean", methodKey: "mean", unit: "EUR", value: 40, evidence: xlsxEvAll },
        { id: "group-1", label: "A", methodKey: "mean", unit: "EUR", value: 15, evidence: xlsxEvA },
        { id: "group-2", label: "B", methodKey: "mean", unit: "EUR", value: 90, evidence: xlsxEvB },
      ],
      points: [{ label: "B", metricId: "group-2", value: 90 }, { label: "A", metricId: "group-1", value: 15 }],
      scope: { rows: 3, emptyRows: 0, groups: 2, sheet: "Services", measure: "Amount", group: "Team", selection: xlsxSelection },
    };

    // 1. EN XLSX: Amount farkından performans çıkarımı reddedilir (6e972d8 en-xlsx-result.json bulgusu).
    const enPacket = createTabularPacket("en-1", "Compare the unweighted average amount per team on the Services worksheet.", xlsxWorker, "en");
    await expect(interpretTable(enPacket, "en", async () => JSON.stringify({
      summary: [{ text: "The Services worksheet records provide average amounts across team A and team B.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Team averages", text: "Team B has a higher average amount than team A.", metricIds: ["aggregate", "group-1", "group-2"] }],
      recommendations: [{ id: "action-1", action: "Collect additional performance and contextual metrics before attributing performance differences between teams.", basisFindingIds: ["finding-1"] }],
      limitations: ["Only recorded Amount averages are available."],
    }))).rejects.toThrow(/performance/i);

    // 2. ZH CSV: "记录完整" ile veri kümesinin tamamı eksiksiz iddiası reddedilir.
    const zhPacket = createTabularPacket("zh-1", "Compare recorded net revenue across service lines.", csvWorker, "zh");
    await expect(interpretTable(zhPacket, "zh", async () => JSON.stringify({
      summary: [{ text: "所选记录涵盖 Cloud 与 Consulting 两个服务线。", metricIds: ["rows", "aggregate"] }],
      findings: [
        { id: "finding-1", title: "服务线对比", text: "Cloud 的汇总金额高于 Consulting。", metricIds: ["group-1", "group-2"] },
        { id: "finding-2", title: "记录完整度", text: "纳入统计的记录完整且无空行，形成了对应的整体汇总指标。", metricIds: ["rows", "aggregate"] },
      ],
      recommendations: [],
      limitations: ["缺少成本数据，无法评估盈利能力。"],
    }))).rejects.toThrow(/completeness/i);

    // 3. ZH CSV: Cloud/Consulting grup kimliklerini çevirip özgün adları düşürmek reddedilir.
    await expect(interpretTable(zhPacket, "zh", async () => JSON.stringify({
      summary: [{ text: "所选记录涵盖两个服务线。", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "服务线分布", text: "根据记录数据，云服务与咨询服务均有汇总金额，其中云服务高于咨询服务。", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["缺少成本数据，无法评估盈利能力。"],
    }))).rejects.toThrow(/group label/i);

    // 4. ZH CSV: "净收入" kârlılık/net gelir muğlaklığı reddedilir; özgün NetRevenue veya 所选指标 istenir.
    await expect(interpretTable(zhPacket, "zh", async () => JSON.stringify({
      summary: [{ text: "所选记录涵盖 Cloud 与 Consulting。", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "服务线分布", text: "Cloud 的汇总金额高于 Consulting。", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["当前数据仅包含净收入汇总指标，缺少成本数据。"],
    }))).rejects.toThrow(/measure label/i);

    // 5. AR XLSX: "الفريق الأول/الثاني" sıralı adlandırması ve A/B kimliklerinin kaybolması reddedilir.
    const arPacket = createTabularPacket("ar-1", "Compare the unweighted average amount per team on the Services worksheet.", xlsxWorker, "ar");
    await expect(interpretTable(arPacket, "ar", async () => JSON.stringify({
      summary: [{ text: "يوضح الملخص متوسط المبالغ في ورقة Services.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "مقارنة المتوسطات", text: "سجل الفريق الثاني متوسط مبالغ أعلى مقارنة بمتوسط الفريق الأول وفق السجلات المرصودة.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["لا تتوفر بيانات إضافية لتفسير الاختلاف."],
    }))).rejects.toThrow(/group label/i);

    // 6. AR XLSX: "Services" çalışma sayfası adının "ورقة الخدمات" diye çevrilmesi reddedilir.
    await expect(interpretTable(arPacket, "ar", async () => JSON.stringify({
      summary: [{ text: "يوضح الملخص متوسط المبالغ في ورقة الخدمات.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "مقارنة المتوسطات", text: "جاء متوسط مبالغ الفريق B أعلى من متوسط الفريق A وفق السجلات المرصودة.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["لا تتوفر بيانات إضافية لتفسير الاختلاف."],
    }))).rejects.toThrow(/worksheet/i);

    // 7. Prompt kapsamında sheet ve metrik başına recordCount taşınır (ham hücre/rowStart/hash sızmadan).
    const parsedEnPrompt = JSON.parse(enPacket.prompt);
    expect(parsedEnPrompt.scope.sheet).toBe("Services");
    expect(parsedEnPrompt.verifiedMetrics).toEqual([
      { id: "rows", label: "Records reviewed", value: 3, unit: "count", recordCount: 3 },
      { id: "aggregate", label: "Measure average", value: 40, unit: "EUR", recordCount: 3 },
      { id: "group-1", label: "A", value: 15, unit: "EUR", recordCount: 2 },
      { id: "group-2", label: "B", value: 90, unit: "EUR", recordCount: 1 },
    ]);
    expect(enPacket.prompt).not.toMatch(/rowStart|file-0|synthetic-service-teams/);

    // 8. Düzeltilmiş 6 dilli (EN/ZH/AR/ES/TR/DE) kaynaklı anlatımlar tüm kapılardan geçer.
    const worksheetProse = (text: string) => ({
      ...narrative,
      summary: [{ text, metricIds: ["aggregate"] }],
      findings: [{ ...narrative.findings[0], metricIds: ["aggregate"] }],
    });
    for (const text of [
      "A different worksheet would need a separate review.",
      "The workbook’s worksheet covers the selected rows.",
      "Further worksheet-level comparisons require additional evidence.",
      'The worksheet named "Services" contains the selected records.',
    ]) {
      const generate = vi.fn<GeminiGenerate>(async () => JSON.stringify(worksheetProse(text)));
      const result = await interpretTable(enPacket, "en", generate);
      expect(result.summary[0].evidence).toEqual(xlsxEvAll);
      expect(generate).toHaveBeenCalledTimes(1);
      expect(generate.mock.calls[0][0].system).toContain("Refer to the selected rows or selected records");
    }
    for (const text of [
      "The Services worksheet and the Operations worksheet were combined.",
      'The worksheet titled "Other Services" contributes to the average.',
      'The worksheet called "Excluded" contributes to the average.',
    ]) {
      const generate = vi.fn<GeminiGenerate>(async () => JSON.stringify(worksheetProse(text)));
      await expect(interpretTable(enPacket, "en", generate)).rejects.toMatchObject({ reason: "translated-worksheet" });
      expect(generate).toHaveBeenCalledTimes(1);
    }
    const namedWorksheet = structuredClone(xlsxWorker);
    const exactName = "Customer Services";
    namedWorksheet.scope.sheet = exactName;
    namedWorksheet.scope.selection.sheet = exactName;
    namedWorksheet.document.chunks[0].locator.sheet = exactName;
    for (const metric of namedWorksheet.metrics) {
      for (const anchor of metric.evidence) anchor.locator.sheet = exactName;
    }
    const namedPacket = createTabularPacket("named-sheet", "Review the selected rows.", namedWorksheet, "en");
    const namedResult = await interpretTable(namedPacket, "en", async () =>
      JSON.stringify(worksheetProse('The worksheet named "Customer Services" contains the selected records.')));
    expect(namedResult.summary[0].evidence[0].locator.sheet).toBe(exactName);

    const enOk = await interpretTable(enPacket, "en", async () => JSON.stringify({
      summary: [{ text: "The selected Services worksheet records show the overall record-weighted average and separate averages for team A and team B.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Recorded amount comparison", text: "Team B has a higher recorded average amount than team A, while team B is based on a single record.", metricIds: ["aggregate", "group-1", "group-2"] }],
      recommendations: [{ id: "action-1", action: "Collect additional contextual data before drawing operational conclusions from the difference in average amounts between team A and team B.", basisFindingIds: ["finding-1"] }],
      limitations: ["Operational drivers cannot be determined from the recorded Amount averages alone."],
    }));
    expect(enOk.metrics.find(m => m.id === "aggregate")?.value).toBe(40);

    const zhOk = await interpretTable(zhPacket, "zh", async () => JSON.stringify({
      summary: [{ text: "所选记录涵盖 Cloud 与 Consulting 两个服务线，得出各组及整体 NetRevenue 汇总金额。", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "服务线汇总金额对比", text: "根据记录数据，Cloud 的所选指标汇总金额高于 Consulting。", metricIds: ["group-1", "group-2"] }],
      recommendations: [{ id: "action-1", action: "结合各服务线的成本支出数据，再开展盈利能力评估。", basisFindingIds: ["finding-1"] }],
      limitations: ["当前仅包含所选指标 NetRevenue 汇总金额，缺少成本数据，无法评估盈利能力。"],
    }));
    expect(zhOk.metrics.find(m => m.id === "aggregate")?.value).toBe(19000.5);

    const arOk = await interpretTable(arPacket, "ar", async () => JSON.stringify({
      summary: [{ text: "يوضح الملخص المتوسط العام للمبالغ في ورقة Services إضافة إلى متوسط الفريق A والفريق B.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "مقارنة متوسط المبالغ", text: "جاء متوسط مبالغ الفريق B أعلى من متوسط الفريق A وفق السجلات المرصودة، ويستند الفريق B إلى سجل واحد.", metricIds: ["group-1", "group-2"] }],
      recommendations: [{ id: "action-1", action: "مراجعة بيانات إضافية لفهم أسباب الاختلاف بين متوسطي الفريقين A وB قبل اتخاذ قرارات تشغيلية.", basisFindingIds: ["finding-1"] }],
      limitations: ["لا تتوفر تفاصيل إضافية لتفسير أسباب الاختلاف بين المبالغ المسجلة."],
    }));
    expect(arOk.metrics.find(m => m.id === "group-2")?.value).toBe(90);

    const esPacket = createTabularPacket("es-1", "Compare the unweighted average amount per team on the Services worksheet.", xlsxWorker, "es");
    const esOk = await interpretTable(esPacket, "es", async () => JSON.stringify({
      summary: [{ text: "Se revisaron los registros seleccionados de la hoja Services para comparar el promedio calculado de cada grupo con el promedio general ponderado por registro.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Diferencia en el promedio calculado", text: "El promedio calculado para el grupo B se sitúa por encima del promedio general y del grupo A; el grupo B se basa en un único registro.", metricIds: ["aggregate", "group-1", "group-2"] }],
      recommendations: [],
      limitations: ["El alcance no contiene datos contextuales para explicar la brecha entre los grupos."],
    }));
    expect(esOk.metrics.find(m => m.id === "aggregate")?.value).toBe(40);
    expect(esOk.metrics.find(m => m.id === "aggregate")?.value).not.toBe(52.5);

    // 9. ES XLSX: genel "hoja Excel" geçerli sayılır; çevrilmiş "hoja de trabajo Servicios", sıralı "primer equipo" ve tamlık iddiası sabit nedenle reddedilir.
    const esGenericSheetOk = await interpretTable(esPacket, "es", async () => JSON.stringify({
      summary: [{ text: "El promedio general pondera cada registro válido en la hoja Services.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Comparación de importes", text: "El equipo B supera al equipo A en el importe promedio medido.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["No se incluyen otras pestañas de la hoja Excel y el conjunto de datos no está completo."],
    }));
    expect(esGenericSheetOk.metrics.find(m => m.id === "aggregate")?.value).toBe(40);

    await expect(interpretTable(esPacket, "es", async () => JSON.stringify({
      summary: [{ text: "El promedio general proviene de la hoja de trabajo Servicios.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Comparación", text: "El equipo B supera al equipo A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Faltan datos de contexto."],
    }))).rejects.toMatchObject({ reason: "translated-worksheet" });

    await expect(interpretTable(esPacket, "es", async () => JSON.stringify({
      summary: [{ text: "Se evalúa la hoja Services.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Comparación", text: "El segundo equipo supera al primer equipo.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Faltan datos de contexto."],
    }))).rejects.toMatchObject({ reason: "missing-group-label" });

    await expect(interpretTable(esPacket, "es", async () => JSON.stringify({
      summary: [{ text: "El conjunto de datos está completo en la hoja Services.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Comparación", text: "El equipo B supera al equipo A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Faltan datos de contexto."],
    }))).rejects.toMatchObject({ reason: "unsupported-completeness" });

    // 10. DE/AR ek tamlık ve genel sayfa adı koruması.
    const dePacket = createTabularPacket("de-1", "Compare the unweighted average amount per team on the Services worksheet.", xlsxWorker, "de");
    const deGenericOk = await interpretTable(dePacket, "de", async () => JSON.stringify({
      summary: [{ text: "Der Gesamtdurchschnitt gewichtet jeden gültigen Eintrag auf Services gleich.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Teamvergleich", text: "Team B liegt im gemessenen Durchschnitt über Team A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Weitere Tabellen im Arbeitsblatt Excel sind nicht enthalten."],
    }));
    expect(deGenericOk.metrics.find(m => m.id === "aggregate")?.value).toBe(40);

    await expect(interpretTable(arPacket, "ar", async () => JSON.stringify({
      summary: [{ text: "مجموعة البيانات كاملة في ورقة Services.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "المقارنة", text: "متوسط الفريق B أعلى من الفريق A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["لا تتوفر بيانات إضافية."],
    }))).rejects.toMatchObject({ reason: "unsupported-completeness" });
  });

  it("handles digit-containing, RTL Arabic, punctuation, and lookalike group labels without breaking numeric prose rules", async () => {
    const ev1 = [{ sourceId: "file-0", sha256: "c".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 2 } }];
    const ev2 = [{ sourceId: "file-0", sha256: "c".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 3, rowEnd: 3 } }];
    const ev3 = [{ sourceId: "file-0", sha256: "c".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 4, rowEnd: 4 } }];
    const evAll = [{ sourceId: "file-0", sha256: "c".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 4 } }];
    const specialWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "mixed-labels.csv", sha256: "c".repeat(64), extension: "csv",
        detectedMime: "text/csv", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: {}, warnings: [],
        chunks: [{ id: "file-0:table:0001", kind: "table", locator: { section: "table", rowStart: 2, rowEnd: 4 }, table: { columns: ["Group", "Amount"], rows: [["Team 1", "100"], ["فريق الشرق", "200"], ["Cloud (US)/A-B", "300"]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 3, evidence: evAll },
        { id: "aggregate", labelKey: "sum", methodKey: "sum", unit: "USD", value: 600, evidence: evAll },
        { id: "group-1", label: "Team 1", methodKey: "sum", unit: "USD", value: 100, evidence: ev1 },
        { id: "group-2", label: "فريق الشرق", methodKey: "sum", unit: "USD", value: 200, evidence: ev2 },
        { id: "group-3", label: "Cloud (US)/A-B", methodKey: "sum", unit: "USD", value: 300, evidence: ev3 },
      ],
      points: [
        { label: "Cloud (US)/A-B", metricId: "group-3", value: 300 },
        { label: "فريق الشرق", metricId: "group-2", value: 200 },
        { label: "Team 1", metricId: "group-1", value: 100 },
      ],
      scope: { rows: 3, emptyRows: 0, groups: 3, sheet: null, measure: "Amount", group: "Group", selection },
    };

    const packet = createTabularPacket("special-1", "Compare totals across groups", specialWorker, "en");
    // Rakam içeren "Team 1" etiketi prose içinde rakam yasak olduğu için zorlanmaz; RTL ve noktalama etiketleri birebir korunur.
    const result = await interpretTable(packet, "en", async () => JSON.stringify({
      summary: [{ text: "The selected table summarizes totals across three groups.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Group comparison", text: "Cloud (US)/A-B leads, followed by فريق الشرق and the remaining numbered team label.", metricIds: ["group-1", "group-2", "group-3"] }],
      recommendations: [],
      limitations: ["Only recorded Amount totals are included."],
    }));
    expect(result.datasets[0].points.map(p => [p.metricId, p.label, p.value])).toEqual([
      ["group-3", "Cloud (US)/A-B", 300],
      ["group-2", "فريق الشرق", 200],
      ["group-1", "Team 1", 100],
    ]);
    // Rakamlı etiketi prose içine yazmaya kalkışan model çıktısı safeText tarafından hâlâ reddedilir.
    await expect(interpretTable(packet, "en", async () => JSON.stringify({
      summary: [{ text: "Team 1 has the lowest total.", metricIds: ["group-1"] }],
      findings: [{ id: "finding-1", title: "Group comparison", text: "Cloud (US)/A-B leads over فريق الشرق.", metricIds: ["group-2", "group-3"] }],
      recommendations: [],
      limitations: ["Only Amount totals are available."],
    }))).rejects.toThrow();
  });

  it("accepts valid Chinese column names, negated completeness caveats, and unspaced CJK+Latin labels while blocking lookalike confusion", async () => {
    const zhCsvEvAll = [{ sourceId: "file-0", sha256: "d".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 5 } }];
    const zhCsvEvCloud = [{ sourceId: "file-0", sha256: "d".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 3 } }];
    const zhCsvEvCons = [{ sourceId: "file-0", sha256: "d".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 4, rowEnd: 5 } }];
    const zhMeasureWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "zh-revenue.csv", sha256: "d".repeat(64), extension: "csv",
        detectedMime: "text/csv", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: {}, warnings: [],
        chunks: [{ id: "file-0:table:0001", kind: "table", locator: { section: "table", rowStart: 2, rowEnd: 5 }, table: { columns: ["服务", "净收入"], rows: [["Cloud", "12000.10"], ["Cloud", "-500.10"], ["Consulting", "5000.20"], ["Consulting", "2500.30"]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 4, evidence: zhCsvEvAll },
        { id: "aggregate", labelKey: "sum", methodKey: "sum", unit: "USD", value: 19000.5, evidence: zhCsvEvAll },
        { id: "group-1", label: "Cloud", methodKey: "sum", unit: "USD", value: 11500, evidence: zhCsvEvCloud },
        { id: "group-2", label: "Consulting", methodKey: "sum", unit: "USD", value: 7500.5, evidence: zhCsvEvCons },
      ],
      points: [{ label: "Cloud", metricId: "group-1", value: 11500 }, { label: "Consulting", metricId: "group-2", value: 7500.5 }],
      scope: { rows: 4, emptyRows: 0, groups: 2, sheet: null, measure: "净收入", group: "服务", selection: { ...selection, numberFormat: "plain" } },
    };

    const packet = createTabularPacket("zh-valid-1", "比较各服务的净收入汇总。", zhMeasureWorker, "zh");
    const validResult = await interpretTable(packet, "zh", async () => JSON.stringify({
      summary: [{ text: "所选净收入列已汇总。", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "分组汇总对比", text: "Cloud高于Consulting。", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["此分析不验证记录完整性。"],
    }));
    expect(validResult.summary[0].text).toBe("所选净收入列已汇总。");
    expect(validResult.findings[0].statements[0].text).toBe("Cloud高于Consulting。");

    // Olumsuz bir ifade ile ayrı bir tamlık iddiası yan yana geldiğinde (且 / and) iddia muaf kalmaz.
    await expect(interpretTable(packet, "zh", async () => JSON.stringify({
      summary: [{ text: "所选净收入列已汇总。", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "分组汇总对比", text: "Cloud高于Consulting。", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["此分析不评估成本且记录完整。"],
    }))).rejects.toThrow(/completeness/i);
    await expect(interpretTable(createTabularPacket("en-conj-1", "Compare totals", worker, "en"), "en", async () => JSON.stringify({
      summary: [{ text: "Store leads the selected measure.", metricIds: ["group-2"] }],
      findings: [{ id: "finding-1", title: "Scope", text: "Costs are not included and the entire dataset is complete.", metricIds: ["rows", "aggregate"] }],
      recommendations: [],
      limitations: ["Costs are unavailable."],
    }))).rejects.toThrow(/completeness/i);

    // Benzer etiketler (Cloud vs Cloud Pro) birbirinin yerine sayılmaz.
    const lookalikeWorker = structuredClone(zhMeasureWorker);
    lookalikeWorker.metrics[3] = { ...lookalikeWorker.metrics[3], label: "Cloud Pro" };
    lookalikeWorker.points = [{ label: "Cloud Pro", metricId: "group-2", value: 7500.5 }, { label: "Cloud", metricId: "group-1", value: 11500 }];
    const lookalikePacket = createTabularPacket("lookalike-1", "Compare groups", lookalikeWorker, "en");
    await expect(interpretTable(lookalikePacket, "en", async () => JSON.stringify({
      summary: [{ text: "The selected column totals were summarized.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Group comparison", text: "Cloud Pro leads in recorded totals.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Only recorded totals are available."],
    }))).rejects.toThrow(/group label/i);

    const lookalikeOk = await interpretTable(lookalikePacket, "en", async () => JSON.stringify({
      summary: [{ text: "The selected column totals were summarized.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Group comparison", text: "Cloud leads over Cloud Pro in recorded totals.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Only recorded totals are available."],
    }));
    expect(lookalikeOk.datasets[0].points.map(point => point.label)).toEqual(["Cloud Pro", "Cloud"]);
  });

  it("enforces evidence boundaries regardless of user objective, single-group references, and arbitrary worksheet names without retrying model calls", async () => {
    const xlsxEvAll = [{ sourceId: "file-0", sha256: "e".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Support", rowStart: 2, rowEnd: 4 } }];
    const xlsxEvA = [{ sourceId: "file-0", sha256: "e".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Support", rowStart: 2, rowEnd: 3 } }];
    const xlsxEvB = [{ sourceId: "file-0", sha256: "e".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Support", rowStart: 4, rowEnd: 4 } }];
    const supportXlsxWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "teams.xlsx", sha256: "e".repeat(64), extension: "xlsx",
        detectedMime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: { sheets: 2 }, warnings: [],
        chunks: [{ id: "file-0:sheet-2:table:0001", kind: "table", locator: { sheet: "Support", rowStart: 2, rowEnd: 4 }, table: { columns: ["Team", "Amount"], rows: [["A", 10], ["A", 20], ["B", 90]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 3, evidence: xlsxEvAll },
        { id: "aggregate", labelKey: "mean", methodKey: "mean", unit: "EUR", value: 40, evidence: xlsxEvAll },
        { id: "group-1", label: "A", methodKey: "mean", unit: "EUR", value: 15, evidence: xlsxEvA },
        { id: "group-2", label: "B", methodKey: "mean", unit: "EUR", value: 90, evidence: xlsxEvB },
      ],
      points: [{ label: "B", metricId: "group-2", value: 90 }, { label: "A", metricId: "group-1", value: 15 }],
      scope: { rows: 3, emptyRows: 0, groups: 2, sheet: "Support", measure: "Amount", group: "Team", selection: { sheet: "Support", valueColumn: 1, groupColumn: 0, aggregation: "mean", numberFormat: "plain", unit: "EUR" } },
    };

    // 1. Kullanıcı amacı "performance" içerse bile Amount ölçümünde performans çıkarımı reddedilir ve ikinci model çağrısı yapılmaz.
    const perfObjPacket = createTabularPacket("perf-obj-1", "Compare team performance across recorded amounts.", supportXlsxWorker, "en");
    const perfGenerate = vi.fn<GeminiGenerate>(async () => JSON.stringify({
      summary: [{ text: "The teams show performance differences.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Group averages", text: "Team B has a higher recorded average than team A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Only recorded Amount averages are available."],
    }));
    await expect(interpretTable(perfObjPacket, "en", perfGenerate)).rejects.toThrow(/performance/i);
    expect(perfGenerate).toHaveBeenCalledTimes(1);

    // 1b. Gruplama başlığı "PerformanceTier" olsa bile ölçüm sütunu Amount iken performans iddiası reddedilir.
    const perfGroupWorker = structuredClone(supportXlsxWorker);
    perfGroupWorker.scope.group = "PerformanceTier";
    const perfGroupPacket = createTabularPacket("perf-group-1", "Compare recorded amounts.", perfGroupWorker, "en");
    const perfGroupGen = vi.fn<GeminiGenerate>(async () => JSON.stringify({
      summary: [{ text: "The teams show performance differences.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Group averages", text: "Team B has a higher recorded average than team A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Only recorded Amount averages are available."],
    }));
    await expect(interpretTable(perfGroupPacket, "en", perfGroupGen)).rejects.toThrow(/performance/i);
    expect(perfGroupGen).toHaveBeenCalledTimes(1);

    // 2. Tek grup referanslı (group-1) Çince ifade özgün Cloud etiketi olmadan reddedilir ve ikinci model çağrısı yapılmaz.
    const csvWorker = structuredClone(worker);
    csvWorker.metrics[2] = { ...csvWorker.metrics[2], label: "Cloud" };
    csvWorker.metrics[3] = { ...csvWorker.metrics[3], label: "Consulting" };
    csvWorker.points = [{ label: "Cloud", metricId: "group-1", value: 10.1 }, { label: "Consulting", metricId: "group-2", value: 20.2 }];
    const singleGroupPacket = createTabularPacket("zh-single-1", "Compare totals by group", csvWorker, "zh");
    const singleGroupGenerate = vi.fn<GeminiGenerate>(async () => JSON.stringify({
      summary: [{ text: "所选记录已汇总。", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "单项汇总", text: "云服务的汇总金额较高。", metricIds: ["group-1"] }],
      recommendations: [],
      limitations: ["当前仅包含所选列金额汇总。"],
    }));
    await expect(interpretTable(singleGroupPacket, "zh", singleGroupGenerate)).rejects.toThrow(/group label/i);
    expect(singleGroupGenerate).toHaveBeenCalledTimes(1);

    // 3. Herhangi bir sayfa adı (Support) Arapça metinde "ورقة الدعم" diye çevrilirse reddedilir ve ikinci model çağrısı yapılmaz.
    const arSupportPacket = createTabularPacket("ar-support-1", "Compare averages on Support sheet", supportXlsxWorker, "ar");
    const arSupportGenerate = vi.fn<GeminiGenerate>(async () => JSON.stringify({
      summary: [{ text: "يوضح الملخص متوسط المبالغ في ورقة الدعم.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "مقارنة المتوسطات", text: "جاء متوسط الفريق B أعلى من الفريق A.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["لا تتوفر بيانات إضافية."],
    }));
    await expect(interpretTable(arSupportPacket, "ar", arSupportGenerate)).rejects.toThrow(/worksheet/i);
    expect(arSupportGenerate).toHaveBeenCalledTimes(1);

    // 4. Nötr kapsam anlatımı geçer; uygulama kesin grup ve sayfa kimliklerini doğrulanmış metrik/kanıt bağından korur.
    const neutralGenerate = vi.fn<GeminiGenerate>(async () => JSON.stringify({
      summary: [{ text: "يوضح الملخص متوسط المبالغ في ورقة العمل المحددة فقط.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "ملخص النطاق", text: "يختلف المتوسط المسجل بين المجموعات ضمن السجلات المحددة.", metricIds: ["aggregate"] }],
      recommendations: [],
      limitations: ["لا تعكس هذه المبالغ الأداء التشغيلي ولا تتوفر بيانات خارج الورقة المحددة."],
    }));
    const neutralResult = await interpretTable(arSupportPacket, "ar", neutralGenerate);
    expect(neutralGenerate).toHaveBeenCalledTimes(1);
    expect(neutralResult.datasets[0].points.map(point => point.label)).toEqual(["B", "A"]);
    expect(neutralResult.metrics.find(m => m.id === "aggregate")?.evidence[0].locator.sheet).toBe("Support");
  });

  it("handles German performance caveats narrowly while rejecting positive, chained, correlative, and limitation claims", async () => {
    const csvEvAll = [{ sourceId: "file-0", sha256: "f".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 5 } }];
    const csvEvCloud = [{ sourceId: "file-0", sha256: "f".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 3 } }];
    const csvEvCons = [{ sourceId: "file-0", sha256: "f".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 4, rowEnd: 5 } }];
    const deCsvWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "synthetic-service-revenue.csv", sha256: "f".repeat(64), extension: "csv",
        detectedMime: "text/csv", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: {}, warnings: [],
        chunks: [{ id: "file-0:table:0001", kind: "table", locator: { section: "table", rowStart: 2, rowEnd: 5 }, table: { columns: ["Service", "NetRevenue"], rows: [["Cloud", "12000.10"], ["Cloud", "-500.10"], ["Consulting", "5000.20"], ["Consulting", "2500.30"]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 4, evidence: csvEvAll },
        { id: "aggregate", labelKey: "sum", methodKey: "sum", unit: "USD", value: 19000.5, evidence: csvEvAll },
        { id: "group-1", label: "Cloud", methodKey: "sum", unit: "USD", value: 11500, evidence: csvEvCloud },
        { id: "group-2", label: "Consulting", methodKey: "sum", unit: "USD", value: 7500.5, evidence: csvEvCons },
      ],
      points: [{ label: "Cloud", metricId: "group-1", value: 11500 }, { label: "Consulting", metricId: "group-2", value: 7500.5 }],
      scope: { rows: 4, emptyRows: 0, groups: 2, sheet: null, measure: "NetRevenue", group: "Service", selection: { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "USD" } },
    };
    const dePacket = createTabularPacket("de-csv-1", "Vergleiche NetRevenue zwischen Cloud und Consulting.", deCsvWorker, "de");
    const baseDe = {
      summary: [{ text: "Die ausgewählten Zeilen fassen NetRevenue für Cloud und Consulting zusammen.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Umsatzvergleich", text: "Cloud weist eine höhere NetRevenue-Summe auf als Consulting.", metricIds: ["group-1", "group-2"] }],
      recommendations: [{ id: "action-1", action: "Weitere Kostendaten ergänzen, bevor operative Schlüsse gezogen werden.", basisFindingIds: ["finding-1"] }],
      limitations: ["Kostendaten sind im ausgewählten Auszug nicht enthalten."],
    };

    // 11 & 14 & 17: Geçerli Almanca olumsuz "eldeki veriden çıkarılamaz" uyarısı özet, bulgu, öneri ve sınırlamada kabul edilir.
    const validCaveat = "Aus diesen Werten lassen sich keine Leistungsunterschiede ableiten.";
    for (const payload of [
      { ...baseDe, summary: [{ text: `${baseDe.summary[0].text} ${validCaveat}`, metricIds: ["rows", "aggregate"] }] },
      { ...baseDe, findings: [{ ...baseDe.findings[0], text: `${baseDe.findings[0].text} ${validCaveat}` }] },
      { ...baseDe, recommendations: [{ ...baseDe.recommendations[0], action: `Kostendaten prüfen, da sich aus diesen Werten keine Leistungsunterschiede ableiten lassen.` }] },
      { ...baseDe, limitations: [validCaveat] },
      { ...baseDe, limitations: ["„Aus diesen Werten lassen sich keine Leistungsunterschiede ableiten.“"] },
    ]) {
      const result = await interpretTable(dePacket, "de", async () => JSON.stringify(payload));
      expect(result.metrics.find(m => m.id === "aggregate")?.value).toBe(19000.5);
    }

    // 12, 15, 16, 17, 18, 27: Olumlu iddia, ardışık olumlu cümle, "nicht nur … sondern auch", kanıtsız eşitlik iddiası, Unicode tırnak/sınır ve sınırlamadaki hüküm reddedilir.
    const rejectedPayloads = [
      { ...baseDe, summary: [{ text: "Diese Werte zeigen klare Leistungsunterschiede zwischen Cloud und Consulting.", metricIds: ["rows", "aggregate"] }] },
      { ...baseDe, findings: [{ ...baseDe.findings[0], text: "Cloud erzielt eine höhere Leistung als Consulting." }] },
      { ...baseDe, recommendations: [{ ...baseDe.recommendations[0], action: "Die Leistungsunterschiede zwischen Cloud und Consulting gezielt ausbauen." }] },
      { ...baseDe, summary: [{ text: `${validCaveat} Cloud zeigt jedoch eine höhere Leistung als Consulting.`, metricIds: ["rows", "aggregate"] }] },
      { ...baseDe, summary: [{ text: `${validCaveat} — „Cloud zeigt eine höhere Leistung als Consulting.“`, metricIds: ["rows", "aggregate"] }] },
      { ...baseDe, summary: [{ text: "Aus diesen Werten lassen sich nicht nur Umsatz-, sondern auch Leistungsunterschiede ableiten.", metricIds: ["rows", "aggregate"] }] },
      { ...baseDe, summary: [{ text: "Aus diesen Werten lassen sich nicht nur Umsatzunterschiede sondern auch Leistungsunterschiede ableiten.", metricIds: ["rows", "aggregate"] }] },
      { ...baseDe, summary: [{ text: "Die Werte zeigen keine Leistungsunterschiede zwischen Cloud und Consulting.", metricIds: ["rows", "aggregate"] }] },
      { ...baseDe, limitations: ["Cloud zeigt eine höhere Leistung als Consulting, obwohl Kostendaten fehlen."] },
    ];
    for (const payload of rejectedPayloads) {
      await expect(interpretTable(dePacket, "de", async () => JSON.stringify(payload))).rejects.toMatchObject({ reason: "unsupported-performance" });
    }

    // 13: Gerçek performans ölçümü ("Leistung") seçildiğinde olumlu performans ifadesi geçer ve metrik kanıtları korunur.
    const perfWorker = structuredClone(deCsvWorker);
    perfWorker.scope.measure = "Leistung";
    perfWorker.document.chunks[0].table!.columns = ["Service", "Leistung"];
    const perfPacket = createTabularPacket("de-perf-1", "Vergleiche die gemessene Leistung zwischen Cloud und Consulting.", perfWorker, "de");
    const perfResult = await interpretTable(perfPacket, "de", async () => JSON.stringify({
      ...baseDe,
      summary: [{ text: "Zwischen Cloud und Consulting bestehen gemessene Leistungsunterschiede.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Leistungsvergleich", text: "Cloud weist eine höhere Leistung auf als Consulting.", metricIds: ["group-1", "group-2"] }],
    }));
    expect(perfResult.metrics.find(m => m.id === "aggregate")?.value).toBe(19000.5);
    expect(perfResult.metrics.find(m => m.id === "group-1")?.evidence).toEqual(csvEvCloud);
    expect(perfResult.metrics.find(m => m.id === "group-2")?.evidence).toEqual(csvEvCons);
  });

  it("enforces six-language grounding matrix, Unicode clause boundaries, and strict model output contract", async () => {
    const csvEvAll = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 5 } }];
    const csvEvCloud = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 3 } }];
    const csvEvCons = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 4, rowEnd: 5 } }];
    const csvWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "synthetic-service-revenue.csv", sha256: "a".repeat(64), extension: "csv",
        detectedMime: "text/csv", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: {}, warnings: [],
        chunks: [{ id: "file-0:table:0001", kind: "table", locator: { section: "table", rowStart: 2, rowEnd: 5 }, table: { columns: ["Service", "NetRevenue"], rows: [["Cloud", "12000.10"], ["Cloud", "-500.10"], ["Consulting", "5000.20"], ["Consulting", "2500.30"]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 4, evidence: csvEvAll },
        { id: "aggregate", labelKey: "sum", methodKey: "sum", unit: "USD", value: 19000.5, evidence: csvEvAll },
        { id: "group-1", label: "Cloud", methodKey: "sum", unit: "USD", value: 11500, evidence: csvEvCloud },
        { id: "group-2", label: "Consulting", methodKey: "sum", unit: "USD", value: 7500.5, evidence: csvEvCons },
      ],
      points: [{ label: "Cloud", metricId: "group-1", value: 11500 }, { label: "Consulting", metricId: "group-2", value: 7500.5 }],
      scope: { rows: 4, emptyRows: 0, groups: 2, sheet: null, measure: "NetRevenue", group: "Service", selection: { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "USD" } },
    };

    // 21: Türkçe CSV'de gelir ve operasyonel performans ayrımı (geçerli gelir karşılaştırması kabul, performans iddiası ret).
    const trPacket = createTabularPacket("tr-matrix-1", "Hizmet bazında NetRevenue toplamlarını karşılaştır.", csvWorker, "tr");
    const trOk = await interpretTable(trPacket, "tr", async () => JSON.stringify({
      summary: [{ text: "Seçilen tablo Cloud ve Consulting için NetRevenue toplamlarını özetler.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Gelir dağılımı", text: "Cloud toplam NetRevenue tutarı Consulting toplamından yüksektir.", metricIds: ["group-1", "group-2"] }],
      recommendations: [{ id: "action-1", action: "Operasyonel kararlar öncesinde maliyet ve kapasite kayıtlarını ekleyin.", basisFindingIds: ["finding-1"] }],
      limitations: ["Bu verilerden operasyonel performans farkı çıkarılamaz."],
    }));
    expect(trOk.metrics.find(m => m.id === "aggregate")?.value).toBe(19000.5);
    await expect(interpretTable(trPacket, "tr", async () => JSON.stringify({
      summary: [{ text: "Cloud daha yüksek performans göstermektedir.", metricIds: ["group-1", "group-2"] }],
      findings: [{ id: "finding-1", title: "Gelir dağılımı", text: "Cloud toplamı Consulting toplamından yüksektir.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Maliyet verisi eksik."],
    }))).rejects.toMatchObject({ reason: "unsupported-performance" });
    await expect(interpretTable(trPacket, "tr", async () => JSON.stringify({
      summary: [{ text: "Seçilen tablo özetlendi.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Performans farkı", text: "Cloud ile Consulting arasında belirgin performans farkı vardır.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Maliyet verisi eksik."],
    }))).rejects.toMatchObject({ reason: "unsupported-performance" });
    await expect(interpretTable(trPacket, "tr", async () => JSON.stringify({
      summary: [{ text: "Seçilen tablo özetlendi.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Gelir dağılımı", text: "Cloud toplamı Consulting toplamından yüksektir.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Cloud daha yüksek performans gösteriyor, ancak maliyet verisi eksiktir."],
    }))).rejects.toMatchObject({ reason: "unsupported-performance" });

    // 23 & 27: Almanca CSV'de grup adları korunur; Unicode tırnaklar ve cümle sınırları kapsam kısıtı ile iddiayı karıştırmaz.
    const dePacket = createTabularPacket("de-matrix-1", "NetRevenue nach Service vergleichen.", csvWorker, "de");
    await expect(interpretTable(dePacket, "de", async () => JSON.stringify({
      summary: [{ text: "Die ausgewählten Zeilen fassen NetRevenue zusammen.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Vergleich", text: "Der erste Dienst übertrifft den zweiten Dienst deutlich.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Kostendaten fehlen."],
    }))).rejects.toMatchObject({ reason: "missing-group-label" });
    await expect(interpretTable(dePacket, "de", async () => JSON.stringify({
      summary: [{ text: "Die ausgewählten Zeilen zeigen Cloud und Consulting.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Vergleich", text: "«Aus diesen Werten lassen sich keine Leistungsunterschiede ableiten»; Cloud weist jedoch eine bessere Leistung auf.", metricIds: ["group-1", "group-2"] }],
      recommendations: [],
      limitations: ["Kostendaten fehlen."],
    }))).rejects.toMatchObject({ reason: "unsupported-performance" });

    // 29 & 30: Model metrik değeri/birim/konum enjekte edemez; bozuk JSON, bilinmeyen metrik ve geçersiz öneri dayanağı reddedilir.
    for (const [badResponse, expectedReason] of [
      ["{broken json", "invalid-json"],
      [JSON.stringify({ ...narrative, metrics: [{ id: "aggregate", value: 1, unit: "EUR", evidence }] }), "invalid-structure"],
      [JSON.stringify({ ...narrative, summary: [{ text: "Unknown metric reference.", metricIds: ["not-a-metric"] }] }), "invalid-structure"],
      [JSON.stringify({ ...narrative, recommendations: [{ id: "action-1", action: "Check context.", basisFindingIds: ["finding-3"] }] }), "invalid-result"],
    ] as const) {
      const enPacket = createTabularPacket("contract-1", "Compare totals", worker, "en");
      await expect(interpretTable(enPacket, "en", async () => badResponse)).rejects.toMatchObject({ reason: expectedReason });
    }
  });

  it("distinguishes Chinese post-negated and verification-needed completeness caveats from broad, correlative, and unrelated-negation claims", async () => {
    const csvEvAll = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 5 } }];
    const csvEvCloud = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 2, rowEnd: 3 } }];
    const csvEvCons = [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "file-0:table:0001", locator: { section: "table", rowStart: 4, rowEnd: 5 } }];
    const zhCsvWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "synthetic-service-revenue.csv", sha256: "a".repeat(64), extension: "csv",
        detectedMime: "text/csv", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: {}, warnings: [],
        chunks: [{ id: "file-0:table:0001", kind: "table", locator: { section: "table", rowStart: 2, rowEnd: 5 }, table: { columns: ["Service", "NetRevenue"], rows: [["Cloud", "12000.10"], ["Cloud", "-500.10"], ["Consulting", "5000.20"], ["Consulting", "2500.30"]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 4, evidence: csvEvAll },
        { id: "aggregate", labelKey: "sum", methodKey: "sum", unit: "USD", value: 19000.5, evidence: csvEvAll },
        { id: "group-1", label: "Cloud", methodKey: "sum", unit: "USD", value: 11500, evidence: csvEvCloud },
        { id: "group-2", label: "Consulting", methodKey: "sum", unit: "USD", value: 7500.5, evidence: csvEvCons },
      ],
      points: [{ label: "Cloud", metricId: "group-1", value: 11500 }, { label: "Consulting", metricId: "group-2", value: 7500.5 }],
      scope: { rows: 4, emptyRows: 0, groups: 2, sheet: null, measure: "NetRevenue", group: "Service", selection: { sheet: null, valueColumn: 1, groupColumn: 0, aggregation: "sum", numberFormat: "plain", unit: "USD" } },
    };
    const zhPacket = createTabularPacket("zh-completeness-1", "Compare recorded net revenue across service lines.", zhCsvWorker, "zh");
    const baseZh = {
      summary: [{ text: "所选记录汇总了 Cloud 与 Consulting 的 NetRevenue 金额。", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "服务线金额对比", text: "Cloud 的 NetRevenue 汇总高于 Consulting。", metricIds: ["group-1", "group-2"] }],
      recommendations: [{ id: "action-1", action: "补充成本数据后再评估盈利能力。", basisFindingIds: ["finding-1"] }],
      limitations: ["缺少成本与费用信息。"],
    };

    // 13, 14, 18, 19, 24, 25: Sonradan olumsuzlanan ve doğrulama gerektiren Çince kapsam kısıtları tüm alanlarda kabul edilir.
    const validCaveats = [
      "记录完整性未获验证。",
      "整个数据集的数据完整性尚未验证。",
      "仍需核对记录完整性。",
      "需要进一步核实数据完整性。",
      "此分析不验证记录完整性。",
      "所选行无空白行，但「记录完整性未获验证」。",
      "所选记录未包含空行，仍需核对“记录完整性”。",
    ];
    for (const caveat of validCaveats) {
      for (const payload of [
        { ...baseZh, summary: [{ text: `${baseZh.summary[0].text}${caveat}`, metricIds: ["rows", "aggregate"] }] },
        { ...baseZh, findings: [{ ...baseZh.findings[0], title: caveat }] },
        { ...baseZh, findings: [{ ...baseZh.findings[0], text: `${baseZh.findings[0].text}${caveat}` }] },
        { ...baseZh, recommendations: [{ ...baseZh.recommendations[0], action: caveat }] },
        { ...baseZh, limitations: [caveat] },
      ]) {
        const result = await interpretTable(zhPacket, "zh", async () => JSON.stringify(payload));
        expect(result.metrics.find(m => m.id === "aggregate")?.value).toBe(19000.5);
      }
    }

    // 15, 16, 17, 22, 23, 24: Koşulsuz tamlık, ilgisiz olumsuzluk + tamlık, "不仅记录完整" ve meşru sınır + kesin tamlık her alanda reddedilir.
    const rejectedClaims = [
      "数据全部完整。",
      "记录完整且无空行。",
      "此分析不评估成本，记录完整。",
      "此分析不评估成本记录完整。",
      "未发现空行因此记录完整。",
      "不仅记录完整，而且字段齐全。",
      "不但数据完整而且没有缺失。",
      "记录完整性未获验证，但数据全部完整。",
      "记录完整性未获验证\n数据全部完整。",
      "“记录完整性未获验证”；数据全部完整。",
    ];
    for (const claim of rejectedClaims) {
      for (const payload of [
        { ...baseZh, summary: [{ text: `${baseZh.summary[0].text}${claim}`, metricIds: ["rows", "aggregate"] }] },
        { ...baseZh, findings: [{ ...baseZh.findings[0], title: claim }] },
        { ...baseZh, recommendations: [{ ...baseZh.recommendations[0], action: claim }] },
        { ...baseZh, limitations: [claim] },
      ]) {
        await expect(interpretTable(zhPacket, "zh", async () => JSON.stringify(payload))).rejects.toMatchObject({ reason: "unsupported-completeness" });
      }
    }
  });

  it("distinguishes English epistemic performance caveats across all fields from presupposed, correlative, and unrelated-negation claims on Services XLSX", async () => {
    const xlsxEvAll = [{ sourceId: "file-0", sha256: "b".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Services", rowStart: 2, rowEnd: 4 } }];
    const xlsxEvA = [{ sourceId: "file-0", sha256: "b".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Services", rowStart: 2, rowEnd: 3 } }];
    const xlsxEvB = [{ sourceId: "file-0", sha256: "b".repeat(64), chunkId: "file-0:sheet-2:table:0001", locator: { sheet: "Services", rowStart: 4, rowEnd: 4 } }];
    const servicesWorker: WorkerResult = {
      version: 1,
      document: {
        version: 1, sourceId: "file-0", fileName: "synthetic-service-averages.xlsx", sha256: "b".repeat(64), extension: "xlsx",
        detectedMime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", category: "Tablo", parserVersion: "incagen-python/0.1.0", metadata: { sheets: 2 }, warnings: [],
        chunks: [{ id: "file-0:sheet-2:table:0001", kind: "table", locator: { sheet: "Services", rowStart: 2, rowEnd: 4 }, table: { columns: ["Team", "Amount"], rows: [["Team A", 10], ["Team A", 20], ["Team B", 90]] } }],
      },
      metrics: [
        { id: "rows", labelKey: "rows", methodKey: "count", unit: "count", value: 3, evidence: xlsxEvAll },
        { id: "aggregate", labelKey: "mean", methodKey: "mean", unit: "EUR", value: 40, evidence: xlsxEvAll },
        { id: "group-1", label: "Team A", methodKey: "mean", unit: "EUR", value: 15, evidence: xlsxEvA },
        { id: "group-2", label: "Team B", methodKey: "mean", unit: "EUR", value: 90, evidence: xlsxEvB },
      ],
      points: [{ label: "Team B", metricId: "group-2", value: 90 }, { label: "Team A", metricId: "group-1", value: 15 }],
      scope: { rows: 3, emptyRows: 0, groups: 2, sheet: "Services", measure: "Amount", group: "Team", selection: { sheet: "Services", valueColumn: 1, groupColumn: 0, aggregation: "mean", numberFormat: "plain", unit: "EUR" } },
    };
    const enPacket = createTabularPacket("en-xlsx-perf-1", "Compare recorded service amounts across teams.", servicesWorker, "en");
    const baseEn = {
      summary: [{ text: "The selected records average recorded Amount values for Team A and Team B.", metricIds: ["rows", "aggregate"] }],
      findings: [{ id: "finding-1", title: "Recorded amount averages", text: "Team B has a higher recorded Amount average than Team A, while resting on a single record.", metricIds: ["group-1", "group-2"] }],
      recommendations: [{ id: "action-1", action: "Add cost and workload context before evaluating team outcomes.", basisFindingIds: ["finding-1"] }],
      limitations: ["Only recorded Amount averages from the selected rows are included."],
    };

    // 13, 14, 21, 22, 26: Dar İngilizce epistemik kapsam uyarıları özet, bulgu, öneri ve sınırlamada kabul edilir; Services / 40 EUR / kanıt korunur.
    const validCaveats = [
      "These amounts do not establish differences in performance.",
      "These amounts do not establish performance differences.",
      "Performance differences cannot be inferred from the selected amounts.",
      "These amounts don’t establish performance differences.",
      "No performance advantage can be concluded from the selected amounts.",
      "The source provides no basis for performance differences.",
      "Efficiency levels cannot be determined from recorded amounts alone.",
      "The selected amounts cannot prove higher performance.",
    ];
    for (const caveat of validCaveats) {
      for (const payload of [
        { ...baseEn, summary: [{ text: `${baseEn.summary[0].text} ${caveat}`, metricIds: ["rows", "aggregate"] }] },
        { ...baseEn, findings: [{ ...baseEn.findings[0], text: `${baseEn.findings[0].text} ${caveat}` }] },
        { ...baseEn, recommendations: [{ ...baseEn.recommendations[0], action: `Collect workload context because ${caveat.charAt(0).toLowerCase()}${caveat.slice(1)}` }] },
        { ...baseEn, limitations: [caveat] },
      ]) {
        const result = await interpretTable(enPacket, "en", async () => JSON.stringify(payload));
        expect(result.metrics.find(m => m.id === "aggregate")?.value).toBe(40);
        expect(result.metrics.find(m => m.id === "aggregate")?.unit).toBe("EUR");
        expect(result.metrics.find(m => m.id === "aggregate")?.evidence).toEqual(xlsxEvAll);
        expect(result.metrics.find(m => m.id === "group-1")?.evidence).toEqual(xlsxEvA);
        expect(result.metrics.find(m => m.id === "group-2")?.evidence).toEqual(xlsxEvB);
      }
    }

    // 16, 17, 18, 19, 22, 23, 24: Kanıtsız iddia, varsayılan üstünlük, "not only", "do not doubt", ilgisiz olumsuzluk ve noktalı virgül/satır sonu sonrası iddia her alanda reddedilir.
    const rejectedClaims = [
      "Team B shows higher performance.",
      "Costs are unavailable, and Team B shows higher performance.",
      "Team B's higher performance cannot be attributed to costs.",
      "Team B’s higher performance cannot be attributed to costs.",
      "The higher performance of Team B cannot be explained by costs.",
      "Not only did Team B show higher performance, it also led on efficiency.",
      "We do not doubt that Team B shows higher performance.",
      "Do not ignore Team B's performance advantage.",
      "Without cost data Team B shows higher performance.",
      "Costs are not included so Team B shows higher performance.",
      "Performance differences cannot be inferred from the selected amounts; Team B shows higher performance.",
      "Performance differences cannot be inferred from the selected amounts.\nTeam B shows higher performance.",
    ];
    for (const claim of rejectedClaims) {
      for (const [fieldGroup, payload] of [
        ["summary", { ...baseEn, summary: [{ text: `${baseEn.summary[0].text} ${claim}`, metricIds: ["rows", "aggregate"] }] }],
        ["findings", { ...baseEn, findings: [{ ...baseEn.findings[0], text: `${baseEn.findings[0].text} ${claim}` }] }],
        ["recommendations", { ...baseEn, recommendations: [{ ...baseEn.recommendations[0], action: claim }] }],
        ["limitations", { ...baseEn, limitations: [claim] }],
      ] as const) {
        await expect(interpretTable(enPacket, "en", async () => JSON.stringify(payload))).rejects.toMatchObject({
          reason: "unsupported-performance",
          fieldGroup,
        });
      }
    }

    // 25: Gerçek performans ölçüm sütununda olumlu performans ifadesi geçer; grup adında geçen "Performance" dayanak sayılmaz.
    const realPerfWorker = structuredClone(servicesWorker);
    realPerfWorker.scope.measure = "Performance";
    realPerfWorker.document.chunks[0].table!.columns = ["Team", "Performance"];
    const realPerfPacket = createTabularPacket("en-xlsx-real-perf", "Compare recorded performance.", realPerfWorker, "en");
    const realPerfResult = await interpretTable(realPerfPacket, "en", async () => JSON.stringify({
      ...baseEn,
      summary: [{ text: "Team B shows higher performance than Team A in recorded scores.", metricIds: ["group-1", "group-2"] }],
    }));
    expect(realPerfResult.metrics.find(m => m.id === "aggregate")?.value).toBe(40);

    const perfGroupWorker = structuredClone(servicesWorker);
    perfGroupWorker.scope.group = "Performance";
    const perfGroupPacket = createTabularPacket("en-xlsx-perf-group", "Compare team performance across recorded amounts.", perfGroupWorker, "en");
    await expect(interpretTable(perfGroupPacket, "en", async () => JSON.stringify({
      ...baseEn,
      summary: [{ text: "Team B shows higher performance than Team A.", metricIds: ["group-1", "group-2"] }],
    }))).rejects.toMatchObject({ reason: "unsupported-performance", fieldGroup: "summary" });

    // 35: Sürümlü tasarım ve kontrol (holdout) EN performans vakalarını harici referans dosyasından doğrula.
    const refCases = JSON.parse(readFileSync(new URL("../../../fixtures/analysis-reference/en-performance-cases.v1.json", import.meta.url), "utf8")) as {
      cases: { id: string; holdout: boolean; expected: "accept" | "reject"; expectedReason?: string; text: string }[];
    };
    expect(refCases.cases.filter(item => item.holdout).length).toBeGreaterThanOrEqual(4);
    for (const item of refCases.cases) {
      const payload = { ...baseEn, limitations: [item.text] };
      if (item.expected === "accept") {
        const res = await interpretTable(enPacket, "en", async () => JSON.stringify(payload));
        expect(res.metrics.find(m => m.id === "aggregate")?.value).toBe(40);
      } else {
        await expect(interpretTable(enPacket, "en", async () => JSON.stringify(payload))).rejects.toMatchObject({
          reason: item.expectedReason ?? "unsupported-performance",
          fieldGroup: "limitations",
        });
      }
    }
  });
});
