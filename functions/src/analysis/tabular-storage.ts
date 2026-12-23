import { gunzipSync, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { AnalysisPacketBudgetError, parsedDocumentSchema } from "./input-packet";
import { aiResultSchema, validateAiResult, type AiResult } from "./result-contract";
import { PARSING_LIMITS, resolveAnalysisSourcePath, type ManifestEntry, type ParsedDocument, type Report } from "../contracts";
import { decodeUtf8, hasCellValue, normalizeColumns } from "../parsing/common";
import { detectCsvDelimiter, isBlankDelimitedRecord, MAX_DELIMITED_RECORD_SIZE } from "../parsing/delimited";
import { AI_JOB_LIMITS, resultLocaleSchema, tableAuditSelectionSchema, workerResultSchema, type AiJob, type AnalysisAccess, type AnalysisTable, type FullTableAuditIssue, type FullTableAuditResult, type ResultLocale, type TableAuditSelection, type TableSelection, type WorkerResult } from "./tabular-contract";
import { tabularAnalysisAccess } from "./tabular-rollout";

// Tekilleştirme anahtarı kaynak/ayar/dile bağlıdır; aynı istek yeni ücretli çağrı başlatmaz.
export function analysisFingerprint(sourceHash: string, sourceId: string, selection: TableSelection, locale: string) {
  return createHash("sha256").update(JSON.stringify([sourceHash, sourceId, selection.sheet, selection.valueColumn, selection.groupColumn, selection.aggregation, selection.numberFormat, selection.unit, locale])).digest("hex");
}

const idRequest = z.object({ id: z.string().uuid(), auditSelection: tableAuditSelectionSchema.optional() }).strict();
const FULL_AUDIT_ISSUE_LIMIT = 50;
const FULL_AUDIT_MAX_MS = 5_000;
const SAMPLE_ROW_LIMIT = 5;
const SAMPLE_CELL_MAX_LENGTH = 120;
const SAMPLE_CELL_MAX_BYTES = 180;
const ANALYSIS_ROW_LIMIT = 5000;
const ANALYSIS_TABLE_LIMITS = { rows: ANALYSIS_ROW_LIMIT, groups: 12, attempts: AI_JOB_LIMITS.attempts };
const RAW_SOURCE_MAX_BYTES = 25 * 1024 * 1024;
export const ANALYSIS_TABLES_MAX_BYTES = 512 * 1024;
const artifactLimits = { json: 4 * 1024 * 1024, gzip: 2 * 1024 * 1024 } as const;
export interface AiArtifactMeta {
  attemptId: string;
  artifactSha256: string;
  preparationAttempt: string;
  completedAt?: number;
}
export interface AiArtifact { version: 1; result: AiResult; sources: ParsedDocument[]; scope: WorkerResult["scope"]; locale: ResultLocale | null; meta?: AiArtifactMeta }

// Rapor sonucu için yer ayırır ve tek başına sığmayan kaynakları model çağrısından önce durdurur.
export function assertAiArtifactSourceBudget(source: Omit<AiArtifact, "result">) {
  const bytes = Buffer.from(JSON.stringify(source));
  const resultFieldBytes = Buffer.byteLength(',"result":');
  const projectedSize = bytes.length + resultFieldBytes + AI_JOB_LIMITS.outputBytes;
  if (projectedSize > artifactLimits.json) throw new AnalysisPacketBudgetError(projectedSize, artifactLimits.json);
  const compressed = gzipSync(bytes);
  if (compressed.length > artifactLimits.gzip) throw new AnalysisPacketBudgetError(compressed.length, artifactLimits.gzip);
}

// Yazma ve okuma aynı açılım ve gzip sınırını kullandığı için kabul edilen rapor daha sonra açılabilir.
export function encodeAiArtifact(artifact: AiArtifact) {
  const bytes = Buffer.from(JSON.stringify(artifact));
  if (bytes.length > artifactLimits.json) throw new AnalysisPacketBudgetError(bytes.length, artifactLimits.json);
  const compressed = gzipSync(bytes);
  if (compressed.length > artifactLimits.gzip) throw new AnalysisPacketBudgetError(compressed.length, artifactLimits.gzip);
  return { compressed, sha256: createHash("sha256").update(bytes).digest("hex") };
}

// Depolama metadata'sından bağımsız olarak gerçek gzip baytını, açılımı ve sonucu hash ile doğrular.
export function decodeAiArtifact(compressed: Buffer, expectedSha256: string): unknown {
  if (compressed.length > artifactLimits.gzip) throw new AnalysisPacketBudgetError(compressed.length, artifactLimits.gzip);
  const bytes = gunzipSync(compressed, { maxOutputLength: artifactLimits.json });
  if (createHash("sha256").update(bytes).digest("hex") !== expectedSha256) throw new Error("Report digest does not match.");
  return JSON.parse(bytes.toString("utf8"));
}

// Metni UTF-8 bayt sınırına ve karakter sayısına göre Unicode çiftlerini bölmeden kısaltır.
function truncateUtf8(text: string, maxChars: number, maxBytes: number): string {
  if (text.length <= maxChars && Buffer.byteLength(text, "utf8") <= maxBytes) return text;
  const ellipsis = "…";
  const ellipsisBytes = Buffer.byteLength(ellipsis, "utf8");
  if (maxChars <= 1 || maxBytes <= ellipsisBytes) return "";
  let out = "";
  let chars = 0;
  let bytes = 0;
  for (const ch of text) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    if (chars + 1 >= maxChars || bytes + chBytes + ellipsisBytes > maxBytes) break;
    out += ch;
    chars += 1;
    bytes += chBytes;
  }
  return `${out}${ellipsis}`;
}

