import { afterEach, describe, expect, it } from "vitest";
import type { Analysis } from "../../../functions/src/contracts";
import { setLocale } from "../../i18n/runtime";
import { buildHistoryCsv } from "./history-csv";

function makeAnalysis(overrides: Partial<Analysis> = {}): Analysis {
  return {
    id: "a-1",
    title: "Q1 Gelir Özeti",
    business: "Atlas A.Ş.",
    objective: "Bölgelere göre gelir kırılımını görmek istiyorum.",
    status: "completed",
    createdAt: Date.UTC(2026, 11, 2, 9, 0, 0),
    updatedAt: Date.UTC(2026, 11, 2, 9, 1, 0),
    report: {
      version: 3,
      fileCount: 1,
      totalBytes: 100,
      totalChunks: 1,
      totalCharacters: 20,
      sources: [],
    },
    ...overrides,
  };
}

afterEach(() => setLocale("tr"));

describe("buildHistoryCsv", () => {
  it("UTF-8 BOM ve yerelleştirilmiş başlıklarla geçerli RFC 4180 CSV üretir", () => {
    const csv = buildHistoryCsv([makeAnalysis()], Date.UTC(2026, 11, 2, 9, 5, 0), "tr-TR");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe("Başlık,İşletme,Durum,Tarih,Belge sayısı,Analiz hedefi");
    expect(lines[1]).toContain("Q1 Gelir Özeti,Atlas A.Ş.");
    expect(lines[1]).toContain(",1,Bölgelere göre gelir kırılımını görmek istiyorum.");
  });

  it("CSV formül enjeksiyonu öneklerini (= + - @ \\t) tek tırnakla etkisizleştirir ve virgül/tırnakları kaçırır", () => {
    const csv = buildHistoryCsv([
      makeAnalysis({
        title: '=HYPERLINK("https://evil.example","tıkla")',
        business: "+Atlas, \"Kuzey\"",
        objective: "@SUM(A1:A2)\nSatır 2",
      }),
    ], Date.UTC(2026, 11, 2, 9, 5, 0), "tr-TR");
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.example"",""tıkla"")","'+Atlas, ""Kuzey"""`);
    expect(csv).toContain(`"'@SUM(A1:A2)\nSatır 2"`);
  });

  it("önek öncesindeki boşlukları korur ve geçersiz tarihi boş bırakır", () => {
    const csv = buildHistoryCsv([makeAnalysis({
      title: " \u200e＝1", business: "\u00a0-2", objective: "Özgün hedef", createdAt: 1e18,
    })]);
    expect(csv).toContain("' \u200e＝1,'\u00a0-2,");
    expect(csv).toContain(",,1,Özgün hedef");
    expect(csv).not.toContain("Invalid Date");
  });
});
