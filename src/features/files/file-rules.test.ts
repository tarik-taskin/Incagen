import { describe, expect, it } from "vitest";
import {
  formatFileSize,
  getFileCategory,
  getFileExtension,
  getFileIdentity,
  getSupportedFormatGroups,
  inspectRejectedFileFormats,
  isSupportedFile,
  validateFileSelection,
} from "./file-rules";
import { SUPPORTED_FILE_EXTENSIONS } from "../../../functions/src/contracts";

// Testlerde kararlı ad, boyut ve tarih taşıyan tarayıcı dosyaları üretir.
function createFile(name: string, size = 4, lastModified = 1) {
  return new File(["x".repeat(size)], name, { lastModified });
}

// Büyük bellek ayırmadan sınır dosyalarının gerçek File boyutunu taklit eder.
function sizedFile(name: string, size: number) {
  const file = createFile(name);
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("file rules", () => {
  it("prototip anahtarlarını dosya uzantısı olarak kabul etmez", () => {
    for (const extension of ["constructor", "__proto__", "prototype"]) {
      expect(isSupportedFile(createFile(`veri.${extension}`))).toBe(false);
    }
  });
  it("desteklenen uzantıları büyük-küçük harften bağımsız sınıflandırır", () => {
    const spreadsheet = createFile("Aylık Rapor.XLSX");
    const image = createFile("grafik.PNG");

    expect(getFileExtension(spreadsheet.name)).toBe("xlsx");
    expect(isSupportedFile(spreadsheet)).toBe(true);
    expect(getFileCategory(spreadsheet)).toBe("Tablo");
    expect(getFileCategory(image)).toBe("Görsel");
    expect(isSupportedFile(createFile("calistir.exe"))).toBe(false);
  });

  it("yinelenen ve desteklenmeyen dosyaları reddederken geçerli dosyaları korur", () => {
    const existingFile = createFile("mevcut.pdf", 10, 10);
    const existing = [{ id: getFileIdentity(existingFile), file: existingFile, category: "Tablo" as const }];
    const duplicate = createFile("mevcut.pdf", 10, 10);
    const unsupported = createFile("program.exe");
    const valid = createFile("sunum.pptx");

    const result = validateFileSelection(existing, [duplicate, unsupported, valid]);

    expect(result.accepted.map(({ file }) => file.name)).toEqual(["sunum.pptx"]);
    expect(result.rejected).toEqual(expect.arrayContaining([
      expect.objectContaining({ fileName: "mevcut.pdf", reason: "Bu dosya zaten seçili." }),
      expect.objectContaining({ fileName: "program.exe", reason: "Bu dosya türü şu anda desteklenmiyor." }),
    ]));
  });

  it("plan sınırını aynı seçim grubunda da uygular", () => {
    const files = Array.from({ length: 6 }, (_, index) => createFile(`belge-${index}.pdf`, index + 1, index));
    const result = validateFileSelection([], files, 5);

    expect(result.accepted).toHaveLength(5);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.reason).toContain("en fazla 5 dosya");
  });

  it("Free planda tek dosyada 25 MB'ı kabul edip toplamda fazlasını reddeder", () => {
    const full = sizedFile("tek-belge.pdf", 25 * 1024 * 1024);
    const result = validateFileSelection([], [full, sizedFile("fazla.pdf", 1)]);

    expect(result.accepted).toHaveLength(1);
    expect(result.rejected[0]?.reason).toContain("25 MB");
  });

  it("dosya boyutlarını okunabilir biçimde gösterir", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(2 * 1024 * 1024)).toBe("2.0 MB");
  });

  it("görünür format gruplarını merkezi SUPPORTED_FILE_EXTENSIONS listesiyle birebir eşler (TSV dahil)", () => {
    const groups = getSupportedFormatGroups();
    const listedExtensions = groups.flatMap(group => group.extensions);

    expect(listedExtensions).toContain("tsv");
    expect(new Set(listedExtensions)).toEqual(new Set(SUPPORTED_FILE_EXTENSIONS));
    expect(listedExtensions).not.toContain("exe");
  });

  it("0041/001: uzantısız CSV içerikli reddedilen dosyada .csv önerir; boş dosyada öneri üretmez ve yüklemeyi açmaz", async () => {
    const csvLike = new File(["tarih,tutar\n2026-01-01,100\n2026-01-02,200\n"], "satis", { type: "" });
    const emptyNoExt = new File([""], "bos", { type: "" });
    const { accepted, rejected } = validateFileSelection([], [csvLike, emptyNoExt]);
    expect(accepted).toHaveLength(0);
    expect(rejected).toHaveLength(2);
    const hints = await inspectRejectedFileFormats([csvLike, emptyNoExt], rejected);
    expect(hints.get(rejected[0]!.id)?.formatHint).toBe("csv");
    expect(hints.get(rejected[1]!.id)).toBeUndefined();
  });
});