// Örnek satır hücresini tablo katalog boyutunu aşmayacak biçimde güvenli metin/sayı değerine indirger.
function previewCell(cell: string | number | boolean | null | undefined, maxChars = SAMPLE_CELL_MAX_LENGTH, maxBytes = SAMPLE_CELL_MAX_BYTES): string | number | boolean | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === "string") return truncateUtf8(cell, maxChars, maxBytes);
  return cell;
}

// Kısaltılmış hücreyi özgün değer gibi değerlendirmemek için sütun işaretlerini her bütçe adımında taşır.
function previewRow(
  row: number,
  cells: NonNullable<AnalysisTable["sampleRows"]>[number]["values"],
  clippedColumns: readonly number[] = [],
  maxChars = SAMPLE_CELL_MAX_LENGTH,
  maxBytes = SAMPLE_CELL_MAX_BYTES,
) {
  const clipped = new Set(clippedColumns);
  const values = cells.map((cell, index) => {
    const value = previewCell(cell, maxChars, maxBytes);
    if (typeof cell === "string" && value !== cell) clipped.add(index);
    return value;
  });
  const hasEllipsis = values.some(value => typeof value === "string" && value.endsWith("…"));
  return { row, values, ...(clipped.size > 0 || hasEllipsis ? { clippedColumns: [...clipped] } : {}) };
}

// Callable zarfı ve limitler dahil katalog yanıtının gerçek UTF-8 boyutunu ölçer.
function catalogBytes(tables: AnalysisTable[], access: AnalysisAccess = "invite-required"): number {
  return Buffer.byteLength(JSON.stringify({ result: { tables, limits: ANALYSIS_TABLE_LIMITS, access } }), "utf8");
}

// Hazırlığın CSV ayrıştırıcısıyla fiziksel dosya satırını ve sınırlı örnekleri çıkarır.
export function parseCsvTablePreview(data: Buffer, source: Pick<Report["sources"][number], "id" | "name">): AnalysisTable {
  const table: AnalysisTable = {
    sourceId: source.id, fileName: source.name, sheet: null, columns: [],
    rows: 0, nonEmptyRows: 0, sampleRows: [], sampleRowNumbering: "file-line",
  };
  let lastLine = 0;
  let problem: AnalysisTable["unavailableReason"];

  try {
    const text = decodeUtf8(data);
    parse(text, {
      delimiter: detectCsvDelimiter(text),
      raw: true,
      relax_column_count: true,
      max_record_size: MAX_DELIMITED_RECORD_SIZE,
      on_record(value: unknown, context) {
        // csv-parse wraps the record when its raw option is enabled.
        const entry = value as { record: string[]; raw: string };
        const startLine = lastLine + 1;
        lastLine = context.lines;
        const blank = isBlankDelimitedRecord(entry.record, entry.raw);
        if (!table.columns.length) {
          if (blank) return null;
          if (entry.record.length > PARSING_LIMITS.tableColumns) throw new Error("column-limit");
          table.columns = normalizeColumns(entry.record, entry.record.length);
          return null;
        }

        const width = table.columns.length;
        if (!blank && entry.record.length !== width) {
          problem = "inconsistent-columns";
          throw new Error(problem);
        }
        table.rows += 1;
        if (table.rows > PARSING_LIMITS.tableRows || table.rows * width > PARSING_LIMITS.tableCells) throw new Error("table-limit");
        if (!blank && entry.record.some(hasCellValue)) table.nonEmptyRows! += 1;
        if (table.sampleRows!.length < SAMPLE_ROW_LIMIT) {
          const values = blank ? Array<null>(width).fill(null) : entry.record;
          table.sampleRows!.push(previewRow(startLine, values));
        }
        return null;
      },
    });
  } catch {
    return { ...table, sampleRows: [], unavailableReason: problem ?? "unreadable-table" };
  }

  if (table.nonEmptyRows === 0) table.unavailableReason = "empty-table";
  else if (table.rows > ANALYSIS_ROW_LIMIT) table.unavailableReason = "row-limit";
  return table;
}

