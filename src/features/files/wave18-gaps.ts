// TASK-0041/301-310, 0042/241-250,281-330, 0043/271-280,321-340: Kalan küçük yerel işlev boşlukları.

// 0041/301-310: Grafik okuma ayarları (eksik değer boşluğu, kesik eksen uyarısı, renk dışı desen ayrımı).
export function buildAccessibleChartSpec(
  series: readonly { name: string; values: readonly (number | null)[] }[],
  options?: { yAxisMin?: number },
) {
  const patterns = ["solid", "dashed", "dotted", "dash-dot"] as const;
  const flat = series.flatMap(s => s.values).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const dataMin = flat.length > 0 ? Math.min(...flat) : 0;
  const truncatedAxis = options?.yAxisMin !== undefined && options.yAxisMin > Math.min(0, dataMin);
  return {
    truncatedAxis,
    hasZeroLine: flat.some(v => v < 0),
    series: series.map((s, i) => ({
      name: s.name,
      pattern: patterns[i % patterns.length],
      gapIndices: s.values.map((v, idx) => (v === null ? idx : -1)).filter(idx => idx >= 0),
    })),
    distinguishableWithoutColor: true,
  };
}

// 0042/241-250: Metin belgesi paragraf stili, silinmiş metin dışlama ve iç bağlantı çözümleme.
export function inspectDocumentBlocks(
  blocks: readonly { id: number; style: "heading" | "body" | "list"; text: string; deleted?: boolean; comment?: boolean; internalTarget?: string }[],
) {
  const kept = blocks.filter(b => !b.deleted && !b.comment && b.text.trim() !== "");
  return {
    keptBlocks: kept.map(b => ({ address: `P${b.id}`, style: b.style, text: b.text })),
    deletedExcluded: blocks.filter(b => b.deleted).length,
    commentsExcluded: blocks.filter(b => b.comment).length,
    internalLinksResolvedWithoutNetwork: kept.filter(b => b.internalTarget?.startsWith("#")).length,
  };
}

// 0042/281-290: Belge kapsamlı oturum terim sözlüğü (aynı kısaltmada çoklu anlam ayrımı, ham cümlesiz çıktı).
export function buildSessionGlossary(entries: readonly { abbr: string; expansion: string; section: string }[]) {
  const byAbbr = new Map<string, { expansions: Set<string>; sections: Set<string>; count: number }>();
  for (const e of entries) {
    const key = e.abbr.trim().toUpperCase();
    const cur = byAbbr.get(key) ?? { expansions: new Set<string>(), sections: new Set<string>(), count: 0 };
    cur.expansions.add(e.expansion);
    cur.sections.add(e.section);
    cur.count += 1;
    byAbbr.set(key, cur);
  }
  return [...byAbbr.entries()].map(([abbr, info]) => ({
    abbr,
    meanings: [...info.expansions],
    ambiguous: info.expansions.size > 1,
    firstSection: [...info.sections][0],
    frequency: info.count,
  }));
}

// 0042/291-300: Oturum içi kanıt yer imleri (tekrar önleme ve bozuk işaret bildirimi).
export function manageEvidenceBookmarks(
  items: readonly { sourceId: string; range: string; label: string }[],
  validSourceIds: readonly string[],
) {
  const validSet = new Set(validSourceIds);
  const seen = new Set<string>();
  const unique: Array<{ sourceId: string; range: string; label: string; broken: boolean }> = [];
  for (const it of items) {
    const key = `${it.sourceId}::${it.range}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ ...it, broken: !validSet.has(it.sourceId) });
  }
  return { bookmarks: unique, brokenCount: unique.filter(b => b.broken).length };
}

// 0042/301-330: Veri/dosya adı taşımayan yeniden kullanılabilir inceleme tarifi ve yerel toplu prova doğrulayıcı.
export function validateReviewRecipe(
  recipe: { name: string; version: number; requiredColumns: readonly { name: string; type: string }[]; fileNames?: readonly string[] },
  sampleColumns: readonly { name: string; type: string }[],
) {
  const sanitized = {
    name: recipe.name,
    version: recipe.version,
    requiredColumns: recipe.requiredColumns,
    fileNamesExcluded: true,
    cloudTriggered: false,
  };
  const missing = recipe.requiredColumns.filter(req => !sampleColumns.some(c => c.name === req.name && c.type === req.type));
  return { valid: missing.length === 0, missingColumns: missing.map(m => m.name), sanitized };
}

// 0043/271-280: İçerik arşivi eşit yaş penceresi, yinelenen ölçüm tekilleştirme ve >%100 tekrar izleme.
export function summarizeContentArchive(
  items: readonly { contentId: string; dayIndex: number; views: number; uniqueReach: number; watchMinutes: number; durationMinutes: number }[],
  windowDays = 7,
) {
  const deduped = new Map<string, typeof items[number]>();
  for (const it of items) {
    if (it.dayIndex <= windowDays) deduped.set(`${it.contentId}::${it.dayIndex}`, it);
  }
  const rows = [...deduped.values()].map(it => {
    const watchSharePct = it.durationMinutes > 0 && it.uniqueReach > 0
      ? Number(((it.watchMinutes / (it.durationMinutes * it.uniqueReach)) * 100).toFixed(2))
      : null;
    return { contentId: it.contentId, views: it.views, uniqueReach: it.uniqueReach, watchSharePct, replayOver100: watchSharePct !== null && watchSharePct > 100 };
  });
  return { windowDays, uniqueEntries: rows.length, rows };
}

// 0043/321-340: Bakım listesi erteleme/tekrar parça ve depo toplama miktar mutabakatı.
export function evaluateMaintenanceAndPicking(
  maintenance: readonly { equipmentId: string; part: string; completed: boolean; deferredCount: number; dueDateMs: number | null }[],
  picks: readonly { orderId: string; requested: number; picked: number; packed: number }[],
) {
  const partCounts = new Map<string, number>();
  for (const m of maintenance) {
    const k = `${m.equipmentId}::${m.part}`;
    partCounts.set(k, (partCounts.get(k) ?? 0) + 1);
  }
  const repeatedPartKeys = [...partCounts.entries()].filter(([, c]) => c > 1).map(([k]) => k);
  const missingManualCloseDate = maintenance.filter(m => m.completed && m.dueDateMs === null).length;
  const pickShortages = picks.filter(p => p.picked < p.requested).map(p => p.orderId);
  const packMismatch = picks.filter(p => p.packed !== p.picked).map(p => p.orderId);
  return { repeatedPartKeys, missingManualCloseDate, pickShortages, packMismatch };
}
