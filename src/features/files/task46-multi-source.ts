// TASK-0046/001-100: Çok dosyalı çalışma taslağı, kaynak yenileme, alan eşleme profilleri, şema sapması,
// çok sayfalı kaynak planı, kaynak önceliği, bileşik bağlantı, inceleme kuyruğu, kapsama matrisi ve işlem planı.

export interface DraftRoleSlot {
  role: string;
  expectedFiles: number;
  fileIds: string[];
}

// 0046/001-010: Sıra bağımsız çok dosyalı çalışma taslağı; aynı dosya iki rolde kullanılabilir, takas ve geçersizleştirme desteklenir.
export function createMultiSourceDraft(name: string, roles: readonly DraftRoleSlot[]) {
  const title = name.trim();
  const slots = roles.map(r => ({ ...r, fileIds: [...r.fileIds] }));
  const dirtySteps = new Set<string>();

  const swapRoles = (a: string, b: string) => {
    const slotA = slots.find(s => s.role === a);
    const slotB = slots.find(s => s.role === b);
    if (!slotA || !slotB) return false;
    const tmp = slotA.fileIds;
    slotA.fileIds = slotB.fileIds;
    slotB.fileIds = tmp;
    dirtySteps.add(a);
    dirtySteps.add(b);
    return true;
  };

  const assignFile = (role: string, fileId: string) => {
    const slot = slots.find(s => s.role === role);
    if (!slot) return false;
    if (!slot.fileIds.includes(fileId)) slot.fileIds.push(fileId);
    slot.fileIds.sort(); // Ekleme sırasından bağımsız deterministik sonuç
    dirtySteps.add(role);
    return true;
  };

  const missingRoles = () => slots.filter(s => s.fileIds.length < s.expectedFiles).map(s => s.role);
  const isEmpty = () => slots.every(s => s.fileIds.length === 0);
  const normalizedSignature = () =>
    [...slots]
      .sort((x, y) => x.role.localeCompare(y.role))
      .map(s => `${s.role}:${[...s.fileIds].sort().join(",")}`)
      .join("|");

  return {
    title,
    slots,
    assignFile,
    swapRoles,
    missingRoles,
    requiresCloseWarning: () => !isEmpty(),
    dirtySteps: () => [...dirtySteps],
    normalizedSignature,
  };
}

// 0046/011-020: Yalnız yenilenen kaynağı karşılaştırır; eşleşen alan kararlarını korur, kaybolan alan ve yeni alanı ayırır.
export function diffRefreshedSource(
  prevSchema: Record<string, string>,
  nextSchema: Record<string, string>,
  prevRows: number,
  nextRows: number,
  dependentMetricsByCol: Record<string, number>,
) {
  const preservedCols: string[] = [];
  const typeChangedCols: Array<{ col: string; from: string; to: string }> = [];
  const lostCols: string[] = [];
  let impactedCalculations = 0;

  for (const [col, prevType] of Object.entries(prevSchema)) {
    if (!(col in nextSchema)) {
      lostCols.push(col);
      impactedCalculations += dependentMetricsByCol[col] ?? 0;
    } else if (nextSchema[col] !== prevType) {
      typeChangedCols.push({ col, from: prevType, to: nextSchema[col] });
    } else {
      preservedCols.push(col);
    }
  }
  const addedCols = Object.keys(nextSchema).filter(col => !(col in prevSchema));
  return {
    preservedCols,
    typeChangedCols,
    lostCols,
    addedCols,
    autoIncludedAddedCols: [] as string[], // Yeni alanlar kendiliğinden toplama girmez
    impactedCalculations,
    rowDelta: nextRows - prevRows,
  };
}

// 0046/021-030: Sütun sırasından bağımsız, takma ad sürümlü ve yinelenen başlık çakışmasını durduran alan eşleme profili.
export function matchMappingProfile(
  requiredRoles: Record<string, string[]>,
  headers: readonly string[],
) {
  const resolved: Record<string, string> = {};
  const ambiguous: Record<string, string[]> = {};
  const missing: string[] = [];

  for (const [role, aliases] of Object.entries(requiredRoles)) {
    const aliasSet = new Set(aliases.map(a => a.trim().toLowerCase()));
    const matches = headers.filter(h => aliasSet.has(h.trim().toLowerCase()));
    if (matches.length === 1) resolved[role] = matches[0];
    else if (matches.length > 1) ambiguous[role] = matches;
    else missing.push(role);
  }
  return {
    resolved,
    ambiguous,
    missing,
    ready: missing.length === 0 && Object.keys(ambiguous).length === 0,
  };
}

// 0046/031-040: Şema sapması (tümü boşalan sütun, kaybolan/yeni para kodu ve anahtar benzersizliği değişimi).
export function detectSchemaDrift(
  base: { currencies: string[]; uniqueKeyRatio: number; columnFillRates: Record<string, number> },
  next: { currencies: string[]; uniqueKeyRatio: number; columnFillRates: Record<string, number> },
) {
  const baseCur = new Set(base.currencies);
  const nextCur = new Set(next.currencies);
  const lostCurrencies = [...baseCur].filter(c => !nextCur.has(c));
  const addedCurrencies = [...nextCur].filter(c => !baseCur.has(c));
  const emptiedColumns = Object.entries(next.columnFillRates)
    .filter(([col, rate]) => rate === 0 && (base.columnFillRates[col] ?? 0) > 0)
    .map(([col]) => col);
  return {
    lostCurrencies,
    addedCurrencies,
    emptiedColumns,
    uniquenessDelta: Number((next.uniqueKeyRatio - base.uniqueKeyRatio).toFixed(4)),
    hasDrift: lostCurrencies.length > 0 || addedCurrencies.length > 0 || emptiedColumns.length > 0 || base.uniqueKeyRatio !== next.uniqueKeyRatio,
  };
}

