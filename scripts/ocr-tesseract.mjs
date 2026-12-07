import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { spawnSync } from "node:child_process";
import sharp from "sharp";

export const OCR_COORDINATE_SYSTEM = "normalized-top-left";
export const TESSERACT_LIMITS = { maxBytes: 10 * 1024 * 1024, maxPages: 10, maxPixels: 40_000_000, timeoutMs: 30_000 };

const BCP47_TO_TESSERACT = {
  "tr-tr": "tur",
  tr: "tur",
  tur: "tur",
  "en-us": "eng",
  "en-gb": "eng",
  en: "eng",
  eng: "eng",
  "de-de": "deu",
  de: "deu",
  deu: "deu",
  "es-es": "spa",
  es: "spa",
  spa: "spa",
  "zh-hans": "chi_sim",
  zh: "chi_sim",
  "ar-sa": "ara",
  ar: "ara",
};

// BCP-47 dil etiketlerini Tesseract traineddata kodlarina donusturur.
export function mapLanguagesToTesseract(languages = ["tr-TR", "en-US"]) {
  const mapped = [];
  for (const lang of languages) {
    const key = String(lang ?? "").trim().toLowerCase();
    const code = BCP47_TO_TESSERACT[key] ?? key;
    if (code && !mapped.includes(code)) mapped.push(code);
  }
  return mapped.length ? mapped : ["tur", "eng"];
}

// Tum OCR motorlarinin urettigi ust-sol normalize bolge kutularini sayfa sinirlarina gore dogrular.
export function validateNormalizedRegions(regions = []) {
  const errors = [];
  if (!Array.isArray(regions)) {
    return { valid: false, errors: ["Bolge listesi dizi olmalidir."] };
  }
  for (const [index, region] of regions.entries()) {
    const box = region?.bbox;
    if (!box || typeof box !== "object") {
      errors.push(`Bolge ${index}: bbox eksik.`);
      continue;
    }
    const { x, y, width, height } = box;
    const nums = [x, y, width, height];
    if (nums.some(v => typeof v !== "number" || !Number.isFinite(v))) {
      errors.push(`Bolge ${index}: sonlu olmayan koordinat.`);
      continue;
    }
    if (x < -0.001 || y < -0.001 || width <= 0 || height <= 0 || x + width > 1.005 || y + height > 1.005) {
      errors.push(`Bolge ${index}: sayfa siniri disinda koordinat (${x},${y},${width},${height}).`);
    }
    if (typeof region.confidence !== "number" || !Number.isFinite(region.confidence) || region.confidence < 0 || region.confidence > 1.001) {
      errors.push(`Bolge ${index}: guven puani [0,1] disinda.`);
    }
  }
  return { valid: errors.length === 0, errors };
}

// Tesseract TSV ciktisini satir duzeyinde ust-sol [0,1] normalize bolgelere ve duz metne donusturur.
export function parseTesseractTsv(tsvText, imageWidth, imageHeight) {
  if (!tsvText || !imageWidth || !imageHeight) return { text: "", regions: [] };
  const lines = String(tsvText).split(/\r?\n/);
  const groups = new Map();
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split("\t");
    if (cols.length < 12) continue;
    const level = Number(cols[0]);
    if (level !== 5) continue;
    const word = cols.slice(11).join("\t").trim();
    if (!word) continue;
    const left = Number(cols[6]);
    const top = Number(cols[7]);
    const width = Number(cols[8]);
    const height = Number(cols[9]);
    const confRaw = Number(cols[10]);
    if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) continue;
    const key = `${cols[1]}:${cols[2]}:${cols[3]}:${cols[4]}`;
    const conf = Number.isFinite(confRaw) && confRaw >= 0 ? Math.min(1, Math.max(0, confRaw / 100)) : 0;
    const entry = groups.get(key) ?? { words: [], confs: [], minX: left, minY: top, maxX: left + width, maxY: top + height };
    entry.words.push(word);
    entry.confs.push(conf);
    entry.minX = Math.min(entry.minX, left);
    entry.minY = Math.min(entry.minY, top);
    entry.maxX = Math.max(entry.maxX, left + width);
    entry.maxY = Math.max(entry.maxY, top + height);
    groups.set(key, entry);
  }
  const regions = [];
  const textLines = [];
  for (const entry of groups.values()) {
    const lineText = entry.words.join(" ").trim();
    if (!lineText) continue;
    const avgConf = entry.confs.length
      ? Number((entry.confs.reduce((a, b) => a + b, 0) / entry.confs.length).toFixed(4))
      : 0;
    const x = Number(Math.max(0, Math.min(1, entry.minX / imageWidth)).toFixed(4));
    const y = Number(Math.max(0, Math.min(1, entry.minY / imageHeight)).toFixed(4));
    const w = Number(Math.max(0.0001, Math.min(1 - x, (entry.maxX - entry.minX) / imageWidth)).toFixed(4));
    const h = Number(Math.max(0.0001, Math.min(1 - y, (entry.maxY - entry.minY) / imageHeight)).toFixed(4));
    textLines.push(lineText);
    regions.push({ text: lineText, confidence: avgConf, bbox: { x, y, width: w, height: h } });
  }
  return { text: textLines.join("\n"), regions };
}

