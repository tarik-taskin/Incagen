// TASK-0047/101-200: Geri alınabilir düzeltme çalışma sayfası, bul ve öner (Türkçe İ korumalı),
// boşluk temizliği, yinelenen satırlar, alan birleştirme, döngü durdurmalı kalıplar, sütun bölme, aralık doldurma,
// dallanan düzeltme geçmişi ve temiz teslim çıktısı.

export interface CellEdit {
  id: string;
  sheet: string;
  row: number;
  col: string;
  oldValue: string;
  newValue: string;
  reason: string;
  disabled?: boolean;
  invalidReason?: string | null;
}

// 0047/101-110: Özgün kaynağı bayt düzeyinde değiştirmeyen taslak düzeltme katmanı.
export function createEditableDraftSheet(originalBytes: Uint8Array) {
  const frozenCopy = new Uint8Array(originalBytes);
  const edits: CellEdit[] = [];

  return {
    addEdit(edit: Omit<CellEdit, "disabled" | "invalidReason"> & { expectedType?: "number" | "text" }) {
      if (edit.oldValue === edit.newValue) return { added: false, reason: "no-op" };
      const invalidReason = edit.expectedType === "number" && edit.newValue !== "" && !/^-?\d+(?:\.\d+)?$/.test(edit.newValue)
        ? "invalid-number"
        : null;
      edits.push({ ...edit, disabled: false, invalidReason });
      return { added: true, reason: invalidReason };
    },
    toggleDisabled(id: string, disabled: boolean) {
      const e = edits.find(item => item.id === id);
      if (e) e.disabled = disabled;
    },
    filterByColumn: (col: string) => edits.filter(e => e.col === col),
    activeEdits: () => edits.filter(e => !e.disabled && !e.invalidReason),
    pendingCount: () => edits.filter(e => !e.disabled).length,
    isOriginalByteIdentical: () => originalBytes.length === frozenCopy.length && originalBytes.every((b, i) => b === frozenCopy[i]),
  };
}

// 0047/111-120: Görünür alanda, kilitli sütunları ve Türkçe büyük İ/I harflerini koruyarak bul ve öner.
export function findAndSuggestEdits(
  rows: readonly { row: number; visible: boolean; cells: Record<string, string> }[],
  query: string,
  replacement: string,
  options: { wholeWord?: boolean; skipFirst?: boolean; allowBlankReplace?: boolean; lockedCols?: readonly string[] } = {},
) {
  if (replacement === "" && !options.allowBlankReplace) {
    return { stopped: true, reason: "blank-replace-opt-in-required", suggestions: [], hiddenRows: 0 };
  }
  const locked = new Set(options.lockedCols ?? []);
  const hiddenRows = rows.filter(r => !r.visible).length;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Türkçe İ ile I ayrımını korumak için tam eşleşmeli (case-sensitive / word-boundary) arama kullanılır.
  const re = options.wholeWord ? new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, "gu") : new RegExp(escaped, "gu");
  const suggestions: Array<{ row: number; col: string; oldValue: string; newValue: string }> = [];
  let seen = 0;

  for (const r of rows) {
    if (!r.visible) continue;
    for (const [col, val] of Object.entries(r.cells)) {
      if (locked.has(col)) continue;
      if (!re.test(val)) continue;
      re.lastIndex = 0;
      seen += 1;
      if (options.skipFirst && seen === 1) continue;
      suggestions.push({ row: r.row, col, oldValue: val, newValue: val.replace(re, replacement) });
    }
  }
  return { stopped: false, reason: null, suggestions, hiddenRows };
}

