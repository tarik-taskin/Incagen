import { describe, expect, it } from "vitest";
import { buildLocalIntakePreview } from "./local-intake-preview";

describe("buildLocalIntakePreview (0041/031-070)", () => {
  it("detects semicolon delimiter, blocks, line endings, and Turkish UTF-8 content locally", async () => {
    const csv = "Ürün;Tutar\r\nŞapka;100\r\n\r\nGömlek;200\n";
    const file = new File([csv], "satis.csv", { type: "text/csv" });
    const preview = await buildLocalIntakePreview(file);

    expect(preview.validUtf8).toBe(true);
    expect(preview.encodingUsed).toBe("utf-8");
    expect(preview.selectedDelimiter).toBe(";");
    expect(preview.blockCount).toBe(2);
    expect(preview.lineEndings.mixed).toBe(true);
    expect(preview.sampleRows[0]).toEqual(["Ürün", "Tutar"]);
    expect(preview.sampleRows[1]).toEqual(["Şapka", "100"]);
  });

  it("falls back to windows-1254 on non-UTF-8 bytes and lets users override delimiter", async () => {
    // CP1254 'Ş' (0xDE) + 'a;10\n' + 'ğ' (0xF0) + 'b;20\n'
    const raw = new Uint8Array([0xde, 0x61, 0x3b, 0x31, 0x30, 0x0a, 0xf0, 0x62, 0x3b, 0x32, 0x30, 0x0a]);
    const file = new File([raw], "turkce.csv", { type: "text/csv" });
    const preview = await buildLocalIntakePreview(file);

    expect(preview.validUtf8).toBe(false);
    expect(preview.encodingUsed).toBe("windows-1254");
    expect(preview.sampleRows[0]?.[0]).toBe("Şa");
    expect(preview.sampleRows[1]?.[0]).toBe("ğb");

    const commaOverride = await buildLocalIntakePreview(file, { delimiter: "," });
    expect(commaOverride.selectedDelimiter).toBe(",");
    expect(commaOverride.columnCount).toBe(1);
  });
});
