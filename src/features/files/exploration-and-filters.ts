// TASK-0043/101-120: Yerel ölçüm önerileri ve görsel filtre oluşturucu.
export interface MetricSuggestion {
  id: string;
  label: string;
  requiredKinds: Array<"numeric" | "category" | "date">;
  computable: boolean;
  missingKinds: string[];
  defaultMetricCol?: string;
  defaultGroupCol?: string;
  sampleSummary?: string;
}

export interface ColumnDescriptor {
  name: string;
  kind: "numeric" | "category" | "date" | "text";
}

// 0043/101-110: Sütun tiplerine göre yerel ölçüm sorusu önerileri üretir (ücretli iş açmaz).
export function suggestLocalMetrics(
  columns: readonly ColumnDescriptor[],
  rows: readonly (readonly unknown[])[],
  favorites: readonly string[] = [],
) {
  const numCols = columns.filter(c => c.kind === "numeric");
  const catCols = columns.filter(c => c.kind === "category" || c.kind === "text");
  const dateCols = columns.filter(c => c.kind === "date");

  const templates: Array<{ id: string; label: string; requiredKinds: Array<"numeric" | "category" | "date"> }> = [
    { id: "total-by-group", label: "Gruba göre toplam", requiredKinds: ["numeric", "category"] },
    { id: "trend-by-date", label: "Tarihe göre eğilim", requiredKinds: ["numeric", "date"] },
    { id: "row-count-by-group", label: "Gruba göre kayıt sayısı", requiredKinds: ["category"] },
  ];

  const suggestions: MetricSuggestion[] = templates.map(tpl => {
    const missingKinds: string[] = [];
    if (tpl.requiredKinds.includes("numeric") && numCols.length === 0) missingKinds.push("numeric");
    if (tpl.requiredKinds.includes("category") && catCols.length === 0) missingKinds.push("category");
    if (tpl.requiredKinds.includes("date") && dateCols.length === 0) missingKinds.push("date");
    const computable = missingKinds.length === 0;
    let sampleSummary: string | undefined;
    if (computable && tpl.id === "total-by-group" && numCols[0] && catCols[0]) {
      const mIdx = columns.findIndex(c => c.name === numCols[0].name);
      const gIdx = columns.findIndex(c => c.name === catCols[0].name);
      const firstGroup = rows.find(r => r[gIdx] !== null && r[gIdx] !== undefined && String(r[gIdx]) !== "")?.[gIdx];
      if (firstGroup !== undefined) {
        const sum = rows
          .filter(r => r[gIdx] === firstGroup)
          .reduce((acc, r) => acc + (Number.isFinite(Number(r[mIdx])) ? Number(r[mIdx]) : 0), 0);
        sampleSummary = `${String(firstGroup)}: ${Number(sum.toFixed(2))}`;
      }
    }
    return {
      id: tpl.id,
      label: tpl.label,
      requiredKinds: tpl.requiredKinds,
      computable,
      missingKinds,
      defaultMetricCol: numCols[0]?.name,
      defaultGroupCol: catCols[0]?.name ?? dateCols[0]?.name,
      sampleSummary,
    };
  });

  const validIds = new Set(suggestions.filter(s => s.computable).map(s => s.id));
  const invalidatedFavorites = favorites.filter(fav => !validIds.has(fav));
  return {
    suggestions,
    invalidatedFavorites,
    paidJobsTriggered: 0,
  };
}

export type FilterOperator = "contains" | "between" | "isEmpty" | "dateWithinDays";

export interface FilterRule {
  id: string;
  columnIndex: number;
  columnName: string;
  operator: FilterOperator;
  value?: string;
  min?: number;
  max?: number;
  days?: number;
  negate?: boolean;
  disabled?: boolean;
}

export interface FilterEvaluationResult {
  matchedIndices: number[];
  droppedPerRule: Record<string, number>;
  conflicts: string[];
  summaryText: string;
}

// 0043/111-120: Görsel filtre koşullarını AND/OR birleşimi, tersine çevirme, çelişki uyarısı ve eleme sayısıyla değerlendirir.
export function evaluateFilterGroup(
  rows: readonly (readonly unknown[])[],
  rules: readonly FilterRule[],
  combinator: "all" | "any",
  referenceDateMs = Date.now(),
): FilterEvaluationResult {
  const conflicts: string[] = [];
  const droppedPerRule: Record<string, number> = {};
  const activeRules = rules.filter(r => !r.disabled);

  for (const r of activeRules) {
    if (r.operator === "between" && r.min !== undefined && r.max !== undefined && r.min > r.max) {
      conflicts.push(`${r.columnName}: ${r.min} > ${r.max}`);
    }
  }

  const testRule = (row: readonly unknown[], r: FilterRule): boolean => {
    const cell = row[r.columnIndex];
    const str = cell === null || cell === undefined ? "" : String(cell);
    let hit = false;
    if (r.operator === "isEmpty") {
      hit = str.trim() === "";
    } else if (r.operator === "contains") {
      hit = str.toLowerCase().includes((r.value ?? "").toLowerCase());
    } else if (r.operator === "between") {
      const n = Number(cell);
      if (Number.isFinite(n)) {
        const ge = r.min === undefined || n >= r.min;
        const le = r.max === undefined || n <= r.max;
        hit = ge && le;
      }
    } else if (r.operator === "dateWithinDays") {
      const ms = Date.parse(str);
      if (Number.isFinite(ms)) {
        const cutoff = referenceDateMs - (r.days ?? 30) * 86_400_000;
        hit = ms >= cutoff && ms <= referenceDateMs;
      }
    }
    return r.negate ? !hit : hit;
  };

  for (const r of activeRules) {
    let dropped = 0;
    for (const row of rows) {
      if (!testRule(row, r)) dropped += 1;
    }
    droppedPerRule[r.id] = dropped;
  }

  const matchedIndices: number[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    if (activeRules.length === 0) {
      matchedIndices.push(i);
      continue;
    }
    const ok = combinator === "all"
      ? activeRules.every(r => testRule(rows[i], r))
      : activeRules.some(r => testRule(rows[i], r));
    if (ok) matchedIndices.push(i);
  }

  const parts = activeRules.map(r => {
    const prefix = r.negate ? "NOT " : "";
    if (r.operator === "contains") return `${prefix}${r.columnName} ~ "${r.value ?? ""}"`;
    if (r.operator === "isEmpty") return `${prefix}${r.columnName} = empty`;
    if (r.operator === "between") return `${prefix}${r.columnName} ∈ [${r.min ?? "-∞"}, ${r.max ?? "∞"}]`;
    return `${prefix}${r.columnName} ≤ ${r.days ?? 30}d`;
  });

  return {
    matchedIndices,
    droppedPerRule,
    conflicts,
    summaryText: parts.length === 0 ? "Filtre yok" : parts.join(combinator === "all" ? " AND " : " OR "),
  };
}