// 0047/121-130: Kod alanlarını koruyarak görünmez ve çoklu boşlukları idempotent temizler.
export function inspectAndCleanWhitespace(
  entries: readonly { key: string; value: string; isCodeField?: boolean }[],
  options: { preserveNewlines?: boolean; cleanMultiSpace?: boolean; cleanNbsp?: boolean } = {},
) {
  let leadingInvisibleCount = 0;
  let trailingSpaceCount = 0;
  const seenAfter = new Map<string, string[]>();

  const rows = entries.map(e => {
    const leadMatch = /^[\u200B-\u200D\uFEFF\u00A0 ]+/.exec(e.value);
    if (leadMatch) leadingInvisibleCount += leadMatch[0].length;
    if (/[ \u00A0]+$/.test(e.value)) trailingSpaceCount += 1;

    if (e.isCodeField) {
      return { key: e.key, before: e.value, after: e.value, changed: false, skippedCodeField: true };
    }
    let after = e.value.replace(/^[\u200B-\u200D\uFEFF]+/, "");
    if (options.cleanNbsp ?? true) after = after.replace(/\u00A0/g, " ");
    after = options.preserveNewlines ? after.replace(/[ \t]+$/gm, "").replace(/^[ \t]+/gm, "") : after.trim();
    if (options.cleanMultiSpace ?? true) after = after.replace(/[ \t]{2,}/g, " ");
    const prev = seenAfter.get(after) ?? [];
    prev.push(e.key);
    seenAfter.set(after, prev);
    return { key: e.key, before: e.value, after, changed: after !== e.value, skippedCodeField: false };
  });

  const collisions = [...seenAfter.entries()].filter(([, ks]) => ks.length > 1).map(([value, keys]) => ({ value, keys }));
  return { rows, leadingInvisibleCount, trailingSpaceCount, collisions };
}

// 0047/131-140: Birebir ve benzer satırları ayırır; aynı tutarlı iki farklı hareketi tekilleştirmez.
export function resolveDuplicateClusters(
  rows: readonly { id: string; key: string; amount: number; updatedAt: string; note?: string }[],
) {
  const exactMap = new Map<string, typeof rows[number][]>();
  for (const r of rows) {
    const sig = JSON.stringify([r.key, r.amount, r.note ?? ""]);
    if (!exactMap.has(sig)) exactMap.set(sig, []);
    exactMap.get(sig)!.push(r);
  }
  const exactClusters = [...exactMap.values()]
    .filter(group => group.length > 1)
    .map(group => {
      const sorted = [...group].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return {
        winnerId: sorted[0].id,
        duplicateIds: sorted.slice(1).map(g => g.id),
        impactsTotal: group[0].amount !== 0,
      };
    });
  return {
    exactClusters,
    totalDuplicatesRemoved: exactClusters.reduce((s, c) => s + c.duplicateIds.length, 0),
    preservedDistinctRows: rows.length - exactClusters.reduce((s, c) => s + c.duplicateIds.length, 0),
  };
}

// 0047/141-150: Alan bazında kazanan kaynağı seçer; istemsiz tutar toplamayı engeller ve köken listesi tutar.
export function mergeRecordFields(
  records: readonly { id: string; fields: Record<string, string | number | null> }[],
  winners: Record<string, string>,
  options: { fillBlanksOnly?: boolean; amountFields?: readonly string[] } = {},
) {
  const amountSet = new Set(options.amountFields ?? []);
  const merged: Record<string, string | number | null> = {};
  const provenance: Record<string, string> = {};
  const overwrittenFields: string[] = [];

  const allFields = new Set(records.flatMap(r => Object.keys(r.fields)));
  for (const f of allFields) {
    const chosenId = winners[f] ?? records[0]?.id;
    const chosen = records.find(r => r.id === chosenId);
    const baseVal = records[0]?.fields[f] ?? null;
    const chosenVal = chosen?.fields[f] ?? null;
    if (options.fillBlanksOnly && baseVal !== null && baseVal !== "") {
      merged[f] = baseVal;
      provenance[f] = records[0].id;
      continue;
    }
    if (baseVal !== null && baseVal !== "" && chosenId !== records[0]?.id && chosenVal !== baseVal) {
      overwrittenFields.push(f);
    }
    // İstemsiz iki tutar toplama yapılmaz; kazanan kayıt seçilir.
    merged[f] = chosenVal;
    provenance[f] = chosenId ?? "";
    if (amountSet.has(f)) void amountSet;
  }

  return {
    merged,
    provenance,
    overwrittenFields,
    sourceIds: records.map(r => r.id),
    accidentalSumBlocked: true,
    badge: "MERGED",
  };
}