// Katalog JSON bayt boyutu 512 KiB bütçesini aşarsa tablo ve sütun bilgisini koruyarak örnekleri kademeli daraltır.
export function fitAnalysisTablesBudget(tables: AnalysisTable[], maxBytes = ANALYSIS_TABLES_MAX_BYTES): AnalysisTable[] {
  if (catalogBytes(tables) <= maxBytes) return tables;

  let current = tables.map(table => ({ ...table, sampleRows: table.sampleRows ? [...table.sampleRows] : undefined }));

  // 1. Aşama: Örnek satır sayısını tüm tablolarda eşit biçimde azalt (4 → 3 → 2 → 1).
  for (let rowLimit = SAMPLE_ROW_LIMIT - 1; rowLimit >= 1; rowLimit -= 1) {
    current = current.map(table => (
      table.sampleRows && table.sampleRows.length > rowLimit
        ? { ...table, sampleRows: table.sampleRows.slice(0, rowLimit) }
        : table
    ));
    if (catalogBytes(current) <= maxBytes) return current;
  }

  // 2. Aşama: Tek örnek satır hâlâ bütçeyi aşıyorsa hücre metin uzunluğunu ve UTF-8 baytını daralt.
  for (const [maxChars, maxCellBytes] of [[60, 80], [32, 48], [16, 24], [8, 12]] as const) {
    current = current.map(table => (
      table.sampleRows && table.sampleRows.length > 0
        ? {
          ...table,
          sampleRows: table.sampleRows.map(sample => previewRow(sample.row, sample.values, sample.clippedColumns, maxChars, maxCellBytes)),
        }
        : table
    ));
    if (catalogBytes(current) <= maxBytes) return current;
  }

  // 3. Aşama: Örnekler bütçeye sığmıyorsa örnekleri kaldırıp tablo ve sütun katalog bilgisini koru.
  return current.map(table => ({ ...table, sampleRows: [] }));
}

// Hazırlanan CSV/XLSX belgelerinden küçük satır örnekli, bütçe uyumlu ve durum açıklamalı tablo kataloğu oluşturur; tam kopya üretmez.
export async function buildAnalysisTables(
  sources: Report["sources"],
  loadDocument: (source: Report["sources"][number]) => Promise<ParsedDocument>,
  loadRawSource?: (source: Report["sources"][number]) => Promise<Buffer | null>,
): Promise<AnalysisTable[]> {
  const tables: AnalysisTable[] = [];
  for (const source of sources.filter(item => /\.(csv|xlsx)$/i.test(item.name))) {
    if (/\.csv$/i.test(source.name) && loadRawSource) {
      let raw: Buffer | null = null;
      try {
        raw = await loadRawSource(source);
      } catch {
        // Ham CSV okunamazsa türetilmiş belge yoluna (kayıt sırası) düş.
      }
      if (raw) {
        tables.push(parseCsvTablePreview(raw, source));
        continue;
      }
    }
    let document: ParsedDocument;
    try {
      document = await loadDocument(source);
    } catch {
      tables.push({ sourceId: source.id, fileName: source.name, sheet: null, columns: [], rows: 0, nonEmptyRows: 0, sampleRows: [], unavailableReason: "unreadable-table" });
      continue;
    }
    const tableChunks = document.chunks.filter(chunk => chunk.kind === "table" && chunk.table);
    // Legacy CSV locators lack a reliable physical line contract.
    const sampleRowNumbering = document.extension === "xlsx" && tableChunks.every(chunk => chunk.locator.rowStart !== undefined)
      ? "file-line" : "record";
    if (tableChunks.length === 0) {
      tables.push({ sourceId: source.id, fileName: source.name, sheet: null, columns: [], rows: 0, nonEmptyRows: 0, sampleRows: [], sampleRowNumbering, unavailableReason: "empty-table" });
      continue;
    }
    for (const chunk of tableChunks) {
      const sheet = chunk.locator.sheet ?? null;
      const chunkRows = chunk.table!.rows;
      let table = tables.find(item => item.sourceId === source.id && item.sheet === sheet);
      if (!table) {
        table = { sourceId: source.id, fileName: source.name, sheet, columns: chunk.table!.columns, rows: 0, nonEmptyRows: 0, sampleRows: [], sampleRowNumbering };
        tables.push(table);
      } else if (JSON.stringify(table.columns) !== JSON.stringify(chunk.table!.columns)) {
        table.unavailableReason = "inconsistent-columns";
        continue;
      }
      const rowStart = sampleRowNumbering === "file-line" ? chunk.locator.rowStart! : table.rows + 1;
      table.rows += chunkRows.length;
      for (let offset = 0; offset < chunkRows.length; offset++) {
        const row = chunkRows[offset];
        const hasContent = row.some(hasCellValue);
        if (hasContent) table.nonEmptyRows = (table.nonEmptyRows ?? 0) + 1;
        if ((table.sampleRows?.length ?? 0) < SAMPLE_ROW_LIMIT) {
          table.sampleRows!.push(previewRow(rowStart + offset, row));
        }
      }
    }
  }
  for (const table of tables) {
    if (table.unavailableReason) continue;
    if (table.columns.length === 0) table.unavailableReason = "unreadable-table";
    else if (table.rows === 0 || (table.nonEmptyRows ?? 0) === 0) table.unavailableReason = "empty-table";
    else if (table.rows > ANALYSIS_ROW_LIMIT) table.unavailableReason = "row-limit";
  }
  return fitAnalysisTablesBudget(tables, ANALYSIS_TABLES_MAX_BYTES);
}

