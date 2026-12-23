import { describe, expect, it } from "vitest";
import {
  compareColumnCountsAfterTranscode,
  countReplacementCharacters,
  createUtf8Copy,
  decodeWindows1254Preview,
  detectBomEncodingConflict,
  detectNonUtf8Bytes,
  diffLatin1VsWindows1254,
  inspectLineEndings,
  verifyTurkishRoundTrip,
} from "./encoding-preview";

describe("encoding-preview (TASK-0041/031-040)", () => {
  it("031-034: detects non-UTF-8 bytes, decodes CP1254 Turkish text, diffs Latin-1, and counts replacement chars", () => {
    // "Şişli Ğı" in Windows-1254 bytes: Ş=0xDE, i=0x69, ş=0xFE, l=0x6C, i=0x69, ' '=0x20, Ğ=0xD0, ı=0xFD
    const cp1254Bytes = new Uint8Array([0xde, 0x69, 0xfe, 0x6c, 0x69, 0x20, 0xd0, 0xfd]);
    const check = detectNonUtf8Bytes(cp1254Bytes);
    expect(check.validUtf8).toBe(false);
    expect(check.firstInvalidOffset).toBe(0);

    expect(decodeWindows1254Preview(cp1254Bytes)).toBe("Şişli Ğı");
    const diffs = diffLatin1VsWindows1254(cp1254Bytes);
    expect(diffs.map(d => [d.byteHex, d.windows1254])).toEqual([
      ["0xDE", "Ş"],
      ["0xFE", "ş"],
      ["0xD0", "Ğ"],
      ["0xFD", "ı"],
    ]);

    expect(countReplacementCharacters("a\uFFFDb\uFFFD")).toBe(2);
    expect(detectNonUtf8Bytes(new TextEncoder().encode("Şişli Ğı")).validUtf8).toBe(true);
  });

  it("035-037: detects BOM conflict and mixed line endings", () => {
    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x41]);
    expect(detectBomEncodingConflict(utf8Bom, "utf-8").conflict).toBe(false);
    expect(detectBomEncodingConflict(utf8Bom, "windows-1254")).toMatchObject({ bom: "utf-8", conflict: true });

    const mixed = inspectLineEndings("a\r\nb\nc\rd");
    expect(mixed).toEqual({ crlf: 1, lf: 1, cr: 1, mixed: true, dominant: "crlf" });
    expect(inspectLineEndings("a\nb\n")).toEqual({ crlf: 0, lf: 2, cr: 0, mixed: false, dominant: "lf" });
  });

  it("038-040: creates non-mutating UTF-8 copy, verifies column parity, and proves Turkish round-trip", () => {
    const original = new Uint8Array([0xde, 0x69, 0x3b, 0x31, 0x30]); // Şi;10
    const snapshot = Array.from(original);
    const copy = createUtf8Copy(original, "windows-1254");
    expect(copy.text).toBe("Şi;10");
    expect(copy.mutatedOriginal).toBe(false);
    expect(Array.from(original)).toEqual(snapshot);

    expect(compareColumnCountsAfterTranscode("a;b\n1;2", "a;b\n1;2", ";")).toEqual({
      matches: true,
      beforeRows: 2,
      afterRows: 2,
      mismatchedRowIndices: [],
    });
    expect(compareColumnCountsAfterTranscode("a;b\n1;2", "a;b\n1;2;3", ";").mismatchedRowIndices).toEqual([1]);

    const rt = verifyTurkishRoundTrip("ğĞşŞıİçÇöÖüÜ İstanbul");
    expect(rt.identical).toBe(true);
    expect(rt.replacementChars).toBe(0);
    expect(rt.byteLength).toBeGreaterThan("ğĞşŞıİçÇöÖüÜ İstanbul".length);
  });
});