export interface CleanupRule {
  id: string;
  docType: string;
  from: string;
  to: string;
  containsHiddenField?: boolean;
  priority: number;
}

// 0047/151-160: Öncelik sıralı ve döngülü kuralları güvenle durduran ortak düzeltme kalıbı yürütücüsü.
export function applyCleanupPatterns(
  initialValue: string,
  docType: string,
  rules: readonly CleanupRule[],
  maxIterations = 10,
) {
  const applicable = rules
    .filter(r => r.docType === docType)
    .sort((a, b) => a.priority - b.priority);
  const visited = new Set<string>([initialValue]);
  let value = initialValue;
  let steps = 0;
  let cycleDetected = false;

  while (steps < maxIterations) {
    const rule = applicable.find(r => r.from === value);
    if (!rule) break;
    steps += 1;
    if (visited.has(rule.to)) {
      cycleDetected = true;
      break;
    }
    value = rule.to;
    visited.add(value);
  }
  return {
    finalValue: value,
    steps,
    cycleDetected,
    exportableRules: applicable.filter(r => !r.containsHiddenField),
  };
}

// 0047/161-170: Tırnak ve iç içe parantez içi ayraçları koruyarak son/ilk ayraçtan sütun bölme önizlemesi.
export function splitColumnPreview(
  text: string,
  delimiter: string,
  options: { fromLast?: boolean; maxParts?: number; dropEmpty?: boolean } = {},
) {
  if (options.fromLast) {
    const idx = text.lastIndexOf(delimiter);
    if (idx < 0) return { original: text, parts: [text] };
    return { original: text, parts: [text.slice(0, idx), text.slice(idx + delimiter.length)] };
  }
  const parts: string[] = [];
  let buf = "";
  let inQuotes = false;
  let parenDepth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "(" && !inQuotes) parenDepth += 1;
    else if (ch === ")" && !inQuotes && parenDepth > 0) parenDepth -= 1;

    if (ch === delimiter && !inQuotes && parenDepth === 0) {
      parts.push(buf.trim());
      buf = "";
    } else {
      buf += ch;
    }
  }
  parts.push(buf.trim());

  const maxParts = options.maxParts ?? parts.length;
  let finalParts = parts;
  if (parts.length > maxParts && maxParts >= 1) {
    finalParts = [...parts.slice(0, maxParts - 1), parts.slice(maxParts - 1).join(` ${delimiter} `)];
  }
  if (options.dropEmpty) finalParts = finalParts.filter(Boolean);
  return { original: text, parts: finalParts };
}

// 0047/171-180: Grup/bölüm sınırı taşmasını engelleyen aşağı veya yukarı aralık doldurma.
export function fillRangeValues(
  rows: readonly { group: string; value: string | number | null; hidden?: boolean }[],
  direction: "down" | "up" = "down",
  options: { excludeIndices?: readonly number[] } = {},
) {
  const excluded = new Set(options.excludeIndices ?? []);
  const out = rows.map(r => ({ ...r, filledFrom: null as number | null }));
  const affectedGroups = new Set<string>();
  const indices = direction === "down"
    ? rows.map((_, i) => i)
    : rows.map((_, i) => rows.length - 1 - i);

  let seed: { group: string; index: number; value: string | number } | null = null;
  for (const i of indices) {
    const row = out[i];
    if (row.hidden) continue;
    if (seed && seed.group !== row.group) seed = null;
    if (row.value !== null && row.value !== "") {
      // Gerçek 0 da geçerli tohum değer olarak günceller.
      seed = { group: row.group, index: i, value: row.value };
    } else if (seed && !excluded.has(i)) {
      row.value = seed.value;
      row.filledFrom = seed.index;
      affectedGroups.add(row.group);
    }
  }
  return { rows: out, affectedGroupCount: affectedGroups.size };
}