// İstemciden dosya yolu alınmaz; yalnız oturum UID'sine ait tamamlanmış hazırlık kullanılabilir.
export async function preparedAnalysis(uid: string | undefined, id: string) {
  if (!uid) throw new HttpsError("unauthenticated", "Giriş gerekli.");
  const db = getFirestore();
  const [owner, snap] = await Promise.all([db.doc(`users/${uid}`).get(), db.doc(`users/${uid}/analyses/${id}`).get()]);
  if (!snap.exists) throw new HttpsError("not-found", "Analiz bulunamadı.");
  if (owner.data()?.deletingAccount || snap.data()?.status !== "completed") throw new HttpsError("failed-precondition", "Önce belge hazırlığını tamamlayın.");
  const data = snap.data()!;
  if (!data.report || !z.string().uuid().safeParse(data.artifactAttempt).success) throw new HttpsError("failed-precondition", "Kaynak hazırlığı bulunamadı.");
  return { ref: snap.ref, data: data as typeof data & { report: Report; artifactAttempt: string; objective: string; manifest?: Record<string, ManifestEntry>; ai?: AiJob } };
}

// Sıkıştırılmış içerik de açılım sınırına tabidir; SHA ve kaynak kimliği hazırlık raporuyla eşleşir.
// Hazırlık sürümüne bağlı belgeyi boyut, şema ve kaynak bilgileriyle doğrular.
export async function preparedDocument(uid: string, id: string, attempt: string, source: Report["sources"][number]) {
  const file = getStorage().bucket().file(`derived/${uid}/analyses/${id}/${attempt}/${source.id}.json.gz`);
  const [metadata] = await file.getMetadata();
  if (Number(metadata.size) > 8 * 1024 * 1024) throw new HttpsError("resource-exhausted", "Kaynak kapsamı çok büyük.");
  const [data] = await file.download();
  const document = parsedDocumentSchema.parse(JSON.parse(gunzipSync(data, { maxOutputLength: 16 * 1024 * 1024 }).toString("utf8")));
  if (document.sourceId !== source.id || document.sha256 !== source.sha256 || document.fileName !== source.name) throw new HttpsError("failed-precondition", "Kaynak doğrulanamadı.");
  return document;
}

