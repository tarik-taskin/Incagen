// TASK-0041/011-020: Yükleme sepeti için saf, ağsız durum ve doğrulama yardımcıları.

export interface CartEntry {
  id: string;
  name: string;
  size: number;
  sha256: string;
  ext: string;
}

export interface CartLimits {
  maxFiles: number;
  maxTotalBytes: number;
}

export interface FileSizeShare {
  id: string;
  name: string;
  size: number;
  shareOfLimit: number;
  shareOfCart: number;
}

export interface FittingCandidateResult {
  id: string;
  name: string;
  size: number;
  fits: boolean;
  reason: "ok" | "file-limit" | "size-limit" | "invalid-size";
}

export type CartMoveDirection = "up" | "down" | "top" | "bottom";

// 011: Her dosyanın toplam kapasite ve sepet toplamı içindeki bayt payını hesaplar.
export function computeFileSizeShares(entries: readonly CartEntry[], maxTotalBytes: number): FileSizeShare[] {
  const safeLimit = maxTotalBytes > 0 ? maxTotalBytes : 0;
  const cartTotal = entries.reduce((sum, item) => sum + Math.max(0, item.size), 0);
  return entries.map(item => {
    const size = Math.max(0, item.size);
    return {
      id: item.id,
      name: item.name,
      size,
      shareOfLimit: safeLimit > 0 ? size / safeLimit : 0,
      shareOfCart: cartTotal > 0 ? size / cartTotal : 0,
    };
  });
}

// 012: Mevcut sepete göre kalan adet ve bayt alanına sığan aday dosyaları işaretler.
export function markFittingCandidates(
  currentEntries: readonly CartEntry[],
  candidates: readonly CartEntry[],
  limits: CartLimits,
): FittingCandidateResult[] {
  const usedBytes = currentEntries.reduce((sum, item) => sum + Math.max(0, item.size), 0);
  const remainingBytes = Math.max(0, limits.maxTotalBytes - usedBytes);
  const remainingSlots = Math.max(0, limits.maxFiles - currentEntries.length);

  return candidates.map(candidate => {
    if (!Number.isFinite(candidate.size) || candidate.size < 0) {
      return { id: candidate.id, name: candidate.name, size: candidate.size, fits: false, reason: "invalid-size" };
    }
    if (remainingSlots <= 0) {
      return { id: candidate.id, name: candidate.name, size: candidate.size, fits: false, reason: "file-limit" };
    }
    if (candidate.size > remainingBytes) {
      return { id: candidate.id, name: candidate.name, size: candidate.size, fits: false, reason: "size-limit" };
    }
    return { id: candidate.id, name: candidate.name, size: candidate.size, fits: true, reason: "ok" };
  });
}

// 013: Aynı dosya adına sahip ancak içerik özeti (SHA-256) farklı girişleri gruplar.
export function detectSameNameDifferentContent(entries: readonly CartEntry[]): Array<{ name: string; ids: string[]; hashes: string[] }> {
  const byName = new Map<string, CartEntry[]>();
  for (const entry of entries) {
    const key = entry.name.toLowerCase();
    const list = byName.get(key) ?? [];
    list.push(entry);
    byName.set(key, list);
  }
  const conflicts: Array<{ name: string; ids: string[]; hashes: string[] }> = [];
  for (const group of byName.values()) {
    const hashes = Array.from(new Set(group.map(item => item.sha256)));
    if (group.length > 1 && hashes.length > 1) {
      conflicts.push({ name: group[0].name, ids: group.map(item => item.id), hashes });
    }
  }
  return conflicts;
}

// 014: Farklı dosya adlarına rağmen birebir aynı içerik özetini taşıyan girişleri uyarır.
export function detectDifferentNameSameContent(entries: readonly CartEntry[]): Array<{ sha256: string; names: string[]; ids: string[] }> {
  const byHash = new Map<string, CartEntry[]>();
  for (const entry of entries) {
    if (!entry.sha256) continue;
    const list = byHash.get(entry.sha256) ?? [];
    list.push(entry);
    byHash.set(entry.sha256, list);
  }
  const duplicates: Array<{ sha256: string; names: string[]; ids: string[] }> = [];
  for (const [sha256, group] of byHash.entries()) {
    const names = Array.from(new Set(group.map(item => item.name)));
    if (group.length > 1 && names.length > 1) {
      duplicates.push({ sha256, names, ids: group.map(item => item.id) });
    }
  }
  return duplicates;
}

// 015: Aynı ad + aynı içerik özetiyle çift eklenen kayıtları tek işlemde çıkarır; ilk sırayı korur.
export function deduplicateCartEntries(entries: readonly CartEntry[]): { kept: CartEntry[]; removed: CartEntry[] } {
  const seen = new Set<string>();
  const kept: CartEntry[] = [];
  const removed: CartEntry[] = [];
  for (const entry of entries) {
    const key = `${entry.name.toLowerCase()}::${entry.sha256}`;
    if (seen.has(key)) {
      removed.push(entry);
    } else {
      seen.add(key);
      kept.push(entry);
    }
  }
  return { kept, removed };
}