// Kurulmus Tesseract surumunu ve mevcut dil paketlerini salt okunur denetler.
export function probeTesseract({ requiredLanguages = ["tur", "eng"], spawn = spawnSync } = {}) {
  const versionRes = spawn("tesseract", ["--version"], { encoding: "utf8", timeout: 5000 });
  if (versionRes.error || versionRes.status !== 0) {
    return {
      available: false,
      status: "engine-missing",
      engineVersion: null,
      installedLanguages: [],
      missingLanguages: requiredLanguages,
      error: "Tesseract OCR motoru bu ortamda kurulu degil.",
    };
  }
  const firstLine = String(versionRes.stdout || versionRes.stderr || "").split(/\r?\n/)[0]?.trim() || "tesseract";
  const langRes = spawn("tesseract", ["--list-langs"], { encoding: "utf8", timeout: 5000 });
  const installedLanguages = langRes.status === 0
    ? String(langRes.stdout || "").split(/\r?\n/).slice(1).map(s => s.trim()).filter(Boolean)
    : [];
  const missingLanguages = requiredLanguages.filter(lang => !installedLanguages.includes(lang));
  if (missingLanguages.length > 0) {
    return {
      available: false,
      status: "language-missing",
      engineVersion: firstLine,
      installedLanguages,
      missingLanguages,
      error: `Eksik Tesseract dil paketi: ${missingLanguages.join(", ")}`,
    };
  }
  return {
    available: true,
    status: "ok",
    engineVersion: firstLine,
    installedLanguages,
    missingLanguages: [],
    error: null,
  };
}

// PNG/JPEG gorselinin baslik ve boyutlarini sharp ile hizli denetler (bozuk ve limit asimi ayrimi).
async function inspectImageDimensions(filePath) {
  const meta = await sharp(filePath).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  return { width, height, format: meta.format ?? null };
}

// Dondurulmus goruntude Tesseract OSD ile saat yonunde duzeltme acisini (0/90/180/270) algilar.
function detectRotationAngle(imagePath, { spawn = spawnSync, timeoutMs = 8000 } = {}) {
  const osd = spawn("tesseract", [imagePath, "stdout", "--psm", "0"], { encoding: "utf8", timeout: timeoutMs });
  const out = `${osd.stdout ?? ""}\n${osd.stderr ?? ""}`;
  const match = /Rotate:\s*(0|90|180|270)/i.exec(out);
  return match ? Number(match[1]) : 0;
}