// Salt okunur ön kontrol yalnız seçilen hazırlanmış kaynağa bakar ve katı kapsam hatasını döndürür.
export async function verifyPreparedSelection(uid: string, id: string, attempt: string, source: Report["sources"][number], selection: TableSelection) {
  const tables = await buildAnalysisTables([source], selected => preparedDocument(uid, id, attempt, selected));
  const table = tables.find(item => item.sheet === selection.sheet);
  const reason = table?.unavailableReason;
  if (!table || reason) {
    throw new HttpsError("failed-precondition", "Seçilen hazırlanmış tablo okunamadı.", {
      analysisFailure: reason === "row-limit" || reason === "empty-table" ? reason : "invalid-data",
    });
  }
  if (selection.valueColumn !== null && selection.valueColumn >= table.columns.length) {
    throw new HttpsError("failed-precondition", "Ölçüm sütunu seçilen tabloda yok.", { analysisFailure: "invalid-measure" });
  }
  if (selection.groupColumn !== null && selection.groupColumn >= table.columns.length) {
    throw new HttpsError("failed-precondition", "Gruplama sütunu seçilen tabloda yok.", { analysisFailure: "invalid-group" });
  }
}

// CSV önizlemesi için özgün (veya sürümlü) dosyayı boyut ve SHA-256 kontrolüyle okur; erişilemezse null döner.
async function verifiedRawCsv(uid: string, id: string, source: Report["sources"][number], manifest?: Record<string, ManifestEntry>): Promise<Buffer | null> {
  if (!/\.csv$/i.test(source.name) || source.size <= 0 || source.size > RAW_SOURCE_MAX_BYTES) return null;
  try {
    const file = getStorage().bucket().file(resolveAnalysisSourcePath(uid, id, source.id, manifest));
    const [metadata] = await file.getMetadata();
    if (Number(metadata.size) !== source.size || Number(metadata.size) > RAW_SOURCE_MAX_BYTES) return null;
    const [raw] = await file.download();
    if (createHash("sha256").update(raw).digest("hex") !== source.sha256) return null;
    return raw;
  } catch {
    return null;
  }
}

// Sayı hücresini seçilen biçimde (plain, tr, en) sıkı doğrular; belirsiz çift biçimli sayıyı işaretler.
function inspectNumericCell(raw: string, format: TableSelection["numberFormat"]): { status: "ok" | "invalid" | "format-mismatch" | "ambiguous"; decimals: number; interpretations?: { tr: string; en: string } } {
  const value = raw.trim().replace(/\s+/g, "");
  const isPlain = /^-?\d+(?:\.\d+)?$/.test(value);
  const isTr = /^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/.test(value);
  const isEn = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(value);
  const ambiguousThousand = /^-?\d{1,3}\.\d{3}$/.test(value) || /^-?\d{1,3},\d{3}$/.test(value);
  if (ambiguousThousand && format !== "plain") {
    const asDotDecimal = value.replace(",", ".");
    const asThousands = value.replace(/[.,]/g, "");
    return {
      status: "ambiguous",
      decimals: 0,
      interpretations: value.includes(".")
        ? { tr: asThousands, en: asDotDecimal }
        : { tr: asDotDecimal, en: asThousands },
    };
  }
  const ok = format === "plain" ? isPlain : format === "tr" ? isTr : isEn;
  if (!ok) {
    if (isPlain || isTr || isEn) return { status: "format-mismatch", decimals: 0 };
    return { status: "invalid", decimals: 0 };
  }
  const decSep = format === "tr" ? "," : ".";
  const decIdx = value.indexOf(decSep);
  return { status: "ok", decimals: decIdx >= 0 ? value.length - decIdx - 1 : 0 };
}

