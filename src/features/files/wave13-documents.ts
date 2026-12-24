// TASK-0042/191-230: Kapasite vardiyası, PDF dizin eşleme, sayfa sonu tablo devamı ve dipnot bağlama.

// 0042/191-200: Vardiya dakikaları, çakışan makine işleri, fazla yük ve haftalık boş kapasite.
export function evaluateCapacityPlan(
  availableMinutes: number,
  jobs: readonly { jobId: string; machine: string; startMin: number; endMin: number; holiday?: boolean }[],
) {
  const active = jobs.filter(j => !j.holiday);
  const plannedMinutes = active.reduce((s, j) => s + Math.max(0, j.endMin - j.startMin), 0);
  const overloadMinutes = Math.max(0, plannedMinutes - availableMinutes);
  const idleMinutes = Math.max(0, availableMinutes - plannedMinutes);
  const overlappingPairs: Array<[string, string]> = [];

  const byMachine = new Map<string, typeof active>();
  for (const j of active) {
    const arr = byMachine.get(j.machine) ?? [];
    arr.push(j);
    byMachine.set(j.machine, arr);
  }
  for (const list of byMachine.values()) {
    const s = [...list].sort((a, b) => a.startMin - b.startMin);
    for (let i = 1; i < s.length; i += 1) {
      if (s[i].startMin < s[i - 1].endMin) overlappingPairs.push([s[i - 1].jobId, s[i].jobId]);
    }
  }
  return { availableMinutes, plannedMinutes, overloadMinutes, idleMinutes, overlappingPairs, mutatesSavedPlan: false };
}

// 0042/201-210: Basılı/dosya sayfası eşleme, Roma rakamlı ön bölüm ve yinelenen başlık tekilleştirme.
export function buildPdfDocumentIndex(
  items: readonly { title: string; depth: number; filePage: number; printedLabel: string }[],
) {
  const seenTitles = new Map<string, number>();
  const entries = items.map(item => {
    const n = (seenTitles.get(item.title) ?? 0) + 1;
    seenTitles.set(item.title, n);
    const isRomanFrontMatter = /^[ivxlcdm]+$/i.test(item.printedLabel.trim());
    return {
      key: `${item.title}#${n}`,
      title: item.title,
      occurrence: n,
      depth: item.depth,
      filePage: item.filePage,
      printedLabel: item.printedLabel,
      isRomanFrontMatter,
    };
  });
  return { entries, addressOnlyExport: entries.map(e => ({ key: e.key, filePage: e.filePage, depth: e.depth })) };
}

// 0042/211-220: Sayfa sonu tablo devamı kontrolü (başlık eşleşmesi, birim değişimi engeli, tekrar başlık atlama).
export function checkTableContinuation(
  first: { headers: readonly string[]; units?: readonly string[]; rows: readonly (readonly string[])[] },
  next: { headers: readonly string[]; units?: readonly string[]; rows: readonly (readonly string[])[] },
) {
  const headersMatch = first.headers.length === next.headers.length && first.headers.every((h, i) => h === next.headers[i]);
  const unitsChanged = Boolean(
    first.units && next.units && first.units.some((u, i) => next.units![i] && u !== next.units![i]),
  );
  const canMerge = headersMatch && !unitsChanged;
  const dedupedNextRows = canMerge
    ? next.rows.filter(r => !r.every((cell, i) => cell === next.headers[i]))
    : [];
  const subtotalRowsExcluded = dedupedNextRows.filter(r => /toplam|total|subtotal/i.test(r[0] ?? "")).length;
  return { headersMatch, unitsChanged, canMerge, addedRowCount: dedupedNextRows.length - subtotalRowsExcluded, subtotalRowsExcluded };
}

// 0042/221-230: Sayfa kapsamlı dipnot eşleme, açıklamasız işaretler ve bağlantısız notlar.
export function linkPageFootnotes(
  markers: readonly { page: number; symbol: string; cellRef: string }[],
  notes: readonly { page: number; symbol: string; text: string; isScaleNote?: boolean }[],
) {
  const noteMap = new Map(notes.map(n => [`${n.page}::${n.symbol}`, n]));
  const usedNoteKeys = new Set<string>();
  const links: Array<{ page: number; symbol: string; cellRef: string; text: string; isScaleNote: boolean }> = [];
  const missingExplanation: typeof markers[number][] = [];

  for (const m of markers) {
    const key = `${m.page}::${m.symbol}`;
    const note = noteMap.get(key);
    if (!note) missingExplanation.push(m);
    else {
      usedNoteKeys.add(key);
      links.push({ ...m, text: note.text, isScaleNote: Boolean(note.isScaleNote) });
    }
  }
  const orphanNotes = notes.filter(n => !usedNoteKeys.has(`${n.page}::${n.symbol}`));
  return { links, missingExplanation, orphanNotes };
}