// Linux/capraz platform Tesseract + pdftoppm OCR motorunu limit ve gecici dosya temizligi ile calistirir.
export async function runTesseractOcr(filePath, {
  languages = ["tr-TR", "en-US"],
  onlyPages = null,
  timeoutMs = TESSERACT_LIMITS.timeoutMs,
  maxBytes = TESSERACT_LIMITS.maxBytes,
  maxPages = TESSERACT_LIMITS.maxPages,
  maxPixels = TESSERACT_LIMITS.maxPixels,
  spawn = spawnSync,
} = {}) {
  const started = Date.now();
  const tessLangs = mapLanguagesToTesseract(languages);
  const baseOut = (status, error, extra = {}) => ({
    status,
    engine: "tesseract",
    engineVersion: extra.engineVersion ?? null,
    coordinateSystem: OCR_COORDINATE_SYSTEM,
    languages,
    tessLanguages: tessLangs,
    durationMs: Date.now() - started,
    peakMemoryMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
    error,
    pages: [],
    ...extra,
  });

  let bytes;
  try {
    bytes = readFileSync(filePath);
  } catch {
    return baseOut("corrupt-input", "Girdi dosyasi okunamadi.");
  }
  if (bytes.length === 0) return baseOut("corrupt-input", "Girdi dosyasi bos.");
  if (bytes.length > maxBytes) return baseOut("limit-exceeded", "Dosya boyutu yerel OCR sinirini asiyor.");

  const probe = probeTesseract({ requiredLanguages: tessLangs, spawn });
  if (!probe.available) {
    return baseOut(probe.status, probe.error, {
      engineVersion: probe.engineVersion,
      missingLanguages: probe.missingLanguages,
    });
  }

  const tmp = mkdtempSync(join(tmpdir(), "incagen-tess-"));
  const deadline = started + timeoutMs;
  const remainingMs = () => Math.max(100, deadline - Date.now());
  try {
    const ext = extname(filePath).toLowerCase();
    const pages = [];

    if (ext === ".pdf") {
      // PDF sayfa sayisini pdfinfo ile kontrol et ve pdftoppm ile yalniz gerekli sayfalari rasterle.
      const infoRes = spawn("pdfinfo", [filePath], { encoding: "utf8", timeout: remainingMs() });
      if (infoRes.error?.code === "ENOENT") {
        return baseOut("engine-missing", "PDF rasterleme icin poppler-utils (pdfinfo/pdftoppm) kurulu degil.", { engineVersion: probe.engineVersion });
      }
      if (infoRes.error?.code === "ETIMEDOUT") {
        return baseOut("timeout", "PDF inceleme zaman asimi sinirini asti.", { engineVersion: probe.engineVersion });
      }
      if (infoRes.status !== 0) {
        return baseOut("corrupt-input", "PDF dosyasi cozumlenemedi.", { engineVersion: probe.engineVersion });
      }
      const pageCountMatch = /Pages:\s*(\d+)/i.exec(infoRes.stdout ?? "");
      const totalPages = pageCountMatch ? Number(pageCountMatch[1]) : 0;
      if (!totalPages) return baseOut("corrupt-input", "PDF sayfa bilgisi okunamadi.", { engineVersion: probe.engineVersion });
      if (totalPages > maxPages) return baseOut("limit-exceeded", "PDF sayfa sayisi yerel OCR sinirini asiyor.", { engineVersion: probe.engineVersion });

      const targetPages = Array.isArray(onlyPages) && onlyPages.length > 0
        ? onlyPages.filter(p => Number.isInteger(p) && p >= 1 && p <= totalPages)
        : Array.from({ length: totalPages }, (_, i) => i + 1);

      for (const pageNum of targetPages) {
        if (Date.now() >= deadline) {
          return baseOut("timeout", "Yerel OCR zaman asimi sinirini asti.", { engineVersion: probe.engineVersion });
        }
        const prefix = join(tmp, `page-${pageNum}`);
        const ppmRes = spawn("pdftoppm", ["-png", "-r", "200", "-f", String(pageNum), "-l", String(pageNum), filePath, prefix], {
          encoding: "utf8",
          timeout: remainingMs(),
        });
        if (ppmRes.error?.code === "ENOENT") {
          return baseOut("engine-missing", "PDF rasterleme icin pdftoppm bulunamadi.", { engineVersion: probe.engineVersion });
        }
        if (ppmRes.error?.code === "ETIMEDOUT") {
          return baseOut("timeout", "PDF rasterleme zaman asimini asti.", { engineVersion: probe.engineVersion });
        }
        if (ppmRes.status !== 0) {
          return baseOut("corrupt-input", `PDF sayfa ${pageNum} rasterlenemedi.`, { engineVersion: probe.engineVersion });
        }
        const generated = readdirSync(tmp).find(name => name.startsWith(`page-${pageNum}-`) && name.endsWith(".png"));
        if (!generated) return baseOut("corrupt-input", `PDF sayfa ${pageNum} ciktisi uretilemedi.`, { engineVersion: probe.engineVersion });
        const pageImgPath = join(tmp, generated);
        const dims = await inspectImageDimensions(pageImgPath);
        if (dims.width <= 0 || dims.height <= 0 || dims.width * dims.height > maxPixels) {
          return baseOut("limit-exceeded", "PDF sayfa piksel siniri asildi.", { engineVersion: probe.engineVersion });
        }
        const tsvRes = spawn("tesseract", [pageImgPath, "stdout", "-l", tessLangs.join("+"), "--psm", "6", "tsv"], {
          encoding: "utf8",
          timeout: remainingMs(),
        });
        if (tsvRes.error?.code === "ETIMEDOUT") {
          return baseOut("timeout", "Yerel OCR zaman asimi sinirini asti.", { engineVersion: probe.engineVersion });
        }
        if (tsvRes.status !== 0) {
          return baseOut("corrupt-input", "Tesseract PDF sayfasini okuyamadi.", { engineVersion: probe.engineVersion });
        }
        const parsed = parseTesseractTsv(tsvRes.stdout, dims.width, dims.height);
        pages.push({ page: pageNum, width: dims.width, height: dims.height, text: parsed.text, regions: parsed.regions });
      }
    } else {
      let dims;
      try {
        dims = await inspectImageDimensions(filePath);
      } catch {
        return baseOut("corrupt-input", "Gorsel dosyasi cozumlenemedi.", { engineVersion: probe.engineVersion });
      }
      if (dims.width <= 0 || dims.height <= 0 || dims.width * dims.height > maxPixels) {
        return baseOut("limit-exceeded", "Gorsel piksel siniri asildi.", { engineVersion: probe.engineVersion });
      }
      let workPath = filePath;
      let workDims = dims;
      let detectedRotation = detectRotationAngle(filePath, { spawn, timeoutMs: Math.min(5000, remainingMs()) });
      if (detectedRotation !== 0) {
        const uprightPath = join(tmp, "upright.png");
        await sharp(filePath).rotate(detectedRotation).png().toFile(uprightPath);
        workPath = uprightPath;
        workDims = await inspectImageDimensions(uprightPath);
      }
      const runPsm = (imgPath, psm = "6") => spawn("tesseract", [imgPath, "stdout", "-l", tessLangs.join("+"), "--psm", psm, "tsv"], {
        encoding: "utf8",
        timeout: remainingMs(),
      });
      let tsvRes = runPsm(workPath, "6");
      if (tsvRes.error?.code === "ETIMEDOUT") {
        return baseOut("timeout", "Yerel OCR zaman asimi sinirini asti.", { engineVersion: probe.engineVersion });
      }
      if (tsvRes.status !== 0) {
        return baseOut("corrupt-input", "Tesseract gorseli okuyamadi.", { engineVersion: probe.engineVersion });
      }
      let parsed = parseTesseractTsv(tsvRes.stdout, workDims.width, workDims.height);
      // Eger OSD 0 dondurduyse ve goruntu dikey (90/270 derece) donmus gibiyse ve metin zayifsa 270/90 dene.
      if (detectedRotation === 0 && workDims.height > workDims.width * 1.4 && parsed.text.length < 15) {
        for (const angle of [270, 90]) {
          if (Date.now() >= deadline) break;
          const rotPath = join(tmp, `rot-${angle}.png`);
          await sharp(filePath).rotate(angle).png().toFile(rotPath);
          const rotDims = await inspectImageDimensions(rotPath);
          const retry = runPsm(rotPath, "6");
          if (retry.status === 0) {
            const candidate = parseTesseractTsv(retry.stdout, rotDims.width, rotDims.height);
            if (candidate.text.length > parsed.text.length) {
              parsed = candidate;
              workDims = rotDims;
              detectedRotation = angle;
            }
          }
        }
      }
      pages.push({ page: 1, width: workDims.width, height: workDims.height, text: parsed.text, regions: parsed.regions, detectedRotation });
    }

    for (const page of pages) {
      const regionCheck = validateNormalizedRegions(page.regions);
      if (!regionCheck.valid) {
        return baseOut("corrupt-input", `Gecersiz OCR bolge koordinati: ${regionCheck.errors[0]}`, { engineVersion: probe.engineVersion });
      }
    }
    const hasText = pages.some(p => p.text.trim().length > 0);
    return baseOut(hasText ? "ok" : "empty-ocr", hasText ? null : "Gorselde okunabilir metin bulunamadi.", {
      engineVersion: probe.engineVersion,
      pages,
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
