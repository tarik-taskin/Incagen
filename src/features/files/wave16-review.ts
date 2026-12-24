// TASK-0041/311-360: Grafik/yazdırma ayarları, inceleme paketi manifest doğrulama ve geçmiş filtre/sayfalama.

// 0041/341-350: İnceleme paketi manifest oluşturucu (özgün belgeler varsayılan hariç, çakışan adlar güvenli ayrılır).
export function buildReviewPackageManifest(
  files: readonly { name: string; kind: "summary" | "chart" | "source"; bytes: number; sha256: string }[],
  options?: { includeSources?: boolean; schemaVersion?: string },
) {
  const includeSources = options?.includeSources ?? false;
  const schemaVersion = options?.schemaVersion ?? "1.0";
  const selected = files.filter(f => includeSources || f.kind !== "source");
  const seen = new Map<string, number>();
  const entries = selected.map(f => {
    const count = (seen.get(f.name) ?? 0) + 1;
    seen.set(f.name, count);
    const safeName = count === 1 ? f.name : `${f.name.replace(/(\.[^.]+)$/, "")}-${count}${/\.[^.]+$/.exec(f.name)?.[0] ?? ""}`;
    return { originalName: f.name, packagedName: safeName, kind: f.kind, bytes: f.bytes, sha256: f.sha256 };
  });
  return {
    schemaVersion,
    readOnly: schemaVersion !== "1.0",
    fileCount: entries.length,
    totalBytes: entries.reduce((s, e) => s + e.bytes, 0),
    sourcesExcludedByDefault: !includeSources,
    entries,
  };
}

// 0041/351-360: Çoklu durum/tür/tarih filtreleme, en dar filtreyi tespit ve eşit zaman damgasında kararsız tekrarı önleme.
export function filterHistoryRecords(
  records: readonly { id: string; status: string; fileType: string; createdAtMs: number; name: string }[],
  filter: { statuses?: readonly string[]; fileType?: string; fromMs?: number; toMs?: number; query?: string },
) {
  const q = filter.query?.trim().toLowerCase() ?? "";
  const counts = {
    status: filter.statuses?.length ? records.filter(r => filter.statuses!.includes(r.status)).length : records.length,
    fileType: filter.fileType ? records.filter(r => r.fileType === filter.fileType).length : records.length,
    date: records.filter(r => (filter.fromMs === undefined || r.createdAtMs >= filter.fromMs) && (filter.toMs === undefined || r.createdAtMs <= filter.toMs)).length,
    query: q ? records.filter(r => r.name.toLowerCase().includes(q)).length : records.length,
  };

  const matched = records
    .filter(r => !filter.statuses?.length || filter.statuses.includes(r.status))
    .filter(r => !filter.fileType || r.fileType === filter.fileType)
    .filter(r => filter.fromMs === undefined || r.createdAtMs >= filter.fromMs)
    .filter(r => filter.toMs === undefined || r.createdAtMs <= filter.toMs)
    .filter(r => !q || r.name.toLowerCase().includes(q))
    .sort((a, b) => b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id));

  const narrowestFilter = matched.length === 0
    ? Object.entries(counts).sort((a, b) => a[1] - b[1])[0]?.[0] ?? null
    : null;

  return { matched, counts, narrowestFilter };
}

// 0041/311-340: Grafik serisi görünür ölçek, ters sıralama ve yazdırma önerisi.
export function computeChartViewConfig(
  points: readonly { label: string; value: number | null }[],
  options?: { reverse?: boolean; columnCount?: number; locale?: string },
) {
  const valid = points.filter(p => typeof p.value === "number" && Number.isFinite(p.value)).map(p => p.value!);
  const minVal = valid.length > 0 ? Math.min(...valid) : 0;
  const maxVal = valid.length > 0 ? Math.max(...valid) : 0;
  const ordered = options?.reverse ? [...points].reverse() : [...points];
  const recommendedOrientation = (options?.columnCount ?? 0) > 6 ? "landscape" : "portrait";
  return {
    ordered,
    minVal,
    maxVal,
    showZeroLine: minVal < 0 && maxVal > 0,
    recommendedOrientation,
    isRtl: options?.locale === "ar",
    gapCount: points.length - valid.length,
  };
}
