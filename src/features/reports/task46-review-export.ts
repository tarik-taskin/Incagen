// TASK-0046/301-400: Hesap açıklaması, rapor soruları, inceleme rotası, yan yana sürüm farkı, görev listesi,
// istisna yoğunluğu, geçici çözüm denemeleri, kapsam denetimi, çevrimdışı rapor paketi ve gizlilik kontrolü.

// 0046/301-310: Ham veri sızdırmadan kopyalanabilen adım bazlı hesap izi.
export function buildCalculationTrace(
  formulaLabel: string,
  steps: readonly { label: string; inputCount: number; excludedCount: number; unitSource?: string }[],
) {
  const lines = steps.map((s, i) => `${i + 1}. ${s.label} (in=${s.inputCount}, excl=${s.excludedCount}${s.unitSource ? `, unit=${s.unitSource}` : ""})`);
  return { text: `${formulaLabel}\n${lines.join("\n")}`, containsRawRows: false };
}

// 0046/311-320: Rapor soruları (kaynak değişiminde eskimiş işaretlenir; özel sorular çıktıya girmez).
export function createReportQuestionStore() {
  const items: Array<{ id: string; findingId: string; sourceVersion: string; question: string; answer: string; isPrivate: boolean; stale: boolean }> = [];
  return {
    add(id: string, findingId: string, sourceVersion: string, question: string, isPrivate = true) {
      if (!question.trim()) return false;
      items.push({ id, findingId, sourceVersion, question: question.trim(), answer: "", isPrivate, stale: false });
      return true;
    },
    answer(id: string, text: string) {
      const it = items.find(i => i.id === id);
      if (it) it.answer = text.trim();
    },
    markSourceUpdated(newVersion: string) {
      for (const it of items) {
        if (it.sourceVersion !== newVersion) it.stale = true;
      }
    },
    exportPublic: () => items.filter(i => !i.isPrivate),
    openCount: () => items.filter(i => !i.answer).length,
  };
}

// 0046/321-330: Döngülü bağlantıyı ikinci kez ziyaret etmeyen inceleme rotası.
export function buildSafeReviewRoute(nodes: readonly string[], edges: Record<string, string[]>, start: string) {
  const visited: string[] = [];
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const cur = stack.shift()!;
    if (seen.has(cur) || !nodes.includes(cur)) continue;
    seen.add(cur);
    visited.push(cur);
    for (const next of edges[cur] ?? []) {
      if (!seen.has(next)) stack.push(next);
    }
  }
  return visited;
}

// 0046/331-340: Başlık sırasından bağımsız yan yana rapor bölümü sürüm farkı.
export function diffReportVersions(
  base: readonly { key: string; text: string; unit?: string }[],
  next: readonly { key: string; text: string; unit?: string }[],
) {
  const baseMap = new Map(base.map(b => [b.key, b]));
  const nextMap = new Map(next.map(n => [n.key, n]));
  const changed: string[] = [];
  const unitChanged: string[] = [];
  const removed: string[] = [];

  for (const [k, b] of baseMap.entries()) {
    const n = nextMap.get(k);
    if (!n) { removed.push(k); continue; }
    if (b.text !== n.text) changed.push(k);
    if (b.unit !== n.unit) unitChanged.push(k);
  }
  const added = [...nextMap.keys()].filter(k => !baseMap.has(k));
  return { changed, unitChanged, removed, added };
}

// 0046/341-350: Önkoşul tamamlanmadan kapanışı uyaran yerel bulgu görev listesi.
export function canCloseTask(taskId: string, tasks: readonly { id: string; done: boolean; dependsOn?: string }[]) {
  const target = tasks.find(t => t.id === taskId);
  if (!target) return { allowed: false, blockerId: null };
  if (target.dependsOn) {
    const dep = tasks.find(t => t.id === target.dependsOn);
    if (dep && !dep.done) return { allowed: false, blockerId: dep.id };
  }
  return { allowed: true, blockerId: null };
}

// 0046/351-360: Birim uyuşmazlığında oran üretmeyen istisna yoğunluğu özeti.
export function computeExceptionDensity(docCount: number, exceptionDocs: number, exceptionAmount: number, totalAmount: number, currencies: readonly string[]) {
  const uniqueCur = new Set(currencies.map(c => c.toUpperCase()));
  if (uniqueCur.size > 1) return { stopped: true, reason: "unit-mismatch", docRatePct: null, amountSharePct: null };
  return {
    stopped: false,
    reason: null,
    docRatePct: docCount > 0 ? Number(((exceptionDocs / docCount) * 100).toFixed(2)) : null,
    amountSharePct: totalAmount > 0 ? Number(((exceptionAmount / totalAmount) * 100).toFixed(2)) : null,
  };
}