// 061-070: Hazırlanmış tablonun tamamını ücretli çağrı ve kota tüketimi olmadan sınırlı bütçeyle denetler.
export function auditPreparedTable(
  doc: ParsedDocument,
  selection: TableAuditSelection,
  preparationAttempt: string,
  options: { maxRows?: number; maxMs?: number; rowNumbers?: number[]; rowNumbering?: "file-line" | "record" } = {},
): FullTableAuditResult {
  const maxRows = options.maxRows ?? ANALYSIS_ROW_LIMIT;
  const maxMs = options.maxMs ?? FULL_AUDIT_MAX_MS;
  const startMs = Date.now();
  const isCurrency = selection.unit === "TRY" || selection.unit === "USD" || selection.unit === "EUR";
  const allRows: { values: (string | number | boolean | null)[]; physicalRow: number }[] = [];
  const rowNumbering = options.rowNumbering ?? (doc.extension === "xlsx" && doc.chunks.every(c => !c.table || c.locator.rowStart !== undefined) ? "file-line" : "record");
  let recordIdx = 0;
  for (const chunk of doc.chunks) {
    if (!chunk.table) continue;
    if ((chunk.locator.sheet ?? null) !== selection.sheet) continue;
    for (let offset = 0; offset < chunk.table.rows.length; offset += 1) {
      const row = chunk.table.rows[offset];
      recordIdx += 1;
      const physicalRow = options.rowNumbers?.[recordIdx - 1]
        ?? (rowNumbering === "file-line" && typeof chunk.locator.rowStart === "number" ? chunk.locator.rowStart + offset : recordIdx);
      allRows.push({ values: row, physicalRow });
    }
  }
  const totalRows = allRows.length;
  const groups = new Set<string>();
  const issues: FullTableAuditIssue[] = [];
  let scannedRows = 0;
  let invalidMeasureCount = 0;
  let blankMeasureCount = 0;
  let formatMismatchCount = 0;
  let precisionErrorCount = 0;
  let blankGroupCount = 0;
  let ambiguousFormatCount = 0;
  let truncatedIssues = 0;
  let firstErrorRow: number | null = null;

  const pushIssue = (issue: FullTableAuditIssue, isError: boolean) => {
    if (isError && firstErrorRow === null) firstErrorRow = issue.row;
    if (issues.length < FULL_AUDIT_ISSUE_LIMIT) issues.push(issue);
    else truncatedIssues += 1;
  };

  for (const item of allRows) {
    if (scannedRows >= maxRows || (scannedRows > 0 && scannedRows % 250 === 0 && Date.now() - startMs >= maxMs)) break;
    scannedRows += 1;
    if (!item.values.some(hasCellValue)) continue;

    if (selection.aggregation !== "count" && selection.valueColumn !== null) {
      const cell = item.values[selection.valueColumn];
      if (!hasCellValue(cell)) {
        blankMeasureCount += 1;
        pushIssue({ row: item.physicalRow, code: "blank-measure", sheet: selection.sheet, rowNumbering }, true);
      } else {
        const numeric = inspectNumericCell(String(cell), selection.numberFormat);
        if (numeric.status === "ambiguous") {
          ambiguousFormatCount += 1;
          pushIssue({
            row: item.physicalRow,
            code: "ambiguous-format",
            sheet: selection.sheet,
            rowNumbering,
            interpretations: numeric.interpretations,
          }, false);
        } else if (numeric.status === "format-mismatch") {
          formatMismatchCount += 1;
          pushIssue({ row: item.physicalRow, code: "format-mismatch", sheet: selection.sheet, rowNumbering }, true);
        } else if (numeric.status === "invalid") {
          invalidMeasureCount += 1;
          pushIssue({ row: item.physicalRow, code: "invalid-measure", sheet: selection.sheet, rowNumbering }, true);
        } else if (isCurrency && numeric.decimals > 2) {
          precisionErrorCount += 1;
          pushIssue({ row: item.physicalRow, code: "precision-error", sheet: selection.sheet, rowNumbering }, true);
        }
      }
    }

    if (selection.groupColumn !== null) {
      const groupCell = item.values[selection.groupColumn];
      if (!hasCellValue(groupCell)) {
        blankGroupCount += 1;
        pushIssue({ row: item.physicalRow, code: "blank-group", sheet: selection.sheet, rowNumbering }, true);
      } else {
        groups.add(String(groupCell).trim());
      }
    }
  }

  return {
    mode: "full",
    preparationAttempt,
    sourceId: selection.sourceId,
    sheet: selection.sheet,
    totalRows,
    scannedRows,
    unscannedRows: Math.max(0, totalRows - scannedRows),
    invalidMeasureCount,
    blankMeasureCount,
    formatMismatchCount,
    precisionErrorCount,
    blankGroupCount,
    uniqueGroupCount: groups.size,
    ambiguousFormatCount,
    firstErrorRow,
    countsByCode: {
      "blank-measure": blankMeasureCount,
      "invalid-measure": invalidMeasureCount,
      "format-mismatch": formatMismatchCount,
      "precision-error": precisionErrorCount,
      "blank-group": blankGroupCount,
      "ambiguous-format": ambiguousFormatCount,
    },
    issues,
    truncatedIssues,
  };
}

