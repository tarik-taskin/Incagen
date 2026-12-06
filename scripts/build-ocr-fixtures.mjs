import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import sharp from "sharp";

const requireFunctions = createRequire(resolve("functions/package.json"));
const JSZip = requireFunctions("jszip");

const OUT_DIR = resolve("fixtures/analysis-reference/ocr-v1");
mkdirSync(OUT_DIR, { recursive: true });

// Yuksek kontrastli sentetik PNG olusturur (yalniz yerel OCR kalite kapisi icindir).
async function renderLinesPng(lines, { width = 1040, height = 420 } = {}) {
  const escaped = lines.map((line, index) => {
    const safe = line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const fontSize = index === 0 ? 36 : 28;
    const weight = index === 0 ? "700" : "500";
    const y = 78 + index * 64;
    return `<text x="48" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${fontSize}" font-weight="${weight}" fill="#111111">${safe}</text>`;
  }).join("\n");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#ffffff"/>${escaped}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// Tek sayfalik JPEG gomulu, metin katmansiz gercek taranmis PDF uretir.
function buildImageOnlyPdf(jpegBytes, widthPx, heightPx) {
  const widthPt = Math.round(widthPx * 0.6);
  const heightPt = Math.round(heightPx * 0.6);
  const contentStream = Buffer.from(`q\n${widthPt} 0 0 ${heightPt} 0 0 cm\n/Im0 Do\nQ\n`, "ascii");
  const objects = [
    Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n", "ascii"),
    Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n", "ascii"),
    Buffer.from(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt} ${heightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`, "ascii"),
    Buffer.concat([
      Buffer.from(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`, "ascii"),
      jpegBytes,
      Buffer.from("\nendstream\nendobj\n", "ascii"),
    ]),
    Buffer.concat([
      Buffer.from(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n`, "ascii"),
      contentStream,
      Buffer.from("endstream\nendobj\n", "ascii"),
    ]),
  ];
  return assemblePdf(objects);
}

// Tek sayfalik secilebilir metin katmanli gercek PDF uretir (OCR'a gonderilmemelidir).
function buildSelectableTextPdf(lines) {
  const ops = ["BT", "/F1 14 Tf", "48 340 Td", "22 TL"];
  for (const [i, line] of lines.entries()) {
    const escaped = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    ops.push(i === 0 ? `(${escaped}) Tj` : `T* (${escaped}) Tj`);
  }
  ops.push("ET");
  const contentStream = Buffer.from(ops.join("\n") + "\n", "latin1");
  const objects = [
    Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n", "ascii"),
    Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n", "ascii"),
    Buffer.from("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n", "ascii"),
    Buffer.from("4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n", "ascii"),
    Buffer.concat([
      Buffer.from(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n`, "ascii"),
      contentStream,
      Buffer.from("endstream\nendobj\n", "ascii"),
    ]),
  ];
  return assemblePdf(objects);
}

// Gecerli xref tablosu ile deterministik PDF baytlarini birlestirir.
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