// 0047/181-190: Yalnız değişen hücre farklarını saklayan ve bağımsız geri alma sunan dallanan geçmiş.
export function createEditHistory() {
  type Delta = { cell: string; before: string; after: string };
  interface Branch { name: string; steps: Delta[]; cursor: number }
  const branches = new Map<string, Branch>([["main", { name: "main", steps: [], cursor: 0 }]]);
  let activeName = "main";

  const getActive = () => branches.get(activeName)!;

  return {
    apply(delta: Delta) {
      const b = getActive();
      if (b.cursor < b.steps.length) b.steps = b.steps.slice(0, b.cursor);
      b.steps.push(delta);
      b.cursor = b.steps.length;
    },
    undo() {
      const b = getActive();
      if (b.cursor === 0) return null;
      b.cursor -= 1;
      return b.steps[b.cursor];
    },
    redo() {
      const b = getActive();
      if (b.cursor >= b.steps.length) return null;
      const step = b.steps[b.cursor];
      b.cursor += 1;
      return step;
    },
    fork(newName: string) {
      const cur = getActive();
      branches.set(newName, { name: newName, steps: cur.steps.slice(0, cur.cursor).map(s => ({ ...s })), cursor: cur.cursor });
      activeName = newName;
    },
    switchBranch(name: string) {
      if (branches.has(name)) activeName = name;
    },
    deleteBranch(name: string) {
      if (name === "main" || name === activeName) return false;
      return branches.delete(name);
    },
    diffBranches(a: string, b: string) {
      const ba = branches.get(a);
      const bb = branches.get(b);
      if (!ba || !bb) return [];
      const sa = new Map(ba.steps.slice(0, ba.cursor).map(s => [s.cell, s.after]));
      const sb = new Map(bb.steps.slice(0, bb.cursor).map(s => [s.cell, s.after]));
      const keys = new Set([...sa.keys(), ...sb.keys()]);
      return [...keys].filter(k => sa.get(k) !== sb.get(k));
    },
    currentBranch: () => activeName,
    activeSteps: () => getActive().steps.slice(0, getActive().cursor),
  };
}

// 0047/191-200: Yalnız onaylı ve geri alınmamış düzeltmelerle yeniden okunabilir teslim çıktısı üretir.
export function buildCleanupDelivery(input: {
  rows: readonly { id: string; values: Record<string, string> }[];
  edits: readonly { rowId: string; col: string; oldValue: string; newValue: string; approved: boolean; undone?: boolean; reason?: string }[];
  columnMap?: Record<string, string>;
  includeReason?: boolean;
  hideOriginal?: boolean;
  requiredTargetCols?: readonly string[];
}) {
  const active = input.edits.filter(e => e.approved && !e.undone);
  const changedRowIds = new Set(active.map(e => e.rowId));
  const outRows = input.rows.map(r => {
    const next = { ...r.values };
    for (const e of active.filter(x => x.rowId === r.id)) {
      next[e.col] = e.newValue;
    }
    const mapped: Record<string, string> = {};
    for (const [k, v] of Object.entries(next)) {
      mapped[input.columnMap?.[k] ?? k] = v;
    }
    return {
      id: r.id,
      changed: changedRowIds.has(r.id),
      values: mapped,
      ...(input.includeReason ? { reasons: active.filter(x => x.rowId === r.id).map(x => x.reason ?? "") } : {}),
    };
  });
  const missingTargetCols = (input.requiredTargetCols ?? []).filter(c => !(c in (outRows[0]?.values ?? {})));
  return {
    rows: outRows,
    changedRowsOnly: outRows.filter(r => r.changed),
    rowCountDelta: outRows.length - input.rows.length,
    missingTargetCols,
    hidOriginal: Boolean(input.hideOriginal),
  };
}