// 016: Yükleme başlamadan önce çıkarılan dosyayı tek adımda geri almayı sağlayan yönetici.
export function createCartUndoManager(initialEntries: readonly CartEntry[]) {
  let items = [...initialEntries];
  let lastRemoved: { entry: CartEntry; index: number } | null = null;
  let uploadStarted = false;

  return {
    getEntries: () => [...items],
    canUndo: () => !uploadStarted && lastRemoved !== null,
    remove(id: string): CartEntry | null {
      const index = items.findIndex(item => item.id === id);
      if (index < 0) return null;
      const [removed] = items.splice(index, 1);
      if (!uploadStarted) lastRemoved = { entry: removed, index };
      return removed;
    },
    undo(): boolean {
      if (uploadStarted || !lastRemoved) return false;
      const insertAt = Math.min(lastRemoved.index, items.length);
      items = [...items.slice(0, insertAt), lastRemoved.entry, ...items.slice(insertAt)];
      lastRemoved = null;
      return true;
    },
    commitUploadStart(): void {
      uploadStarted = true;
      lastRemoved = null;
    },
  };
}

// 017: Klavye etkileşimiyle sepet sırasını yeni bir dizi döndürerek düzenler.
export function reorderCartByKeyboard(entries: readonly CartEntry[], fromIndex: number, direction: CartMoveDirection): CartEntry[] {
  const list = [...entries];
  if (!Number.isInteger(fromIndex) || fromIndex < 0 || fromIndex >= list.length) return list;
  let toIndex = fromIndex;
  if (direction === "up") toIndex = Math.max(0, fromIndex - 1);
  else if (direction === "down") toIndex = Math.min(list.length - 1, fromIndex + 1);
  else if (direction === "top") toIndex = 0;
  else if (direction === "bottom") toIndex = list.length - 1;
  if (toIndex === fromIndex) return list;
  const [item] = list.splice(fromIndex, 1);
  list.splice(toIndex, 0, item);
  return list;
}

// 018: Toplu seçimde uzantı, dosya adedi ve boyut limitine uyan uygun dosyaları korur.
export function filterEligibleBatchSelection(
  candidates: readonly CartEntry[],
  limits: CartLimits,
  isAllowedExt: (ext: string) => boolean,
): { accepted: CartEntry[]; rejected: Array<{ entry: CartEntry; reason: "unsupported-type" | "invalid-size" | "file-limit" | "size-limit" }> } {
  const accepted: CartEntry[] = [];
  const rejected: Array<{ entry: CartEntry; reason: "unsupported-type" | "invalid-size" | "file-limit" | "size-limit" }> = [];
  let totalBytes = 0;

  for (const entry of candidates) {
    if (!isAllowedExt(entry.ext.toLowerCase())) {
      rejected.push({ entry, reason: "unsupported-type" });
      continue;
    }
    if (!Number.isFinite(entry.size) || entry.size < 0) {
      rejected.push({ entry, reason: "invalid-size" });
      continue;
    }
    if (accepted.length >= limits.maxFiles) {
      rejected.push({ entry, reason: "file-limit" });
      continue;
    }
    if (totalBytes + entry.size > limits.maxTotalBytes) {
      rejected.push({ entry, reason: "size-limit" });
      continue;
    }
    accepted.push(entry);
    totalBytes += entry.size;
  }
  return { accepted, rejected };
}

// 019: Sığmayan bir dosyayı, limit içinde kalan daha küçük bir adayla yerinde değiştirir.
export function replaceOversizedWithSmaller(
  entries: readonly CartEntry[],
  oversizedId: string,
  replacement: CartEntry,
  maxTotalBytes: number,
): { ok: true; entries: CartEntry[]; savedBytes: number } | { ok: false; reason: "not-found" | "not-smaller" | "exceeds-limit" } {
  const index = entries.findIndex(item => item.id === oversizedId);
  if (index < 0) return { ok: false, reason: "not-found" };
  const current = entries[index];
  if (!Number.isFinite(replacement.size) || replacement.size < 0 || replacement.size >= current.size) {
    return { ok: false, reason: "not-smaller" };
  }
  const otherBytes = entries.reduce((sum, item, idx) => (idx === index ? sum : sum + Math.max(0, item.size)), 0);
  if (otherBytes + replacement.size > maxTotalBytes) {
    return { ok: false, reason: "exceeds-limit" };
  }
  const next = [...entries];
  next[index] = replacement;
  return { ok: true, entries: next, savedBytes: current.size - replacement.size };
}

// 020: Hazırlık özeti kimlik sırasını sepet girişleriyle birebir eşler; eksik veya fazla kayıtları bildirir.
export function alignCartWithPreparationSummary(
  cartEntries: readonly CartEntry[],
  summaryOrderIds: readonly string[],
): { aligned: boolean; ordered: CartEntry[]; missingFromSummary: string[]; extraInSummary: string[] } {
  const byId = new Map(cartEntries.map(entry => [entry.id, entry]));
  const ordered: CartEntry[] = [];
  const extraInSummary: string[] = [];
  const seen = new Set<string>();

  for (const id of summaryOrderIds) {
    const entry = byId.get(id);
    if (entry && !seen.has(id)) {
      ordered.push(entry);
      seen.add(id);
    } else if (!entry) {
      extraInSummary.push(id);
    }
  }
  const missingFromSummary = cartEntries.filter(entry => !seen.has(entry.id)).map(entry => entry.id);
  const exactOrder = missingFromSummary.length === 0
    && extraInSummary.length === 0
    && cartEntries.every((entry, idx) => summaryOrderIds[idx] === entry.id);

  return { aligned: exactOrder, ordered, missingFromSummary, extraInSummary };
}