// Slayt 1 metin katmanli, Slayt 2 yalniz gorsel iceren 2 slaytlik sentetik PPTX uretir.
async function buildMixedPptx(slide1Text, slide2ImagePng) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
  <Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`);
  zip.file("_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`);
  zip.file("ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
    <p:sldId id="257" r:id="rId2"/>
  </p:sldIdLst>
</p:presentation>`);
  zip.file("ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
</Relationships>`);
  const safeSlide1 = slide1Text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  zip.file("ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${safeSlide1}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
</p:sld>`);
  zip.file("ppt/slides/slide2.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld><p:spTree><p:pic><p:blipFill><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" r:embed="rId1"/></p:blipFill></p:pic></p:spTree></p:cSld>
</p:sld>`);
  zip.file("ppt/slides/_rels/slide2.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/slide2-image.png"/>
</Relationships>`);
  zip.file("ppt/media/slide2-image.png", slide2ImagePng);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

const screenshotLines = [
  "Aylık Gelir Özeti",
  "Şirket Bölümü: Bulut Altyapı",
  "Bulut Geliri: 11.500 USD",
  "Danışmanlık Geliri: 7.500,50 USD",
  "Dönem: Ekim 2026",
];
const screenshotPng = await renderLinesPng(screenshotLines);

const scannedLines = [
  "Taranmış Fatura Özeti",
  "Hizmet: Bulut Altyapı",
  "Fatura Tutarı: 12.400 TRY",
  "Tarih: 15.10.2026",
];
const scannedPng = await renderLinesPng(scannedLines);
const scannedJpeg = await sharp(scannedPng).jpeg({ quality: 92 }).toBuffer();
const scannedPdf = buildImageOnlyPdf(scannedJpeg, 1040, 420);

const selectableLines = [
  "Selectable PDF Report",
  "Cloud Infrastructure Revenue: 11500 USD",
  "Period: October 2026",
  "Note: Costs are outside this scope.",
];
const selectablePdf = buildSelectableTextPdf(selectableLines);

const slide1Text = "Yönetim Özeti: Danışmanlık geliri Ekim 2026 döneminde 7.500,50 USD oldu.";
const slide2Lines = [
  "Slayt Gorsel Ozeti",
  "Ekip Kapasitesi: 40 EUR",
  "Kaynak: Hizmetler Tablosu",
];
const slide2Png = await renderLinesPng(slide2Lines, { width: 960, height: 320 });
const mixedPptx = await buildMixedPptx(slide1Text, slide2Png);

const blankPng = await sharp({ create: { width: 320, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } } }).png().toBuffer();
const corruptPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x01, 0xff]);

const files = [
  ["screenshot-turkish.png", screenshotPng],
  ["scanned-invoice.pdf", scannedPdf],
  ["selectable-report.pdf", selectablePdf],
  ["mixed-deck.pptx", mixedPptx],
  ["blank-page.png", blankPng],
  ["corrupt-image.png", corruptPng],
];

for (const [name, buf] of files) {
  writeFileSync(join(OUT_DIR, name), buf);
}

const manifest = {
  schemaVersion: 1,
  normalization: "NFKC, lowercase, collapse whitespace",
  maxCer: 0.12,
  maxWer: 0.2,
  cases: [
    {
      id: "ocr-png-turkish",
      fileName: "screenshot-turkish.png",
      sha256: sha256(screenshotPng),
      mime: "image/png",
      expectsOcr: true,
      expectedStatus: "ok",
      expectedLocator: { section: "tam-görsel" },
      expectedText: screenshotLines.join("\n"),
      criticalPhrases: ["Aylık Gelir Özeti", "Bulut Altyapı", "11.500 USD", "7.500,50 USD", "Ekim 2026"],
    },
    {
      id: "ocr-pdf-scanned",
      fileName: "scanned-invoice.pdf",
      sha256: sha256(scannedPdf),
      mime: "application/pdf",
      expectsOcr: true,
      expectedStatus: "ok",
      expectedLocator: { page: 1 },
      expectedText: scannedLines.join("\n"),
      criticalPhrases: ["Taranmış Fatura Özeti", "Bulut Altyapı", "12.400 TRY", "15.10.2026"],
    },
    {
      id: "text-pdf-selectable",
      fileName: "selectable-report.pdf",
      sha256: sha256(selectablePdf),
      mime: "application/pdf",
      expectsOcr: false,
      expectedStatus: "text-layer",
      expectedLocator: { page: 1 },
      expectedText: selectableLines.join("\n"),
      criticalPhrases: ["Selectable PDF Report", "11500 USD", "October 2026"],
    },
    {
      id: "mixed-pptx-text-and-image",
      fileName: "mixed-deck.pptx",
      sha256: sha256(mixedPptx),
      mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      expectsOcr: true,
      expectedStatus: "mixed-slides",
      expectedTextSlideLocator: { slide: 1 },
      expectedOcrSlideLocator: { slide: 2 },
      expectedSlide1Text: slide1Text,
      expectedSlide2Text: slide2Lines.join("\n"),
      criticalPhrases: ["7.500,50 USD", "40 EUR"],
    },
    {
      id: "ocr-png-blank",
      fileName: "blank-page.png",
      sha256: sha256(blankPng),
      mime: "image/png",
      expectsOcr: true,
      expectedStatus: "empty-ocr",
      expectedLocator: { section: "tam-görsel" },
      expectedText: "",
      criticalPhrases: [],
    },
    {
      id: "ocr-png-corrupt",
      fileName: "corrupt-image.png",
      sha256: sha256(corruptPng),
      mime: "image/png",
      expectsOcr: true,
      expectedStatus: "corrupt-input",
      expectedLocator: { section: "tam-görsel" },
      expectedText: "",
      criticalPhrases: [],
    },
  ],
};

writeFileSync(join(OUT_DIR, "expected.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ generated: files.map(([n, b]) => ({ file: n, bytes: b.length })), outDir: OUT_DIR }, null, 2));
