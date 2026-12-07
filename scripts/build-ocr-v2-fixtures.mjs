import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";

const OUT_DIR = resolve("fixtures/analysis-reference/ocr-v2");
mkdirSync(join(OUT_DIR, "duplicate-a"), { recursive: true });
mkdirSync(join(OUT_DIR, "duplicate-b"), { recursive: true });

// Sentetik PNG metin goruntusu uretir; kontrast, arka plan ve dondurme seceneklerini destekler.
async function renderLinesPng(lines, {
  width = 1120,
  height = 440,
  background = "#ffffff",
  color = "#111111",
  rotate = 0,
} = {}) {
  const escaped = lines.map((line, index) => {
    const safe = line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const fontSize = index === 0 ? 36 : 28;
    const weight = index === 0 ? "700" : "500";
    const y = 78 + index * 66;
    return `<text x="48" y="${y}" font-family="Helvetica, Arial, PingFang SC, sans-serif" font-size="${fontSize}" font-weight="${weight}" fill="${color}">${safe}</text>`;
  }).join("\n");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${background}"/>${escaped}</svg>`;
  let pipeline = sharp(Buffer.from(svg));
  if (rotate) pipeline = pipeline.rotate(rotate);
  return pipeline.png().toBuffer();
}

// Gecerli xref tablosu ile deterministik cok sayfali PDF birlestirir.
function assemblePdf(objects) {
  const chunks = [Buffer.from("%PDF-1.4\n", "ascii")];
  const offsets = [0];
  let offset = chunks[0].length;
  for (const obj of objects) {
    offsets.push(offset);
    chunks.push(obj);
    offset += obj.length;
  }
  const xrefStart = offset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n`, "0000000000 65535 f \n"];
  for (let i = 1; i < offsets.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  chunks.push(Buffer.from(xrefLines.join(""), "ascii"));
  return Buffer.concat(chunks);
}

// Sayfa 1 secilebilir metin, Sayfa 2 yalniz taranmis gorsel iceren gercek 2 sayfalik karma PDF uretir.
function buildMixedMultipagePdf(page1Lines, page2Jpeg, widthPx, heightPx) {
  const ops = ["BT", "/F1 14 Tf", "48 340 Td", "22 TL"];
  for (const [i, line] of page1Lines.entries()) {
    const escaped = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    ops.push(i === 0 ? `(${escaped}) Tj` : `T* (${escaped}) Tj`);
  }
  ops.push("ET");
  const page1Stream = Buffer.from(ops.join("\n") + "\n", "latin1");
  const widthPt = Math.round(widthPx * 0.6);
  const heightPt = Math.round(heightPx * 0.6);
  const page2Stream = Buffer.from(`q\n${widthPt} 0 0 ${heightPt} 0 0 cm\n/Im0 Do\nQ\n`, "ascii");

  const objects = [
    Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n", "ascii"),
    Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>\nendobj\n", "ascii"),
    Buffer.from("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n", "ascii"),
    Buffer.from("4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n", "ascii"),
    Buffer.concat([
      Buffer.from(`5 0 obj\n<< /Length ${page1Stream.length} >>\nstream\n`, "ascii"),
      page1Stream,
      Buffer.from("endstream\nendobj\n", "ascii"),
    ]),
    Buffer.from(`6 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt} ${heightPt}] /Resources << /XObject << /Im0 7 0 R >> >> /Contents 8 0 R >>\nendobj\n`, "ascii"),
    Buffer.concat([
      Buffer.from(`7 0 obj\n<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page2Jpeg.length} >>\nstream\n`, "ascii"),
      page2Jpeg,
      Buffer.from("\nendstream\nendobj\n", "ascii"),
    ]),
    Buffer.concat([
      Buffer.from(`8 0 obj\n<< /Length ${page2Stream.length} >>\nstream\n`, "ascii"),
      page2Stream,
      Buffer.from("endstream\nendobj\n", "ascii"),
    ]),
  ];
  return assemblePdf(objects);
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

// 1. Dusuk kontrastli ekran goruntusu: Turkce ozel karakterler, para birimi, tarih ve kisa Latin disi satir.
const lowContrastLines = [
  "Şube Gelir Özeti",
  "Bölüm: Bulut Altyapı ve Dağıtım",
  "Tahsilat Tutarı: 18.250,75 TRY",
  "Rapor Tarihi: 07.12.2026",
  "Referans: 40 EUR",
];
const lowContrastPng = await renderLinesPng(lowContrastLines, {
  background: "#e4e8ee",
  color: "#4f5663",
});

// 2. 90 derece saat yonunde dondurulmus taranmis fatura goruntusu.
const rotatedLines = [
  "Fatura Özeti",
  "Hizmet: Bulut Altyapı",
  "Toplam Tutar: 9.800 EUR",
  "Tarih: 07.12.2026",
];
const rotatedPng = await renderLinesPng(rotatedLines, {
  width: 1040,
  height: 400,
  rotate: 90,
});

// 3. Cok sayfali karma PDF: Sayfa 1 secilebilir metin, Sayfa 2 yalniz taranmis goruntu.
const mixedPage1Lines = [
  "Page 1 Selectable Summary",
  "Cloud Revenue: 11.500 USD",
  "Period: October 2026",
];
const mixedPage2Lines = [
  "Taranmış Ek Sayfa",
  "Danışmanlık Tutarı: 6.200 EUR",
  "Tarih: 15.11.2026",
];
const mixedPage2Png = await renderLinesPng(mixedPage2Lines, { width: 1040, height: 360 });
const mixedPage2Jpeg = await sharp(mixedPage2Png).jpeg({ quality: 92 }).toBuffer();
const mixedMultipagePdf = buildMixedMultipagePdf(mixedPage1Lines, mixedPage2Jpeg, 1040, 360);

// 4. Ayni dosya adina sahip iki farkli kaynak (farkli para birimi ve donem).
const dupALines = [
  "Aylık Gelir Raporu",
  "Bulut Geliri: 11.500 USD",
  "Dönem: Ekim 2026",
];
const dupBLines = [
  "Aylık Gelir Raporu",
  "Bulut Geliri: 14.200 TRY",
  "Dönem: Kasım 2026",
];
const dupAPng = await renderLinesPng(dupALines, { width: 980, height: 320 });
const dupBPng = await renderLinesPng(dupBLines, { width: 980, height: 320 });

// 5. Negatif kontroller: bos beyaz ve bozuk PNG (okunabilir basari oranindan ayri tutulur).
const blankScanPng = await sharp({ create: { width: 320, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } } }).png().toBuffer();
const corruptScanPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x01, 0xff]);

const outputs = [
  ["low-contrast-screenshot.png", lowContrastPng],
  ["rotated-90-invoice.png", rotatedPng],
  ["mixed-multipage.pdf", mixedMultipagePdf],
  ["duplicate-a/monthly-report.png", dupAPng],
  ["duplicate-b/monthly-report.png", dupBPng],
  ["blank-scan.png", blankScanPng],
  ["corrupt-scan.png", corruptScanPng],
];

for (const [relPath, buf] of outputs) {
  writeFileSync(join(OUT_DIR, relPath), buf);
}

const manifest = {
  schemaVersion: 2,
  suite: "ocr-v2",
  normalization: "NFKC, lowercase, collapse whitespace",
  supportedLanguages: ["tr-TR", "en-US"],
  pilotThresholds: {
    maxCer: 0.08,
    maxWer: 0.15,
    criticalPreservation: 1.0,
    minReadablePassRate: 1.0,
  },
  maxCer: 0.08,
  maxWer: 0.15,
  cases: [
    {
      id: "ocr-v2-low-contrast",
      category: "readable",
      holdout: false,
      fileName: "low-contrast-screenshot.png",
      displayName: "low-contrast-screenshot.png",
      mime: "image/png",
      sha256: sha256(lowContrastPng),
      expectedLocator: { section: "tam-görsel" },
      expectedText: lowContrastLines.join("\n"),
      criticalPhrases: ["Şube Gelir Özeti", "18.250,75 TRY", "07.12.2026", "40 EUR"],
    },
    {
      id: "ocr-v2-rotated-90",
      category: "readable",
      holdout: true,
      fileName: "rotated-90-invoice.png",
      displayName: "rotated-90-invoice.png",
      mime: "image/png",
      sha256: sha256(rotatedPng),
      expectedRotation: 90,
      expectedLocator: { section: "tam-görsel" },
      expectedText: rotatedLines.join("\n"),
      criticalPhrases: ["Fatura Özeti", "9.800 EUR", "07.12.2026"],
    },
    {
      id: "ocr-v2-mixed-multipage-pdf",
      category: "readable",
      holdout: false,
      kind: "mixed-multipage-pdf",
      fileName: "mixed-multipage.pdf",
      displayName: "mixed-multipage.pdf",
      mime: "application/pdf",
      sha256: sha256(mixedMultipagePdf),
      expectedTextPageLocator: { page: 1 },
      expectedOcrPageLocator: { page: 2 },
      expectedPage1Text: mixedPage1Lines.join("\n"),
      expectedPage2Text: mixedPage2Lines.join("\n"),
      criticalPage1Phrases: ["Page 1 Selectable Summary", "11.500 USD", "October 2026"],
      criticalPage2Phrases: ["Taranmış Ek Sayfa", "6.200 EUR", "15.11.2026"],
    },
    {
      id: "ocr-v2-duplicate-a",
      category: "readable",
      holdout: true,
      fileName: "duplicate-a/monthly-report.png",
      displayName: "monthly-report.png",
      mime: "image/png",
      sha256: sha256(dupAPng),
      expectedLocator: { section: "tam-görsel" },
      expectedText: dupALines.join("\n"),
      criticalPhrases: ["11.500 USD", "Ekim 2026"],
    },
    {
      id: "ocr-v2-duplicate-b",
      category: "readable",
      holdout: true,
      fileName: "duplicate-b/monthly-report.png",
      displayName: "monthly-report.png",
      mime: "image/png",
      sha256: sha256(dupBPng),
      expectedLocator: { section: "tam-görsel" },
      expectedText: dupBLines.join("\n"),
      criticalPhrases: ["14.200 TRY", "Kasım 2026"],
    },
    {
      id: "ocr-v2-blank",
      category: "negative-control",
      holdout: false,
      fileName: "blank-scan.png",
      displayName: "blank-scan.png",
      mime: "image/png",
      sha256: sha256(blankScanPng),
      expectedStatus: "empty-ocr",
      expectedLocator: { section: "tam-görsel" },
    },
    {
      id: "ocr-v2-corrupt",
      category: "negative-control",
      holdout: false,
      fileName: "corrupt-scan.png",
      displayName: "corrupt-scan.png",
      mime: "image/png",
      sha256: sha256(corruptScanPng),
      expectedStatus: "corrupt-input",
      expectedLocator: { section: "tam-görsel" },
    },
  ],
};

writeFileSync(join(OUT_DIR, "expected.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ built: outputs.map(([name, buf]) => ({ file: name, bytes: buf.length })), outDir: OUT_DIR }, null, 2));
