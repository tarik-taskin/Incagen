// TASK-0045/301-400: Düzenlenebilir veri kalitesi kuralları, alanlar arası tutarlılık, koşullu kurallar,
// kural seti yönetimi, deneme alanı, ihlal kuyruğu, istisnalar, karşılaştırma, kalite raporu ve taşıma.

export type RuleSeverity = "warn" | "block";

export interface QualityRule {
  id: string;
  version: number;
  name: string;
  enabled: boolean;
  severity: RuleSeverity;
  field: string;
  kind: "required" | "range" | "maxLength" | "allowedValues" | "dateOrder" | "sumEquals";
  min?: number | null;
  max?: number | null;
  maxLength?: number;
  allowedValues?: string[];
  secondaryField?: string;
  sumFields?: string[];
  unitField?: string;
  whenField?: string;
  whenEquals?: string[];
  caseSensitive?: boolean;
}

export interface RuleViolation {
  row: number;
  ruleId: string;
  ruleVersion: number;
  severity: RuleSeverity;
  field: string;
  code: string;
}

// Görünür karakter (Unicode kod noktası) sayısını döndürür.
function visibleLength(value: string): number {
  return [...value].length;
}

// 0045/301-330: Kural çelişkilerini (min > max) kayıt öncesinde reddeder.
export function validateQualityRule(rule: QualityRule): { valid: boolean; reason: string | null } {
  if (!rule.name.trim()) return { valid: false, reason: "empty-name" };
  if (rule.kind === "range" && rule.min !== null && rule.min !== undefined && rule.max !== null && rule.max !== undefined && rule.min > rule.max) {
    return { valid: false, reason: "inverted-range" };
  }
  return { valid: true, reason: null };
}

// 0045/301-330 & 351-360: Satırlar üzerinde etkin kuralları ve koşullu filtreleri çalıştırır; uygulanmayan kuralı başarı saymaz.
export function evaluateQualityRules(
  rows: readonly { row: number; data: Record<string, unknown> }[],
  rules: readonly QualityRule[],
) {
  const violations: RuleViolation[] = [];
  const ruleStats: Record<string, { evaluated: number; skippedCondition: number; violations: number }> = {};

  for (const rule of rules) {
    if (!rule.enabled) continue;
    ruleStats[rule.id] = { evaluated: 0, skippedCondition: 0, violations: 0 };

    for (const r of rows) {
      if (rule.whenField && rule.whenEquals && rule.whenEquals.length > 0) {
        const condRaw = r.data[rule.whenField];
        if (condRaw === null || condRaw === undefined || String(condRaw).trim() === "") {
          ruleStats[rule.id].skippedCondition += 1;
          continue;
        }
        const condVal = rule.caseSensitive ? String(condRaw) : String(condRaw).toLowerCase();
        const matches = rule.whenEquals.some(w => (rule.caseSensitive ? w : w.toLowerCase()) === condVal);
        if (!matches) {
          ruleStats[rule.id].skippedCondition += 1;
          continue;
        }
      }

      ruleStats[rule.id].evaluated += 1;
      const val = r.data[rule.field];
      const strVal = val === null || val === undefined ? "" : String(val).trim();
      let failedCode: string | null = null;

      if (rule.kind === "required" && strVal === "") {
        failedCode = "required-empty";
      } else if (rule.kind === "range") {
        const num = typeof val === "number" ? val : strVal === "" ? Number.NaN : Number(strVal);
        if (!Number.isFinite(num)) failedCode = "invalid-number";
        else if (rule.min !== null && rule.min !== undefined && num < rule.min) failedCode = "below-min";
        else if (rule.max !== null && rule.max !== undefined && num > rule.max) failedCode = "above-max";
      } else if (rule.kind === "maxLength" && rule.maxLength !== undefined && visibleLength(strVal) > rule.maxLength) {
        failedCode = "exceeds-length";
      } else if (rule.kind === "allowedValues" && rule.allowedValues && strVal !== "") {
        const target = rule.caseSensitive ? strVal : strVal.toLowerCase();
        const ok = rule.allowedValues.some(a => (rule.caseSensitive ? a : a.toLowerCase()) === target);
        if (!ok) failedCode = "disallowed-value";
      } else if (rule.kind === "dateOrder" && rule.secondaryField) {
        const endRaw = r.data[rule.secondaryField];
        if (strVal && endRaw && String(endRaw) < strVal) failedCode = "reversed-date-order";
      } else if (rule.kind === "sumEquals" && rule.sumFields) {
        const parts = rule.sumFields.map(f => Number(r.data[f] ?? 0));
        const expected = Number(r.data[rule.field] ?? 0);
        const sum = Number(parts.reduce((a, b) => a + b, 0).toFixed(2));
        if (Math.abs(sum - expected) > 0.01) failedCode = "sum-mismatch";
      }

      if (failedCode) {
        violations.push({
          row: r.row,
          ruleId: rule.id,
          ruleVersion: rule.version,
          severity: rule.severity,
          field: rule.field,
          code: failedCode,
        });
        ruleStats[rule.id].violations += 1;
      }
    }
  }

  const uniqueRowsWithViolations = new Set(violations.map(v => v.row)).size;
  const totalRows = rows.length;
  const rawCompletePct = totalRows > 0 ? ((totalRows - uniqueRowsWithViolations) / totalRows) * 100 : null;
  const roundedCompletePct = rawCompletePct !== null ? Number(rawCompletePct.toFixed(1)) : null;

  return {
    violations,
    uniqueRowsWithViolations,
    ruleStats,
    completeRatePct: roundedCompletePct,
    rounded100Warning: uniqueRowsWithViolations > 0 && roundedCompletePct === 100,
    blockingCount: violations.filter(v => v.severity === "block").length,
  };
}

