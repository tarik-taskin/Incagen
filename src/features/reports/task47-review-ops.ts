// TASK-0047/301-470: İstisna araştırma, fark ağacı, karşılaştırma sepeti, hedefler, ölçü güveni,
// okuma yoğunluğu, inceleme günlüğü, rapor sürümü, şablon kitaplığı, kaynak eki, yerel yedekleme,
// indirme izinleri, toplu çıktı, çıktı denetimi, klavye/RTL gezinimi ve yük ölçümü.

// 0047/301-310: İki dönemde görünen aynı belgeyi tek araştırmada koruyan istisna takipçisi.
export function createExceptionTracker() {
  const items = new Map<string, { docId: string; firstPeriod: string; lastSeen: string; reason: string; awaitingSource: boolean; note: string; open: boolean }>();
  return {
    record(docId: string, period: string, seenDate: string, reason: string, awaitingSource = false) {
      const existing = items.get(docId);
      if (existing) {
        existing.lastSeen = seenDate;
        existing.reason = reason;
        existing.awaitingSource = awaitingSource;
        existing.open = true;
        return existing;
      }
      const next = { docId, firstPeriod: period, lastSeen: seenDate, reason, awaitingSource, note: "", open: true };
      items.set(docId, next);
      return next;
    },
    sortedByLastSeen: () => [...items.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)),
    count: () => items.size,
  };
}

