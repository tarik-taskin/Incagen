// TASK-0041/131-140: Kural tabanlı veri kontrolleri, çelişki denetimi ve kuruş toleranslı miktar×fiyat kontrolü.
export type ValidationRule =
  | { id: string; kind: "min"; column: number; value: number; enabled?: boolean }
  | { id: string; kind: "max"; column: number; value: number; inclusive?: boolean; enabled?: boolean }
  | { id: string; kind: "allowed"; column: number; values: readonly string[]; enabled?: boolean }
  | { id: string; kind: "required-if"; whenColumn: number; whenEquals: string; targetColumn: number; enabled?: boolean }
  | { id: string; kind: "date-order"; startColumn: number; endColumn: number; enabled?: boolean }
  | { id: string; kind: "qty-times-price"; qtyColumn: number; priceColumn: number; totalColumn: number; tolerance?: number; enabled?: boolean };

export interface RuleViolation {
  ruleId: string;
  rowIndex: number;
  reason: string;
}

export interface RuleEvaluationResult {
  violations: RuleViolation[];
  affectedRowsByRule: Record<string, number>;
  uniqueAffectedRowCount: number;
  conflictingRuleIds: string[];
}

const toNum = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

// 138: Aynı sütunda alt > üst gibi çelişen kuralları uygulamadan tespit eder.
export function detectRuleConflicts(rules: readonly ValidationRule[]): string[] {
  const conflicts: string[] = [];
  const mins = rules.filter((r): r is Extract<ValidationRule, { kind: "min" }> => r.kind === "min" && r.enabled !== false);
  const maxs = rules.filter((r): r is Extract<ValidationRule, { kind: "max" }> => r.kind === "max" && r.enabled !== false);
  for (const minRule of mins) {
    for (const maxRule of maxs) {
      if (minRule.column !== maxRule.column) continue;
      if (minRule.value > maxRule.value || (minRule.value === maxRule.value && maxRule.inclusive === false)) {
        conflicts.push(`${minRule.id}↔${maxRule.id}`);
      }
    }
  }
  return conflicts;
}

// 131-140: Etkin kuralları satırlar üzerinde çalıştırır; devre dışı kurallar atlanır.
export function evaluateValidationRules(
  rows: readonly (readonly unknown[])[],
  rules: readonly ValidationRule[],
): RuleEvaluationResult {
  const conflictingRuleIds = detectRuleConflicts(rules);
  const violations: RuleViolation[] = [];
  const affectedSets = new Map<string, Set<number>>();
  const allAffected = new Set<number>();

  const record = (ruleId: string, rowIndex: number, reason: string) => {
    violations.push({ ruleId, rowIndex, reason });
    const set = affectedSets.get(ruleId) ?? new Set<number>();
    set.add(rowIndex);
    affectedSets.set(ruleId, set);
    allAffected.add(rowIndex);
  };

  for (const rule of rules) {
    if (rule.enabled === false) continue;
    affectedSets.set(rule.id, new Set<number>());
    rows.forEach((row, idx) => {
      if (rule.kind === "min") {
        const n = toNum(row[rule.column]);
        if (n !== null && n < rule.value) record(rule.id, idx, `${n} < ${rule.value}`);
      } else if (rule.kind === "max") {
        const n = toNum(row[rule.column]);
        const inclusive = rule.inclusive !== false;
        if (n !== null && (inclusive ? n > rule.value : n >= rule.value)) {
          record(rule.id, idx, `${n} ${inclusive ? ">" : ">="} ${rule.value}`);
        }
      } else if (rule.kind === "allowed") {
        const val = row[rule.column] === null || row[rule.column] === undefined ? "" : String(row[rule.column]).trim();
        if (val && !rule.values.includes(val)) record(rule.id, idx, `İzin dışı: ${val}`);
      } else if (rule.kind === "required-if") {
        const trigger = String(row[rule.whenColumn] ?? "").trim();
        const target = String(row[rule.targetColumn] ?? "").trim();
        if (trigger === rule.whenEquals && !target) record(rule.id, idx, "Koşula bağlı zorunlu alan boş");
      } else if (rule.kind === "date-order") {
        const s = Date.parse(String(row[rule.startColumn] ?? ""));
        const e = Date.parse(String(row[rule.endColumn] ?? ""));
        if (Number.isFinite(s) && Number.isFinite(e) && s > e) record(rule.id, idx, "Başlangıç tarihi bitişten sonra");
      } else if (rule.kind === "qty-times-price") {
        const q = toNum(row[rule.qtyColumn]);
        const p = toNum(row[rule.priceColumn]);
        const t = toNum(row[rule.totalColumn]);
        const tol = rule.tolerance ?? 0.01;
        if (q !== null && p !== null && t !== null && Math.abs(q * p - t) > tol + 1e-9) {
          record(rule.id, idx, `${q}×${p}=${(q * p).toFixed(2)} ≠ ${t}`);
        }
      }
    });
  }

  const affectedRowsByRule: Record<string, number> = {};
  for (const [id, set] of affectedSets.entries()) affectedRowsByRule[id] = set.size;

  return {
    violations,
    affectedRowsByRule,
    uniqueAffectedRowCount: allAffected.size,
    conflictingRuleIds,
  };
}