// Katalog yalnız başlık/konum/adet ve bütçeye sığan en fazla 5 örnek satır döndürür; auditSelection verildiğinde kotasız tam tablo denetimi yapar.
export const getAnalysisTables = onCall({ region: "europe-west1", timeoutSeconds: 60, memory: "512MiB", maxInstances: 2, concurrency: 4 }, async request => {
  const parsed = idRequest.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Geçersiz analiz kimliği.");
  const { data } = await preparedAnalysis(request.auth?.uid, parsed.data.id);
  try {
    if (parsed.data.auditSelection) {
      const auditSel = parsed.data.auditSelection;
      const source = (data.report.sources as Report["sources"]).find(item => item.id === auditSel.sourceId);
      if (!source) throw new HttpsError("not-found", "Kaynak tablo bulunamadı.");
      const doc = await preparedDocument(request.auth!.uid, parsed.data.id, data.artifactAttempt, source);
      let rowNumbers: number[] | undefined;
      let rowNumbering: "file-line" | "record" = "record";
      if (/\.csv$/i.test(source.name)) {
        const raw = await verifiedRawCsv(request.auth!.uid, parsed.data.id, source, data.manifest);
        if (raw) {
          const text = decodeUtf8(raw);
          const delimiter = detectCsvDelimiter(text);
          const parsedLines: number[] = [];
          parse(text, {
            bom: true,
            delimiter,
            raw: true,
            relax_column_count: true,
            max_record_size: MAX_DELIMITED_RECORD_SIZE,
            info: true,
            on_record(val: unknown) {
              const { record, raw: rawRec, info } = val as { record: string[]; raw: string; info: { lines: number } };
              if (isBlankDelimitedRecord(record, rawRec)) return null;
              parsedLines.push(info.lines);
              return record;
            },
          });
          if (parsedLines.length > 1) {
            rowNumbers = parsedLines.slice(1);
            rowNumbering = "file-line";
          }
        }
      }
      return { audit: auditPreparedTable(doc, auditSel, data.artifactAttempt ?? "", { rowNumbers, rowNumbering }) };
    }
    const tables = await buildAnalysisTables(
      data.report.sources,
      source => preparedDocument(request.auth!.uid, parsed.data.id, data.artifactAttempt, source),
      source => verifiedRawCsv(request.auth!.uid, parsed.data.id, source, data.manifest),
    );
    const access = tabularAnalysisAccess(request.auth?.token.incagenTabularBeta);
    if (tables.length > 20 || catalogBytes(tables, access) > ANALYSIS_TABLES_MAX_BYTES) throw new HttpsError("resource-exhausted", "Daha az tablo içeren bir çalışma seçin.");
    return { tables, limits: ANALYSIS_TABLE_LIMITS, access };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("failed-precondition", "Tablo bilgileri okunamadı. Yeniden deneyin.");
  }
});

// Kayıtlı iş seçimi ile artefakt kapsamındaki seçim alanlarının birebir eşleştiğini doğrular.
function selectionsMatch(a: TableSelection, b: TableSelection) {
  return a.sheet === b.sheet
    && a.valueColumn === b.valueColumn
    && a.groupColumn === b.groupColumn
    && a.aggregation === b.aggregation
    && a.numberFormat === b.numberFormat
    && a.unit === b.unit;
}

// Raporun ölçüm/gruplama adlarını ve dolu/boş satır sayılarını saklanan tabloyla karşılaştırır.
function validateStoredScope(scope: AiArtifact["scope"], source: ParsedDocument) {
  const columns = source.chunks[0].table!.columns;
  const { valueColumn, groupColumn } = scope.selection;
  if ((valueColumn === null ? null : columns[valueColumn]) !== scope.measure
    || (groupColumn === null ? null : columns[groupColumn]) !== scope.group) {
    throw new Error("scope-columns-mismatch");
  }
  let rows = 0;
  let emptyRows = 0;
  for (const chunk of source.chunks) {
    const table = chunk.table!;
    if (table.columns.length !== columns.length || table.columns.some((column, index) => column !== columns[index])) {
      throw new Error("scope-columns-mismatch");
    }
    for (const row of table.rows) {
      if (row.length !== columns.length) throw new Error("scope-columns-mismatch");
      if (row.some(hasCellValue)) rows += 1;
      else emptyRows += 1;
    }
  }
  if (rows !== scope.rows || emptyRows !== scope.emptyRows) throw new Error("scope-row-count-mismatch");
}

