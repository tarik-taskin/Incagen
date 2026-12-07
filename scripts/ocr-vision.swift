import Foundation
import CoreGraphics
import ImageIO
import PDFKit
import Vision

// Yerel sentetik OCR deneyi icin Apple Vision VNRecognizeTextRequest ciktisini JSON olarak uretir.
// Uretim backend'inden tamamen bagimsizdir; dis ag veya model istegi yapmaz.

struct RegionOut: Encodable {
  let text: String
  let confidence: Float
  let bbox: BBoxOut
}

struct BBoxOut: Encodable {
  let x: Double
  let y: Double
  let width: Double
  let height: Double
}

struct PageOut: Encodable {
  let page: Int
  let width: Int
  let height: Int
  let text: String
  let regions: [RegionOut]
}

struct OcrOutput: Encodable {
  let status: String
  let engine: String
  let engineVersion: String
  let coordinateSystem: String
  let languages: [String]
  let durationMs: Int
  let error: String?
  let pages: [PageOut]
}

let engineVersion = ProcessInfo.processInfo.operatingSystemVersionString
let coordinateSystem = "normalized-top-left"
let maxBytes = 10 * 1024 * 1024
let maxPixels = 40_000_000
let maxPages = 10

func emit(_ out: OcrOutput) -> Never {
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys]
  if let data = try? encoder.encode(out), let str = String(data: data, encoding: .utf8) {
    print(str)
  }
  exit(0)
}

func recognizeImage(_ cgImage: CGImage, languages: [String]) throws -> (String, [RegionOut]) {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.recognitionLanguages = languages
  request.usesLanguageCorrection = true
  let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
  try handler.perform([request])
  let observations = request.results ?? []
  // Okuma sirasi: yukaridan asagiya (Vision y ekseni alttan baslar), sonra soldan saga.
  let sorted = observations.sorted { a, b in
    let dy = abs(a.boundingBox.midY - b.boundingBox.midY)
    if dy > 0.025 { return a.boundingBox.midY > b.boundingBox.midY }
    return a.boundingBox.minX < b.boundingBox.minX
  }
  var lines: [String] = []
  var regions: [RegionOut] = []
  for obs in sorted {
    guard let top = obs.topCandidates(1).first else { continue }
    let trimmed = top.string.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { continue }
    lines.append(trimmed)
    let box = obs.boundingBox
    regions.append(RegionOut(
      text: trimmed,
      confidence: top.confidence,
      bbox: BBoxOut(
        x: (box.origin.x * 10000).rounded() / 10000,
        y: ((1.0 - box.origin.y - box.size.height) * 10000).rounded() / 10000,
        width: (box.size.width * 10000).rounded() / 10000,
        height: (box.size.height * 10000).rounded() / 10000
      )
    ))
  }
  return (lines.joined(separator: "\n"), regions)
}

let startTime = Date()
let args = CommandLine.arguments
if args.count < 2 {
  emit(OcrOutput(status: "corrupt-input", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: ["tr-TR", "en-US"], durationMs: 0, error: "Girdi dosya yolu eksik.", pages: []))
}
let filePath = args[1]
let languages = args.count >= 3 && !args[2].isEmpty ? args[2].split(separator: ",").map(String.init) : ["tr-TR", "en-US"]
let onlyPages: Set<Int>? = args.count >= 4 && !args[3].isEmpty
  ? Set(args[3].split(separator: ",").compactMap { Int($0) })
  : nil
let url = URL(fileURLWithPath: filePath)

guard let attrs = try? FileManager.default.attributesOfItem(atPath: filePath),
      let fileSize = attrs[.size] as? Int else {
  emit(OcrOutput(status: "corrupt-input", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: 0, error: "Girdi dosyasi okunamadi.", pages: []))
}
if fileSize <= 0 {
  emit(OcrOutput(status: "corrupt-input", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: 0, error: "Girdi dosyasi bos.", pages: []))
}
if fileSize > maxBytes {
  emit(OcrOutput(status: "limit-exceeded", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: 0, error: "Dosya boyutu yerel OCR sinirini asiyor.", pages: []))
}