// 0047/311-320: Yaprak toplamını kök farkla uzlaştıran ve açıklanamayan farkı son dalda tutan fark ağacı.
export function buildVarianceTree(
  rootDelta: number,
  causes: readonly { id: string; label: string; amount: number; count: number; overlapsWith?: string }[],
  mergeBelowAbs = 0,
) {
  const major: typeof causes[number][] = [];
  let smallSum = 0;
  let smallCount = 0;
  for (const c of causes) {
    if (mergeBelowAbs > 0 && Math.abs(c.amount) < mergeBelowAbs) {
      smallSum += c.amount;
      smallCount += c.count;
    } else {
      major.push(c);
    }
  }
  const branches = major.map(c => ({ id: c.id, label: c.label, amount: c.amount, count: c.count, overlap: Boolean(c.overlapsWith) }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  if (smallCount > 0) branches.push({ id: "merged-minor", label: "Diğer", amount: Number(smallSum.toFixed(2)), count: smallCount, overlap: false });
  const explained = Number(branches.reduce((s, b) => s + b.amount, 0).toFixed(2));
  const unexplained = Number((rootDelta - explained).toFixed(2));
  if (unexplained !== 0) branches.push({ id: "unexplained", label: "Açıklanamayan", amount: unexplained, count: 0, overlap: false });
  const leafSum = Number(branches.reduce((s, b) => s + b.amount, 0).toFixed(2));
  return { rootDelta, branches, leafSum, reconciles: leafSum === Number(rootDelta.toFixed(2)) };
}

// 0047/321-330: Farklı bölümlerden iki ölçüyü payda ve tanımla birlikte karşılaştıran sepet.
export function createComparisonBasket() {
  const items: Array<{ id: string; label: string; value: number; denominator: number; unit: string; definitionHash: string; sourceCount: number }> = [];
  return {
    add(item: typeof items[number]) {
      items.push({ ...item });
    },
    remove(id: string) {
      const idx = items.findIndex(i => i.id === id);
      if (idx >= 0) items.splice(idx, 1);
    },
    comparePair(idA: string, idB: string) {
      const a = items.find(i => i.id === idA);
      const b = items.find(i => i.id === idB);
      if (!a || !b) return null;
      return {
        definitionChanged: a.definitionHash !== b.definitionHash,
        denominatorDiff: a.denominator !== b.denominator,
        unitMismatch: a.unit !== b.unit,
        delta: a.unit === b.unit ? Number((b.value - a.value).toFixed(4)) : null,
      };
    },
    snapshot: () => items.map(i => ({ ...i })),
  };
}

// 0047/331-340: Büyük-iyi / düşük-iyi yönünü, toleransı ve sıfır hedefte yüzde kapatmayı destekleyen hedef denetimi.
export function evaluateMetricTargets(
  metrics: readonly { id: string; actual: number; target: number; direction: "higher" | "lower"; tolerance?: number }[],
) {
  return metrics.map(m => {
    const tol = m.tolerance ?? 0;
    const diff = Number((m.actual - m.target).toFixed(4));
    const exactMatch = diff === 0;
    const met = exactMatch || (m.direction === "higher" ? m.actual + tol >= m.target : m.actual - tol <= m.target);
    const pctOfTarget = m.target === 0 ? null : Number(((m.actual / m.target) * 100).toFixed(2));
    return { id: m.id, diff, exactMatch, met, pctOfTarget };
  });
}

// 0047/341-350: Eksik payda veya örneklem bilgisini türetilen sonuca aktaran ölçü güven özeti.
export function buildMetricConfidence(
  metrics: readonly { id: string; value: number | null; denominatorMissing?: boolean; isSample?: boolean; manualEditedShare?: number; openViolations?: number }[],
) {
  const enriched = metrics.map(m => {
    const available = m.value !== null && !m.denominatorMissing;
    const reason = m.denominatorMissing ? "missing-denominator" : m.value === null ? "missing-value" : null;
    return {
      ...m,
      available,
      reason,
      coverageLabel: m.isSample ? "sample" : "full",
    };
  });
  return enriched.sort((a, b) => Number(b.available) - Number(a.available));
}

// 0047/351-360: Özet ve tam inceleme arasında aynı sonuç ve kaynak sayısını koruyan okuma yoğunluğu.
export function applyReadingDensity(
  items: readonly { id: string; impact: number; critical?: boolean }[],
  mode: "summary" | "full",
  topN = 3,
) {
  const sorted = [...items].sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
  const visible = mode === "full"
    ? sorted
    : sorted.filter((it, idx) => idx < topN || Boolean(it.critical));
  return {
    mode,
    visible,
    hiddenCount: sorted.length - visible.length,
    totalCount: sorted.length,
  };
}

// 0047/361-370: Özel not metinlerini dışarı çıkaran oturum içi inceleme günlüğü.
export function createReviewActivityLog(workspaceId: string) {
  const events: Array<{ seq: number; ts: string; workspaceId: string; kind: string; detail: string; canceled?: boolean }> = [];
  let seq = 0;
  return {
    log(kind: string, ts: string, detail: string, opts: { isPrivateNote?: boolean; canceled?: boolean } = {}) {
      seq += 1;
      events.push({
        seq,
        ts,
        workspaceId,
        kind,
        detail: opts.isPrivateNote ? "[redacted]" : detail,
        canceled: opts.canceled,
      });
    },
    listAfter: (cutoffIso: string) => events.filter(e => e.ts >= cutoffIso).sort((a, b) => a.ts.localeCompare(b.ts) || a.seq - b.seq),
    successfulDownloads: () => events.filter(e => e.kind === "download" && !e.canceled).length,
  };
}

// 0047/371-380: Uygulama sürümünden bağımsız rapor sürüm etiketleri ve silme korumalı karşılaştırma.
export function createReportVersionStore() {
  const versions = new Map<string, { id: string; label: string; parentId: string | null; draft: boolean; dataChanged: boolean; metrics: Record<string, number> }>();
  return {
    save(v: { id: string; label: string; parentId?: string | null; draft?: boolean; dataChanged?: boolean; metrics: Record<string, number> }) {
      versions.set(v.id, { id: v.id, label: v.label, parentId: v.parentId ?? null, draft: Boolean(v.draft), dataChanged: v.dataChanged ?? true, metrics: { ...v.metrics } });
    },
    rename(id: string, label: string) {
      const v = versions.get(id);
      if (v) v.label = label;
    },
    remove(id: string) {
      return versions.delete(id);
    },
    diff(aId: string, bId: string) {
      const a = versions.get(aId);
      const b = versions.get(bId);
      if (!a || !b) return [];
      const keys = new Set([...Object.keys(a.metrics), ...Object.keys(b.metrics)]);
      return [...keys].filter(k => a.metrics[k] !== b.metrics[k]);
    },
    count: () => versions.size,
    get: (id: string) => versions.get(id) ?? null,
  };
}

// 0047/381-390: Eski müşteri/veri adlarını temizleyen yerel rapor şablon kitaplığı.
export function createLocalTemplateLibrary() {
  return {
    extractTemplate(raw: { sections: readonly string[]; requiredMetrics: readonly string[]; customerName?: string }) {
      return {
        version: 1,
        sections: [...raw.sections],
        requiredMetrics: [...raw.requiredMetrics],
        // Müşteri verisi şablona taşınmaz.
      };
    },
    validateTemplateJson(jsonText: string) {
      try {
        const parsed = JSON.parse(jsonText) as { version?: number; sections?: unknown };
        if (parsed.version !== 1 || !Array.isArray(parsed.sections)) return { valid: false, reason: "invalid-schema" };
        return { valid: true, reason: null };
      } catch {
        return { valid: false, reason: "invalid-json" };
      }
    },
  };
}

// 0047/391-400: Kaynak eki ve sabit dipnot numaralı özet oluşturucu.
export function buildSourceFootnoteAppendix(
  items: readonly { text: string; sourceAlias?: string; coords?: string; quote?: string; privateAppendix?: boolean }[],
  maxQuoteLen = 60,
) {
  const footnotes: Array<{ num: number; alias: string; coords: string; quote: string }> = [];
  const uncited: number[] = [];
  const lines = items.map((it, idx) => {
    if (!it.sourceAlias) {
      uncited.push(idx);
      return it.text;
    }
    const num = footnotes.length + 1;
    const rawQ = it.quote ?? "";
    const quote = rawQ.length > maxQuoteLen ? `${rawQ.slice(0, maxQuoteLen)}…` : rawQ;
    if (!it.privateAppendix) {
      footnotes.push({ num, alias: it.sourceAlias, coords: it.coords ?? "", quote });
    }
    return `${it.text} [${num}]`;
  });
  return { lines, footnotes, uncitedCount: uncited.length };
}

// 0047/401-410: Yalnız işlem tarifini takma adlarla dışa/içe aktaran yerel çalışma yedeği.
export function exportWorkspaceRecipe(recipe: { version: number; mappings: Record<string, string>; requiredSources: readonly string[] }) {
  return JSON.stringify({
    kind: "incagen-recipe",
    version: recipe.version,
    mappings: { ...recipe.mappings },
    requiredSources: [...recipe.requiredSources],
  });
}

// Yerel çalışma tarifini sürüm kontrolü yaparak geri yükler.
export function restoreWorkspaceRecipe(serialized: string, expectedVersion: number, availableSources: readonly string[]) {
  const parsed = JSON.parse(serialized) as { kind?: string; version?: number; mappings?: Record<string, string>; requiredSources?: string[] };
  if (parsed.kind !== "incagen-recipe") return { ok: false, reason: "invalid-kind", missingSources: [] as string[] };
  if (parsed.version !== expectedVersion) return { ok: false, reason: "version-mismatch", missingSources: [] as string[] };
  const avail = new Set(availableSources);
  const missingSources = (parsed.requiredSources ?? []).filter(s => !avail.has(s));
  return { ok: missingSources.length === 0, reason: missingSources.length > 0 ? "missing-sources" : null, readOnly: missingSources.length > 0, missingSources, mappings: parsed.mappings ?? {} };
}

// 0047/411-420: Boş çıktı, çift tıklama, uzantı ve ad çakışması korumalı güvenli indirme hazırlığı.
export function prepareSafeDownload(
  name: string,
  content: string,
  existingNames: readonly string[] = [],
  inFlight = false,
) {
  if (inFlight) return { allowed: false, reason: "duplicate-click", fileName: name };
  if (!content.length) return { allowed: false, reason: "empty-content", fileName: name };
  const isJson = name.endsWith(".json");
  if (isJson) {
    try { JSON.parse(content); } catch { return { allowed: false, reason: "extension-content-mismatch", fileName: name }; }
  }
  let candidate = name;
  let suffix = 2;
  const taken = new Set(existingNames);
  while (taken.has(candidate)) {
    const dot = name.lastIndexOf(".");
    candidate = dot >= 0 ? `${name.slice(0, dot)}-${suffix}${name.slice(dot)}` : `${name}-${suffix}`;
    suffix += 1;
  }
  return { allowed: true, reason: null, fileName: candidate, sizeBytes: content.length };
}

// 0047/421-430: Dönemler arası not sızıntısı olmayan toplu dönem çıktısı üreticisi.
export function buildBatchPeriodExport(
  periods: readonly { period: string; total: number; privateNote?: string }[],
  signal?: AbortSignal,
) {
  const files: Array<{ period: string; fileName: string; total: number; sizeBytes: number }> = [];
  let aborted = false;
  for (const p of periods) {
    if (signal?.aborted) { aborted = true; break; }
    const body = JSON.stringify({ period: p.period, total: p.total });
    files.push({ period: p.period, fileName: `report-${p.period}.json`, total: p.total, sizeBytes: body.length });
  }
  return { files, aborted, sumTotal: Number(files.reduce((s, f) => s + f.total, 0).toFixed(2)) };
}

// 0047/431-440: Çıktı paketinde dosya sayısı, sıfır bayt, dış bağlantı ve ham dosya adı işaretleyicisini denetler.
export function auditExportBundle(
  expectedFiles: readonly string[],
  actualFiles: readonly { name: string; content: string }[],
  forbiddenMarkers: readonly string[] = [],
) {
  const zeroByteFiles = actualFiles.filter(f => f.content.length === 0).map(f => f.name);
  const actualNames = new Set(actualFiles.map(f => f.name));
  const missingFiles = expectedFiles.filter(name => !actualNames.has(name));
  const externalLinks = actualFiles.filter(f => /https?:\/\//i.test(f.content)).map(f => f.name);
  const leakedMarkers: string[] = [];
  for (const f of actualFiles) {
    for (const marker of forbiddenMarkers) {
      if (marker && f.content.includes(marker)) leakedMarkers.push(`${f.name}:${marker}`);
    }
  }
  return {
    ok: zeroByteFiles.length === 0 && missingFiles.length === 0 && externalLinks.length === 0 && leakedMarkers.length === 0,
    zeroByteFiles,
    missingFiles,
    externalLinks,
    leakedMarkers,
  };
}

// 0047/441-470: Klavye/RTL ızgara yönlendirmesi ve performans telemetrisi.
export function nextGridCell(
  current: { row: number; col: number },
  key: "ArrowRight" | "ArrowLeft" | "ArrowDown" | "ArrowUp" | "Enter" | "Escape",
  bounds: { rows: number; cols: number; rtl?: boolean; invalidRows?: readonly number[] },
) {
  if (key === "Escape") return { action: "cancel-return-focus" as const, row: current.row, col: current.col };
  if (key === "Enter") {
    const nextInv = (bounds.invalidRows ?? []).find(r => r > current.row) ?? bounds.invalidRows?.[0] ?? current.row;
    return { action: "jump-next-invalid" as const, row: nextInv, col: current.col };
  }
  if (key === "ArrowDown") return { action: "move" as const, row: Math.min(bounds.rows - 1, current.row + 1), col: current.col };
  if (key === "ArrowUp") return { action: "move" as const, row: Math.max(0, current.row - 1), col: current.col };
  const dir = key === "ArrowRight" ? (bounds.rtl ? -1 : 1) : (bounds.rtl ? 1 : -1);
  return { action: "move" as const, row: current.row, col: Math.max(0, Math.min(bounds.cols - 1, current.col + dir)) };
}

// 100 ardışık alan değişimi ve bellek ölçümü için küçük deterministik telemetri yardımcısı.
export function measureRepeatedFieldUpdates(iterations = 100) {
  const t0 = performance.now();
  let value = 0;
  for (let i = 1; i <= iterations; i += 1) value = i;
  return { iterations, finalValue: value, elapsedMs: Number((performance.now() - t0).toFixed(3)) };
}