// Saklanan v1 artefaktının kapsam, dil, kaynak kimliği/hash'i, parça satır/sayfa bağları ile grafik/veri kümesi referanslarını doğrular (yapısal bütünlük kontrolüdür; model kalite kabulü değildir).
export function validateStoredArtifact(
  rawArtifact: unknown,
  expected: {
    analysisId: string;
    objective: string;
    job: Omit<AiJob, "locale"> & { locale: string; fingerprint?: string };
    reportSource?: Report["sources"][number];
  },
): AiArtifact {
  if (!rawArtifact || typeof rawArtifact !== "object") throw new Error("invalid-artifact");
  const candidate = rawArtifact as Partial<AiArtifact>;
  if (candidate.version !== 1) throw new Error("invalid-version");
  const recordedLocale = z.string().regex(/^[a-z]{2}$/).parse(candidate.locale);
  if (recordedLocale !== expected.job.locale) throw new Error("locale-mismatch");
  const scope = workerResultSchema.shape.scope.parse(candidate.scope);
  if (scope.sheet !== expected.job.selection.sheet || !selectionsMatch(scope.selection, expected.job.selection)) {
    throw new Error("scope-mismatch");
  }
  const result = aiResultSchema.parse(candidate.result);
  if (result.analysisId !== expected.analysisId || result.objective !== expected.objective) {
    throw new Error("result-context-mismatch");
  }
  if (!Array.isArray(candidate.sources) || candidate.sources.length !== 1) {
    throw new Error("sources-mismatch");
  }
  const source = parsedDocumentSchema.parse(candidate.sources[0]);
  const reportSource = expected.reportSource;
  if (!reportSource || source.sourceId !== expected.job.sourceId || source.sourceId !== reportSource.id
    || source.sha256 !== reportSource.sha256 || source.fileName !== reportSource.name) {
    throw new Error("source-integrity-mismatch");
  }
  if (source.chunks.length === 0 || source.chunks.some(chunk => chunk.kind !== "table" || !chunk.table || (chunk.locator.sheet ?? null) !== expected.job.selection.sheet)) {
    throw new Error("sheet-integrity-mismatch");
  }
  validateStoredScope(scope, source);
  if (typeof expected.job.fingerprint === "string" && expected.job.fingerprint.length > 0) {
    const computedFingerprint = analysisFingerprint(source.sha256, source.sourceId, scope.selection, recordedLocale);
    if (computedFingerprint !== expected.job.fingerprint) throw new Error("fingerprint-mismatch");
  }
  // Mevcut kaynak, satır aralığı, metrik, veri kümesi ve grafik referans sözleşmesini arayüze dönmeden uygular.
  const validatedResult = validateAiResult(result, {
    analysisId: expected.analysisId,
    objective: expected.objective,
    sources: [{
      id: source.sourceId,
      sha256: source.sha256,
      chunks: source.chunks.map(chunk => ({ id: chunk.id, locator: chunk.locator })),
    }],
    metrics: result.metrics,
    datasets: result.datasets,
  });
  // Eski raporun metni ve doğrulama bağı korunur; artık sunulmayan dil sunum için seçilmez.
  const locale = resultLocaleSchema.safeParse(recordedLocale).data ?? null;
  return { version: 1, result: validatedResult, sources: [source], scope, locale };
}

// Yalnız sahibi tamamlanan, hash'i ve kapsam/kaynak bağı eşleşen sonuç artefaktını okuyabilir; ham Storage yolu istemciden alınmaz.
export const getAnalysisResult = onCall({ region: "europe-west1", timeoutSeconds: 60, memory: "512MiB", maxInstances: 2, concurrency: 4 }, async request => {
  const parsed = idRequest.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Geçersiz analiz kimliği.");
  const { data } = await preparedAnalysis(request.auth?.uid, parsed.data.id);
  const ai = data.ai as (AiJob & { fingerprint?: string; completedAt?: number }) | undefined;
  if (ai?.status !== "completed" || !ai.artifactPath || !ai.artifactSha256 || ai.artifactPath !== `derived/${request.auth!.uid}/analyses/${parsed.data.id}/ai/${ai.attemptId}.json.gz`) throw new HttpsError("failed-precondition", "Analiz sonucu henüz hazır değil.");
  const reportSource = data.report.sources.find(source => source.id === ai.sourceId);
  try {
    const file = getStorage().bucket().file(ai.artifactPath);
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size);
    if (!Number.isSafeInteger(size) || size <= 0 || size > artifactLimits.gzip) throw new Error();
    const [encoded] = await file.download();
    const validated = validateStoredArtifact(decodeAiArtifact(encoded, ai.artifactSha256), {
      analysisId: parsed.data.id,
      objective: data.objective,
      job: ai,
      reportSource,
    });
    return {
      ...validated,
      meta: {
        attemptId: ai.attemptId,
        artifactSha256: ai.artifactSha256,
        preparationAttempt: data.artifactAttempt,
        ...(typeof ai.completedAt === "number" ? { completedAt: ai.completedAt } : {}),
      },
    };
  } catch { throw new HttpsError("failed-precondition", "Analiz sonucu doğrulanamadı. Yeniden yükleyin."); }
});
