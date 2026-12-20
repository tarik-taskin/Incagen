import { describe, expect, it } from "vitest";
import { searchReportFindings } from "./report-search";
import type { AiResult } from "../../../functions/src/analysis/result-contract";

const findings: AiResult["findings"] = [
  {
    id: "f1",
    title: "İstanbul Gelir Artışı",
    kind: "observation",
    statements: [{ text: "Net satış yükseldi.", metricIds: ["m1"], evidence: [{ sourceId: "file-0", sha256: "a".repeat(64), chunkId: "c1", locator: {} }] }],
  },
  {
    id: "f2",
    title: "ملاحظة المبيعات",
    kind: "interpretation",
    statements: [{ text: "تغير قناة المتجر.", metricIds: ["m2"], evidence: [{ sourceId: "file-1", sha256: "b".repeat(64), chunkId: "c2", locator: {} }] }],
  },
];

const metrics: AiResult["metrics"] = [
  { id: "m1", label: "Toplam Ciro", unit: "TRY", method: "sum", status: "available", value: 100, evidence: [] },
  { id: "m2", label: "Sipariş Adedi", unit: "adet", method: "count", status: "available", value: 5, evidence: [] },
];

const sources = [
  { sourceId: "file-0", fileName: "satis-ocak.csv" },
  { sourceId: "file-1", fileName: "siparis-subat.xlsx" },
];

describe("searchReportFindings", () => {
  it("matches Turkish dotted I/i, Arabic text, metric labels, source filenames, and kind filters", () => {
    expect(searchReportFindings({ findings, metrics }, sources, { query: "istanbul" }).map(f => f.id)).toEqual(["f1"]);
    expect(searchReportFindings({ findings, metrics }, sources, { query: "المبيعات" }).map(f => f.id)).toEqual(["f2"]);
    expect(searchReportFindings({ findings, metrics }, sources, { query: "toplam ciro" }).map(f => f.id)).toEqual(["f1"]);
    expect(searchReportFindings({ findings, metrics }, sources, { query: "", sourceName: "subat.xlsx" }).map(f => f.id)).toEqual(["f2"]);
    expect(searchReportFindings({ findings, metrics }, sources, { query: "", kind: "observation" }).map(f => f.id)).toEqual(["f1"]);
  });
});
