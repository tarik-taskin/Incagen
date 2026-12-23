// TASK-0041/091-100: Tarih alanı denetimi, Excel 1900/1904 tabanı ve kayıp gün analizi.

// 091: GG/AA/YYYY ve AA/GG/YYYY arasında belirsiz tarih dizgelerini tespit eder.
export function detectAmbiguousDayMonth(raw: string): boolean {
  const match = /^\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s*$/.exec(raw);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  return a >= 1 && a <= 12 && b >= 1 && b <= 12 && a !== b;
}

// 092: Tarihi ISO (YYYY-MM-DD) veya bölgesel biçim olarak sınıflandırır.
export function classifyIsoVsRegionalDate(raw: string): "iso" | "regional" | "invalid" {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(trimmed)) return "iso";
  if (/^\d{1,2}[./-]\d{1,2}[./-]\d{4}$/.test(trimmed)) return "regional";
  return "invalid";
}

// 093-094: Artık yıl ve ay sonu kurallarıyla takvim tarihinin geçerliliğini doğrular.
export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

// 095-096: Excel seri numarasını 1900/1904 tabanıyla çözer; hayali 1900 artık gününü (60) ve sınır dışı değerleri güvenli reddeder.
const MAX_EXCEL_SERIAL = 2_958_465; // 9999-12-31

export function convertExcelSerialDate(serial: number, epoch: "1900" | "1904" = "1900") {
  if (!Number.isFinite(serial) || serial < 0 || serial > MAX_EXCEL_SERIAL) {
    return { valid: false as const, reason: "invalid-serial" as const, phantomLeapDay: false };
  }
  const whole = Math.floor(serial);
  if (epoch === "1900" && whole === 60) {
    return { valid: false as const, reason: "phantom-1900-leap-day" as const, phantomLeapDay: true };
  }
  const baseUtc = epoch === "1904" ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const adjustedDays = epoch === "1900" && whole < 60 ? whole + 1 : whole;
  const dt = new Date(baseUtc + adjustedDays * 86_400_000);
  if (Number.isNaN(dt.getTime())) {
    return { valid: false as const, reason: "invalid-serial" as const, phantomLeapDay: false };
  }
  return {
    valid: true as const,
    isoDate: dt.toISOString().slice(0, 10),
    epoch,
    phantomLeapDay: false,
  };
}

// 097: Saat dilimi içermeyen zaman bilgisini yerel olarak etiketler.
export function classifyTimestampTimezone(raw: string): "utc-or-offset" | "local" | "not-timestamp" {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed)) return "not-timestamp";
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed) ? "utc-or-offset" : "local";
}

// 098: UTC zamanını belirtilen saat dilimi sapmasına çevirerek takvim günü kaymasını gösterir.
export function previewTimezoneDateShift(isoUtc: string, offsetMinutes: number) {
  const ms = Date.parse(isoUtc);
  if (!Number.isFinite(ms)) throw new Error(`Geçersiz UTC tarih: "${isoUtc}".`);
  const utcDate = new Date(ms).toISOString().slice(0, 10);
  const shifted = new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 10);
  return { utcDate, shiftedDate: shifted, dateShifted: utcDate !== shifted };
}

// 099: En erken ve en geç tarihleri fiziksel kaynak satır numarasına bağlar.
export function findMinMaxDatedRows(rows: readonly { physicalRow: number; isoDate: string }[]) {
  const valid = rows.filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.isoDate));
  if (valid.length === 0) return null;
  let earliest = valid[0];
  let latest = valid[0];
  for (const row of valid) {
    if (row.isoDate < earliest.isoDate) earliest = row;
    if (row.isoDate > latest.isoDate) latest = row;
  }
  return { earliest, latest };
}

// 100: İş günü varsayımı yapmadan takvimdeki eksik günleri sıralı olarak listeler.
export function listMissingCalendarDays(sortedIsoDates: readonly string[]): string[] {
  const unique = Array.from(new Set(sortedIsoDates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
  if (unique.length < 2) return [];
  const present = new Set(unique);
  const startMs = Date.parse(`${unique[0]}T00:00:00Z`);
  const endMs = Date.parse(`${unique[unique.length - 1]}T00:00:00Z`);
  const missing: string[] = [];
  for (let ms = startMs + 86_400_000; ms < endMs; ms += 86_400_000) {
    const day = new Date(ms).toISOString().slice(0, 10);
    if (!present.has(day)) missing.push(day);
  }
  return missing;
}