// 0046/041-050: Ay sayfalarını takvim sırasına koyar, ortak sütunları kesişimle bulur ve yinelenen ayı onaya sunar.
export function planMonthlySheets(sheets: readonly { name: string; monthKey: string; columns: string[] }[]) {
  const sorted = [...sheets].sort((a, b) => a.monthKey.localeCompare(b.monthKey) || a.name.localeCompare(b.name));
  const seenMonths = new Map<string, number>();
  for (const s of sorted) seenMonths.set(s.monthKey, (seenMonths.get(s.monthKey) ?? 0) + 1);
  const duplicateMonths = [...seenMonths.entries()].filter(([, c]) => c > 1).map(([m]) => m);
  const commonColumns = sorted.length === 0
    ? []
    : sorted[0].columns.filter(col => sorted.every(s => s.columns.includes(col)));
  return { orderedSheets: sorted, duplicateMonths, commonColumns };
}

// 0046/051-060: Kaynak önceliğiyle değer çözer; gerçek sıfır geçerli sayılır, aynı öncelikteki uyuşmazlık durdurulur.
export function resolvePrioritizedValue(
  candidates: readonly { sourceId: string; priority: number; value: number | null | undefined; manual?: boolean }[],
) {
  const manualPick = candidates.find(c => c.manual && c.value !== null && c.value !== undefined);
  if (manualPick) return { stopped: false, reason: null, value: manualPick.value!, sourceId: manualPick.sourceId, usedFallback: false };
  const valid = candidates.filter(c => c.value !== null && c.value !== undefined);
  if (valid.length === 0) return { stopped: false, reason: null, value: null, sourceId: null, usedFallback: false };
  const bestPriority = Math.min(...valid.map(c => c.priority));
  const top = valid.filter(c => c.priority === bestPriority);
  const uniqueVals = new Set(top.map(c => c.value));
  if (uniqueVals.size > 1) return { stopped: true, reason: "priority-conflict", value: null, sourceId: null, usedFallback: false };
  const minDeclared = Math.min(...candidates.map(c => c.priority));
  return { stopped: false, reason: null, value: top[0].value!, sourceId: top[0].sourceId, usedFallback: bestPriority > minDeclared };
}

// 0046/061-070: Kaçışlı ayraçlı bileşik anahtar kurar ve aşırı çoğalmayı önceden hesaplar (2x3 = 6).
export function previewCompositeJoin(
  leftKeys: readonly string[][],
  rightKeys: readonly string[][],
  maxPreviewRows = 100,
) {
  const encode = (parts: readonly string[]) => JSON.stringify(parts.map(p => p.trim()));
  const rightCount = new Map<string, number>();
  for (const rk of rightKeys) {
    const k = encode(rk);
    rightCount.set(k, (rightCount.get(k) ?? 0) + 1);
  }
  let projectedMatches = 0;
  let unmatchedLeft = 0;
  for (const lk of leftKeys) {
    const c = rightCount.get(encode(lk)) ?? 0;
    if (c === 0) unmatchedLeft += 1;
    projectedMatches += c;
  }
  return {
    projectedMatches,
    unmatchedLeft,
    exceedsPreviewLimit: projectedMatches > maxPreviewRows,
    explosionRatio: leftKeys.length > 0 ? Number((projectedMatches / leftKeys.length).toFixed(2)) : 0,
  };
}

// 0046/071-090: Görünmez karakter farkı tespiti ve asimetrik kaynak kapsama matrisi.
export function inspectKeyCharDiff(a: string, b: string) {
  const hasInvisible = /[\u200B-\u200D\uFEFF\u00A0]/.test(a) || /[\u200B-\u200D\uFEFF\u00A0]/.test(b);
  const diffIndices: number[] = [];
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (a[i] !== b[i]) diffIndices.push(i);
  }
  return { equal: diffIndices.length === 0, hasInvisible, diffIndices };
}

// İki kaynak arasındaki yönlü eşleşme oranlarını boş anahtarları paydadan çıkararak hesaplar.
export function computeCoverageMatrix(leftKeys: readonly string[], rightKeys: readonly string[]) {
  const leftClean = new Set(leftKeys.map(k => k.trim()).filter(Boolean));
  const rightClean = new Set(rightKeys.map(k => k.trim()).filter(Boolean));
  const leftMatched = [...leftClean].filter(k => rightClean.has(k)).length;
  const rightMatched = [...rightClean].filter(k => leftClean.has(k)).length;
  return {
    leftToRightPct: leftClean.size > 0 ? Number(((leftMatched / leftClean.size) * 100).toFixed(2)) : null,
    rightToLeftPct: rightClean.size > 0 ? Number(((rightMatched / rightClean.size) * 100).toFixed(2)) : null,
    unmatchedLeft: leftClean.size - leftMatched,
    unmatchedRight: rightClean.size - rightMatched,
  };
}

// 0046/091-100: Döngülü bağımlılıkları reddeden topolojik işlem planı sıralayıcısı.
export function validateExecutionPlan(steps: readonly { id: string; dependsOn: string[]; disabled?: boolean }[]) {
  const active = steps.filter(s => !s.disabled);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const order: string[] = [];
  const map = new Map(active.map(s => [s.id, s]));
  let hasCycle = false;

  const dfs = (id: string) => {
    if (visiting.has(id)) { hasCycle = true; return; }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dep of map.get(id)?.dependsOn ?? []) {
      if (map.has(dep)) dfs(dep);
    }
    visiting.delete(id);
    visited.add(id);
    order.push(id);
  };

  for (const s of active) {
    if (!visited.has(s.id)) dfs(s.id);
  }
  return { valid: !hasCycle, hasCycle, order: hasCycle ? [] : order };
}
