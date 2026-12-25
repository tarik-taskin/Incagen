// TASK-0045/201-300: Rapor okuma listesi, bulgu çekmecesi, satır merceği, ilişki haritası,
// açıklama katmanı, rapor kesitleri, özel baskı düzeni, yer imleri, karar özeti ve okuma geçmişi.

export interface ReadingListItem {
  findingId: string;
  section: string;
  read: boolean;
  privateNote?: string;
  missingSource?: boolean;
}

// 0045/201-210: Tekilleştirilmiş, klavyeyle sıralanabilir, geri alınabilir oturum içi rapor okuma listesi.
export function createReadingListStore() {
  let title = "";
  let items: ReadingListItem[] = [];
  let lastCleared: ReadingListItem[] | null = null;
  return {
    setTitle: (next: string) => { title = next.trim(); },
    getTitle: () => title,
    add(item: Omit<ReadingListItem, "read">) {
      if (items.some(i => i.findingId === item.findingId)) return { added: false, reason: "duplicate" };
      items = [...items, { ...item, read: false }];
      return { added: true };
    },
    move(index: number, delta: -1 | 1) {
      const target = index + delta;
      if (index < 0 || index >= items.length || target < 0 || target >= items.length) return false;
      const copy = [...items];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      items = copy;
      return true;
    },
    markRead(findingId: string, read = true) {
      items = items.map(i => (i.findingId === findingId ? { ...i, read } : i));
    },
    markSourceRemoved(findingId: string) {
      items = items.map(i => (i.findingId === findingId ? { ...i, missingSource: true } : i));
    },
    nextUnread: () => items.find(i => !i.read && !i.missingSource) ?? null,
    clear() { lastCleared = [...items]; items = []; },
    undoClear() { if (lastCleared) { items = lastCleared; lastCleared = null; return true; } return false; },
    list: (includePrivate = false) => items.map(i => includePrivate ? i : { ...i, privateNote: undefined }),
  };
}

// 0045/221-230: Seçili fiziksel satırın komşu satırlarını negatif sınır veya sayfa taşması olmadan getirir.
export function sliceSourceRowLens<T extends { row: number }>(
  rows: readonly T[],
  targetRow: number,
  radius: number,
  visibleRowSet?: Set<number>,
) {
  const safeRadius = Math.max(0, Math.floor(radius));
  const idx = rows.findIndex(r => r.row === targetRow);
  if (idx < 0) return { found: false, rows: [] as Array<T & { filteredOut: boolean }>, skippedRows: 0 };
  const start = Math.max(0, idx - safeRadius);
  const end = Math.min(rows.length - 1, idx + safeRadius);
  const windowRows = rows.slice(start, end + 1).map(r => ({
    ...r,
    filteredOut: visibleRowSet ? !visibleRowSet.has(r.row) : false,
  }));
  let skippedRows = 0;
  for (let i = 1; i < windowRows.length; i += 1) {
    skippedRows += Math.max(0, windowRows[i].row - windowRows[i - 1].row - 1);
  }
  return { found: true, rows: windowRows, skippedRows };
}

// 0045/231-240: Aynı ölçüyü/satırı paylaşan bulgular arasında derinlik sınırlı ilişki haritası kurar; bağımsız aynı değerleri bağlamaz.
export function buildFindingRelationMap(
  findings: readonly { id: string; metric: string; rows: number[]; columns: string[]; value: number }[],
  rootId: string,
  maxDepth = 2,
) {
  const byId = new Map(findings.map(f => [f.id, f]));
  const root = byId.get(rootId);
  if (!root) return { edges: [] as Array<{ from: string; to: string; sharedRows: number; kind: "shared-rows" | "shared-column-only" }> };

  const edges: Array<{ from: string; to: string; sharedRows: number; kind: "shared-rows" | "shared-column-only" }> = [];
  const visited = new Set([rootId]);
  let frontier = [rootId];

  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    for (const curId of frontier) {
      const cur = byId.get(curId)!;
      const curRows = new Set(cur.rows);
      const curCols = new Set(cur.columns);
      for (const other of findings) {
        if (visited.has(other.id)) continue;
        const sharedRows = other.rows.filter(r => curRows.has(r)).length;
        const sharedCols = other.columns.some(c => curCols.has(c));
        if (sharedRows > 0 && other.metric === cur.metric) {
          edges.push({ from: curId, to: other.id, sharedRows, kind: "shared-rows" });
          visited.add(other.id);
          next.push(other.id);
        } else if (sharedRows === 0 && sharedCols && other.metric === cur.metric) {
          edges.push({ from: curId, to: other.id, sharedRows: 0, kind: "shared-column-only" });
        }
      }
    }
    frontier = next;
  }
  return { edges };
}