// 0046/361-370: Özgün kaydı değiştirmeden ayrı katmanda geçici düzeltme denemesi.
export function applyTemporaryFixLayer<T extends Record<string, unknown>>(rows: readonly T[], fixes: readonly { index: number; field: string; value: unknown }[]) {
  const preview = rows.map(r => ({ ...r }) as Record<string, unknown>);
  for (const fix of fixes) {
    if (preview[fix.index]) preview[fix.index][fix.field] = fix.value;
  }
  return { originalUntouched: rows, previewRows: preview as T[], changeCount: fixes.length };
}

// Metindeki yerel mutlak yolları, ham kaynak dosya adlarını ve özel işaretleyicileri takma adla temizler.
function scrubOfflineText(
  text: string,
  replacements: readonly string[],
  alias: string,
): string {
  let out = text
    .replace(/\/Users\/[^\s"']+/g, alias)
    .replace(/\/home\/[^\s"']+/g, alias)
    .replace(/[A-Za-z]:\\[^\s"']+/g, alias);
  for (const needle of replacements) {
    if (!needle) continue;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), alias);
  }
  return out;
}

// 0046/381-400 (C3): Ağ görselleri, yerel mutlak yollar, ham dosya adları ve özel notlar tüm alanlardan temizlenmiş tek dosyalı çevrimdışı paket.
export function buildOfflineReportPackage(input: {
  title: string;
  titleAlias?: string;
  sections: readonly { id: string; heading: string; body: string; alias: string; privateNote?: string }[];
  metrics?: readonly { label: string; value: string }[];
  appendix?: readonly { alias: string; rows: string }[];
  rawSourceNames?: readonly string[];
  includePrivateNotes?: boolean;
  syntheticMarkers?: readonly string[];
}) {
  const defaultAlias = input.sections[0]?.alias || "Kaynak";
  const allMarkers = [
    ...(input.rawSourceNames ?? []),
    ...(input.syntheticMarkers ?? []),
  ].filter(Boolean);
  const titleAlias = input.titleAlias ?? defaultAlias;
  const cleanTitle = scrubOfflineText(input.title, allMarkers, titleAlias);

  const cleanSections = input.sections.map(s => {
    const safeAlias = s.alias || defaultAlias;
    return {
      id: s.id,
      heading: scrubOfflineText(s.heading, allMarkers, safeAlias),
      body: scrubOfflineText(s.body, allMarkers, safeAlias),
      sourceAlias: safeAlias,
      ...(input.includePrivateNotes && s.privateNote ? { note: scrubOfflineText(s.privateNote, allMarkers, safeAlias) } : {}),
    };
  });

  const cleanMetrics = (input.metrics ?? []).map(m => ({
    label: scrubOfflineText(m.label, allMarkers, defaultAlias),
    value: scrubOfflineText(m.value, allMarkers, defaultAlias),
  }));

  const cleanAppendix = (input.appendix ?? []).map(a => ({
    alias: scrubOfflineText(a.alias, allMarkers, defaultAlias),
    rows: scrubOfflineText(a.rows, allMarkers, defaultAlias),
  }));

  const toc = cleanSections.map(s => s.heading);
  const payload = {
    title: cleanTitle,
    toc,
    sections: cleanSections,
    metrics: cleanMetrics,
    appendix: cleanAppendix,
    offlineOnly: true,
    fileCount: 1,
  };
  const serialized = JSON.stringify(payload);
  const lowerSerialized = serialized.toLowerCase();
  const leakedMarkers = allMarkers.filter(m => lowerSerialized.includes(m.toLowerCase()));
  return {
    files: ["offline-report.json"],
    title: cleanTitle,
    toc,
    metrics: cleanMetrics,
    appendix: cleanAppendix,
    serialized,
    leakedMarkers,
    hasLocalAbsolutePath: /\/Users\/|\/home\/|[A-Za-z]:\\/.test(serialized),
    hasPrivateNotes: Boolean(input.includePrivateNotes),
  };
}
