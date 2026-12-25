// TASK-0044/101-220: Oturum notları, inceleme kararları, fark açıklaması, geri dönülebilir deneme kopyası,
// takma ad gizliliği, çoklu para alanı denetimi ve belgeden tutar çıkarma.

// 0044/101-110: Boş notları reddeder, kaynak değişiminde eski notu işaretler, çıkışta temizlenir.
export function createSessionNotesStore() {
  const notes = new Map<string, { stepId: string; sourceVersion: string; text: string; stale: boolean }>();
  return {
    save(stepId: string, sourceVersion: string, text: string) {
      const trimmed = text.trim();
      if (!trimmed) return { saved: false, reason: "empty-note" };
      notes.set(stepId, { stepId, sourceVersion, text: trimmed, stale: false });
      return { saved: true };
    },
    markSourceChanged(newVersion: string) {
      for (const n of notes.values()) {
        if (n.sourceVersion !== newVersion) n.stale = true;
      }
    },
    listForPrint: () => [] as Array<{ text: string }>, // Varsayılan baskıdan çıkarılır
    list: () => [...notes.values()],
    clear: () => notes.clear(),
  };
}

// 0044/111-120: Bulgu inceleme kararları (hesap sonucundan ayrı tutulur; değişen hesapta eskimiş sayılır).
export function createReviewDecisionStore() {
  const decisions = new Map<string, { findingId: string; status: "accept" | "dispute" | "pending"; hash: string; reason: string; stale: boolean }>();
  return {
    set(findingId: string, status: "accept" | "dispute" | "pending", hash: string, reason = "") {
      decisions.set(findingId, { findingId, status, hash, reason, stale: false });
    },
    invalidateChanged(currentHashes: Record<string, string>) {
      for (const d of decisions.values()) {
        if (currentHashes[d.findingId] && currentHashes[d.findingId] !== d.hash) d.stale = true;
      }
    },
    openDisputeCount: () => [...decisions.values()].filter(d => d.status === "dispute" && !d.stale).length,
    isCalculatedMetric: false,
    list: () => [...decisions.values()],
  };
}

// 0044/121-130: İki çalışma arasındaki farkı bileşenlerine ayırır; birim değişiminde kıyası durdurur.
export function explainRunDifference(input: {
  baseUnit: string;
  nextUnit: string;
  addedRowDelta: number;
  removedRowDelta: number;
  valueDelta: number;
  filterDelta: number;
  totalDelta: number;
}) {
  if (input.baseUnit !== input.nextUnit) {
    return { stoppedForUnitChange: true, unexplainedResidual: null, reconciles: false };
  }
  const explained = Number((input.addedRowDelta + input.removedRowDelta + input.valueDelta + input.filterDelta).toFixed(4));
  const unexplainedResidual = Number((input.totalDelta - explained).toFixed(4));
  return {
    stoppedForUnitChange: false,
    explained,
    unexplainedResidual,
    reconciles: unexplainedResidual === 0,
  };
}

// 0044/131-140: Sunucu yazımı olmayan, bellekte geri dönülebilir deneme kopyası yöneticisi.
export function createTrialSnapshotStore<T extends Record<string, unknown>>(base: T) {
  const snapshots = new Map<string, T>();
  return {
    fork(name: string, patch: Partial<T>) {
      snapshots.set(name, { ...structuredClone(base), ...patch });
      return { serverWrites: 0, snapshotCount: snapshots.size };
    },
    get: (name: string) => snapshots.get(name) ?? null,
    discardAll: () => snapshots.clear(),
    base: () => base,
  };
}

// 0044/191-200: Yerel takma ad sözlüğü (yinelenen takma adı reddeder; destek çıktısında ikisini de dışlar).
export function createFilenameAliasMap() {
  const realToAlias = new Map<string, string>();
  const aliasToReal = new Map<string, string>();
  return {
    assign(realName: string, alias: string) {
      const clean = alias.trim();
      if (!clean) return { ok: false, reason: "empty-alias" };
      if (aliasToReal.has(clean) && aliasToReal.get(clean) !== realName) {
        return { ok: false, reason: "duplicate-alias" };
      }
      realToAlias.set(realName, clean);
      aliasToReal.set(clean, realName);
      return { ok: true, alias: clean };
    },
    printName: (realName: string) => realToAlias.get(realName) ?? realName,
    supportSafeName: () => "[redacted-source]",
  };
}

// 0044/201-210: Çoklu para alanı denetimi (kur olmadan farklı kodları toplamayı reddeder, çift kodu reddeder).
export function auditMultiCurrencyAmounts(entries: readonly { amount: number | null; codes: readonly string[] }[]) {
  const doubleCodeEntries: number[] = [];
  const totalsByCode: Record<string, number> = {};
  const missingCodeIndices: number[] = [];

  entries.forEach((e, i) => {
    if (e.codes.length > 1) {
      doubleCodeEntries.push(i);
      return;
    }
    if (e.codes.length === 0) {
      missingCodeIndices.push(i);
      return;
    }
    if (e.amount === null || !Number.isFinite(e.amount)) return;
    const code = e.codes[0].toUpperCase();
    totalsByCode[code] = Number(((totalsByCode[code] ?? 0) + e.amount).toFixed(2));
  });

  const codesPresent = Object.keys(totalsByCode);
  return {
    doubleCodeEntries,
    missingCodeIndices,
    totalsByCode,
    codesPresent,
    canSumCombinedWithoutFx: codesPresent.length <= 1 && doubleCodeEntries.length === 0 && missingCodeIndices.length === 0,
  };
}