// 0045/241-250: Alfabetik, boş kayıt engelleyen ve özgün terimi dil değişiminde koruyan yerel açıklama sözlüğü.
export function createGlossaryStore() {
  const terms = new Map<string, { workspaceId: string; term: string; definition: string; used: boolean }>();
  return {
    upsert(workspaceId: string, term: string, definition: string) {
      const cleanTerm = term.trim();
      const cleanDef = definition.trim();
      if (!cleanTerm || !cleanDef) return { ok: false, reason: "empty-definition" };
      terms.set(`${workspaceId}::${cleanTerm.toLowerCase()}`, { workspaceId, term: cleanTerm, definition: cleanDef, used: false });
      return { ok: true };
    },
    markUsed(workspaceId: string, term: string) {
      const entry = terms.get(`${workspaceId}::${term.trim().toLowerCase()}`);
      if (entry) entry.used = true;
    },
    listSorted: (workspaceId: string) =>
      [...terms.values()].filter(t => t.workspaceId === workspaceId).sort((a, b) => a.term.localeCompare(b.term)),
    listUnused: (workspaceId: string) =>
      [...terms.values()].filter(t => t.workspaceId === workspaceId && !t.used),
  };
}

// 0045/251-260: Tekilleştirilmiş dipnotlu düz metin rapor kesiti; dışarıya otomatik gönderim yapmaz.
export function buildPlainTextExcerpt(
  excerpts: readonly { title: string; body: string; sourceAlias: string; locator: string }[],
) {
  const footnotes: string[] = [];
  const fnIndex = new Map<string, number>();
  const blocks = excerpts.map(e => {
    const key = `${e.sourceAlias}::${e.locator}`;
    if (!fnIndex.has(key)) {
      fnIndex.set(key, footnotes.length + 1);
      footnotes.push(`[${footnotes.length + 1}] ${e.sourceAlias} (${e.locator})`);
    }
    return `${e.title}\n${e.body} [${fnIndex.get(key)}]`;
  });
  return { text: `${blocks.join("\n\n")}\n\n${footnotes.join("\n")}`, autoSent: false, footnoteCount: footnotes.length };
}

// 0045/261-270: A4 ve Letter için anahtar sütunu tekrarlayan sütun grubu bölücüsü.
export function chunkColumnsForPrint(columns: readonly string[], keyColumn: string, pageSize: "A4" | "Letter", landscape = false) {
  const maxPerPage = pageSize === "A4" ? (landscape ? 8 : 5) : (landscape ? 9 : 6);
  const others = columns.filter(c => c !== keyColumn);
  const step = Math.max(1, maxPerPage - 1);
  const groups: string[][] = [];
  for (let i = 0; i < others.length; i += step) {
    groups.push([keyColumn, ...others.slice(i, i + step)]);
  }
  return { pageSize, landscape, overflow: others.length + 1 > maxPerPage, groups: groups.length ? groups : [[keyColumn]] };
}

// 0045/271-280: Kullanıcı ve rapor kimliğiyle izole edilmiş yer imi ve son 3 konum yığını.
export function createBookmarkStore() {
  let ownerUid = "";
  const marks = new Map<string, { id: string; reportId: string; sectionId: string; label: string; broken: boolean }>();
  let recentLocations: string[] = [];
  return {
    bindUser(uid: string) {
      if (uid !== ownerUid) {
        marks.clear();
        recentLocations = [];
        ownerUid = uid;
      }
    },
    add(reportId: string, sectionId: string, label: string) {
      const id = `${reportId}::${sectionId}`;
      marks.set(id, { id, reportId, sectionId, label: label.trim(), broken: false });
      recentLocations = [sectionId, ...recentLocations.filter(s => s !== sectionId)].slice(0, 3);
      return id;
    },
    markRemoved(reportId: string, sectionId: string) {
      const entry = marks.get(`${reportId}::${sectionId}`);
      if (entry) entry.broken = true;
    },
    search: (reportId: string, q: string) =>
      [...marks.values()].filter(m => m.reportId === reportId && m.label.toLowerCase().includes(q.toLowerCase())),
    getRecent: () => [...recentLocations],
  };
}

// 0045/281-290: Karar özeti (gerekçesiz ret tespiti, çelişen karar ve bağlam kilidi).
export function summarizeDecisions(
  decisions: readonly { findingId: string; contextKey: string; verdict: "approve" | "reject" | "pending"; reason: string }[],
) {
  const missingRejectReason = decisions.filter(d => d.verdict === "reject" && d.reason.trim() === "").map(d => d.findingId);
  const pendingCount = decisions.filter(d => d.verdict === "pending").length;
  const byFinding = new Map<string, Set<string>>();
  for (const d of decisions) {
    const key = `${d.findingId}::${d.contextKey}`;
    if (!byFinding.has(key)) byFinding.set(key, new Set());
    byFinding.get(key)!.add(d.verdict);
  }
  const conflicts = [...byFinding.entries()].filter(([, vs]) => vs.size > 1).map(([key]) => key);
  return { missingRejectReason, pendingCount, conflicts };
}

// 0045/291-300: Oturum içi okuma geçmişi; çıkışta tamamen temizlenir ve URL'e belge adı koymaz.
export function createReadingHistoryStore() {
  let activeUid = "";
  let entries: Array<{ reportId: string; sectionId: string; titleOnly: boolean }> = [];
  return {
    bindUser(uid: string) {
      if (uid !== activeUid) {
        entries = [];
        activeUid = uid;
      }
    },
    push(reportId: string, sectionId: string, titleOnly = false) {
      if (!activeUid) return;
      entries = [{ reportId, sectionId, titleOnly }, ...entries.filter(e => e.reportId !== reportId)];
    },
    remove(reportId: string) {
      entries = entries.filter(e => e.reportId !== reportId);
    },
    list: () => [...entries],
    logout() {
      activeUid = "";
      entries = [];
    },
  };
}