// 0045/331-340: Kural grubunu bağımsız taslak olarak çoğaltır (kopya düzenlemesi özgünü değiştirmez).
export function cloneRuleSet(rules: readonly QualityRule[]): QualityRule[] {
  return structuredClone([...rules]);
}

// 0045/361-370: Satır+kural+sürüm+süreye bağlı istisna uygular; süresi dolmuş veya kaynak değeri değişmiş istisnayı düşürür.
export function applyRuleExceptions(
  violations: readonly RuleViolation[],
  exceptions: readonly {
    row: number;
    ruleId: string;
    ruleVersion: number;
    expiresOn: string;
    sourceSnapshot: string;
    reason: string;
  }[],
  todayIso: string,
  currentSourceSnapshotByRow: Record<number, string>,
) {
  const active: RuleViolation[] = [];
  const exempted: RuleViolation[] = [];
  const expiredOrStaleCount = exceptions.filter(e =>
    e.expiresOn < todayIso || currentSourceSnapshotByRow[e.row] !== e.sourceSnapshot,
  ).length;

  for (const v of violations) {
    const match = exceptions.find(
      e =>
        e.row === v.row &&
        e.ruleId === v.ruleId &&
        e.ruleVersion === v.ruleVersion &&
        e.expiresOn >= todayIso &&
        currentSourceSnapshotByRow[v.row] === e.sourceSnapshot,
    );
    if (match) exempted.push(v);
    else active.push(v);
  }

  return { active, exempted, exemptedCount: exempted.length, expiredOrStaleCount };
}

// 0045/371-380: İki kural seti çıktısını karşılaştırır; silinen kuralı düzelmiş veri gibi sunmaz.
export function diffRuleSetResults(
  baseRules: readonly QualityRule[],
  nextRules: readonly QualityRule[],
  baseViolations: readonly RuleViolation[],
  nextViolations: readonly RuleViolation[],
) {
  const key = (v: RuleViolation) => `${v.row}::${v.ruleId}::${v.code}`;
  const baseKeys = new Set(baseViolations.map(key));
  const nextKeys = new Set(nextViolations.map(key));
  const nextRuleIds = new Set(nextRules.map(r => r.id));

  const removedRuleIds = baseRules.filter(r => !nextRuleIds.has(r.id)).map(r => r.id);
  const unchanged = [...nextKeys].filter(k => baseKeys.has(k));
  const added = [...nextKeys].filter(k => !baseKeys.has(k));
  const resolved = [...baseKeys].filter(k => !nextKeys.has(k) && nextRuleIds.has(k.split("::")[1]));

  return { removedRuleIds, unchanged, added, resolved };
}

// 0045/391-400: Örnek veri ve notlardan arındırılmış şema sürümlü kural taşıma paketi.
export function exportRulesBundle(rules: readonly QualityRule[], schemaVersion = 1) {
  return JSON.stringify({ schemaVersion, rules: cloneRuleSet(rules) });
}

// İçe aktarılan kural paketini doğrular; desteklenmeyen sürümde mevcut seti korur, tekrarlı kimliği çakışma sayar.
export function importRulesBundle(raw: string, currentRules: readonly QualityRule[], supportedSchema = 1) {
  let parsed: { schemaVersion?: number; rules?: QualityRule[] };
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "invalid-json", rules: currentRules, duplicateIds: [] as string[] };
  }
  if (parsed.schemaVersion !== supportedSchema || !Array.isArray(parsed.rules)) {
    return { ok: false, reason: "unsupported-schema", rules: currentRules, duplicateIds: [] as string[] };
  }
  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  for (const r of parsed.rules) {
    if (seen.has(r.id)) duplicateIds.push(r.id);
    seen.add(r.id);
  }
  if (duplicateIds.length > 0) {
    return { ok: false, reason: "duplicate-rule-id", rules: currentRules, duplicateIds };
  }
  return { ok: true, reason: null, rules: parsed.rules, duplicateIds: [] as string[] };
}
