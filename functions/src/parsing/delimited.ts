import { parse } from "csv-parse/sync";
import { PARSING_LIMITS, type ParsedCell } from "../contracts";
import { createParsedDocument, createTableChunks, decodeUtf8, DocumentParseError, hasCellValue, normalizeColumns, type ParserInput } from "./common";

export const MAX_DELIMITED_RECORD_SIZE = 100_000;

// Ayraç veya tırnak içeren boş hücrelerden fiziksel boş satırı ayırır.
export function isBlankDelimitedRecord(record: string[], raw: string) {
  return record.length <= 1 && !hasCellValue(raw);
}

// İlk boş olmayan mantıksal başlıkta tırnak dışındaki ayraçları sayar.
export function detectCsvDelimiter(text: string) {
  const counts = new Map([[",", 0], [";", 0], ["\t", 0]]);
  let quoted = false;
  let start = 0;
  for (let end = text.indexOf("\n"); end >= 0 && !hasCellValue(text.slice(start, end)); end = text.indexOf("\n", start)) {
    start = end + 1;
  }
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') index += 1;
      else quoted = !quoted;
    } else if (!quoted && character === "\n") break;
    else if (!quoted && counts.has(character)) counts.set(character, counts.get(character)! + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

// CSV/TSV içeriğini satır ve sütun sınırlarıyla tablo parçalarına dönüştürür.
export function parseDelimitedDocument(input: ParserInput) {
  const text = decodeUtf8(input.data);
  const delimiter = input.extension === "tsv" ? "\t" : detectCsvDelimiter(text);
  let records: string[][];
  try {
    let width: number | undefined;
    records = parse(text, {
      bom: true,
      delimiter,
      raw: true,
      relax_column_count: true,
      max_record_size: MAX_DELIMITED_RECORD_SIZE,
      cast: false,
      on_record(value: unknown) {
        const { record, raw } = value as { record: string[]; raw: string };
        if (isBlankDelimitedRecord(record, raw)) return null;
        width ??= record.length;
        if (record.length !== width) throw new Error("inconsistent-columns");
        return record;
      },
    });
  } catch {
    throw new DocumentParseError("Tablo ayrıştırılamadı; ayraç veya satır yapısını kontrol edin.");
  }
  if (!records.length) throw new DocumentParseError("Tablo veri içermiyor.");
  if (records.length - 1 > PARSING_LIMITS.tableRows) throw new DocumentParseError("Tablo satır sınırını aşıyor.");
  const width = Math.max(...records.map(row => row.length));
  if (!width || width > PARSING_LIMITS.tableColumns) throw new DocumentParseError("Tablo sütun sınırını aşıyor.");
  if ((records.length - 1) * width > PARSING_LIMITS.tableCells) throw new DocumentParseError("Tablo hücre sınırını aşıyor.");
  const columns = normalizeColumns(records[0] as ParsedCell[], width);
  const rows = records.slice(1).map(row => Array.from({ length: width }, (_, index) => row[index] ?? null));
  const chunks = createTableChunks(input.sourceId, columns, rows, { section: "tablo" });
  return createParsedDocument(input, input.extension === "tsv" ? "text/tab-separated-values" : "text/csv", chunks);
}