let ext = url.pathExtension.lowercased()
var pagesOut: [PageOut] = []

if ext == "pdf" {
  guard let pdf = PDFDocument(url: url), pdf.pageCount > 0 else {
    let ms = Int(Date().timeIntervalSince(startTime) * 1000)
    emit(OcrOutput(status: "corrupt-input", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: ms, error: "PDF dosyasi acilamadi.", pages: []))
  }
  if pdf.pageCount > maxPages {
    let ms = Int(Date().timeIntervalSince(startTime) * 1000)
    emit(OcrOutput(status: "limit-exceeded", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: ms, error: "PDF sayfa sayisi yerel OCR sinirini asiyor.", pages: []))
  }
  for idx in 0..<pdf.pageCount {
    let pageNumber = idx + 1
    if let filter = onlyPages, !filter.contains(pageNumber) { continue }
    guard let page = pdf.page(at: idx) else { continue }
    let mediaBox = page.bounds(for: .mediaBox)
    let scale: CGFloat = 2.0
    let width = max(1, Int((mediaBox.width * scale).rounded()))
    let height = max(1, Int((mediaBox.height * scale).rounded()))
    if width * height > maxPixels {
      let ms = Int(Date().timeIntervalSince(startTime) * 1000)
      emit(OcrOutput(status: "limit-exceeded", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: ms, error: "PDF sayfa piksel siniri asildi.", pages: []))
    }
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
      continue
    }
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    ctx.scaleBy(x: scale, y: scale)
    page.draw(with: .mediaBox, to: ctx)
    guard let cgImage = ctx.makeImage() else { continue }
    do {
      let (text, regions) = try recognizeImage(cgImage, languages: languages)
      pagesOut.append(PageOut(page: pageNumber, width: width, height: height, text: text, regions: regions))
    } catch {
      let ms = Int(Date().timeIntervalSince(startTime) * 1000)
      emit(OcrOutput(status: "engine-missing", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: ms, error: "Yerel Apple Vision OCR motoru bu ortamda calistirilamadi.", pages: []))
    }
  }
} else {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    let ms = Int(Date().timeIntervalSince(startTime) * 1000)
    emit(OcrOutput(status: "corrupt-input", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: ms, error: "Gorsel dosyasi cozumlenemedi.", pages: []))
  }
  let width = cgImage.width
  let height = cgImage.height
  if width <= 0 || height <= 0 || width * height > maxPixels {
    let ms = Int(Date().timeIntervalSince(startTime) * 1000)
    emit(OcrOutput(status: "limit-exceeded", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: ms, error: "Gorsel piksel siniri asildi.", pages: []))
  }
  do {
    let (text, regions) = try recognizeImage(cgImage, languages: languages)
    pagesOut.append(PageOut(page: 1, width: width, height: height, text: text, regions: regions))
  } catch {
    let ms = Int(Date().timeIntervalSince(startTime) * 1000)
    emit(OcrOutput(status: "engine-missing", engine: "apple-vision", engineVersion: engineVersion, coordinateSystem: coordinateSystem, languages: languages, durationMs: ms, error: "Yerel Apple Vision OCR motoru bu ortamda calistirilamadi.", pages: []))
  }
}

let ms = Int(Date().timeIntervalSince(startTime) * 1000)
let hasText = pagesOut.contains { !$0.text.isEmpty }
emit(OcrOutput(
  status: hasText ? "ok" : "empty-ocr",
  engine: "apple-vision",
  engineVersion: engineVersion,
  coordinateSystem: coordinateSystem,
  languages: languages,
  durationMs: ms,
  error: hasText ? nil : "Gorselde okunabilir metin bulunamadi.",
  pages: pagesOut
))
