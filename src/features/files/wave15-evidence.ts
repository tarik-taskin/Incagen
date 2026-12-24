// TASK-0041/261-300: Kaynaklar arası gezinme yığını, rapor metni arama, sonuç güveni denetimi ve rapor karşılaştırma.

// 0041/261-270: Son beş kanıt için oturum içi geri/ileri yığını (ardışık tekrar engeli, kaldırılan kaynak temizliği).
export function createEvidenceHistory(maxSize = 5) {
  let stack: string[] = [];
  let cursor = -1;
  return {
    visit(sourceId: string) {
      if (stack[cursor] === sourceId) return;
      stack = [...stack.slice(0, cursor + 1), sourceId];
      if (stack.length > maxSize) stack = stack.slice(stack.length - maxSize);
      cursor = stack.length - 1;
    },
    back() {
      if (cursor > 0) cursor -= 1;
      return stack[cursor] ?? null;
    },
    forward() {
      if (cursor < stack.length - 1) cursor += 1;
      return stack[cursor] ?? null;
    },
    remove(sourceId: string) {
      stack = stack.filter(s => s !== sourceId);
      cursor = Math.min(cursor, stack.length - 1);
    },
    state: () => ({ stack: [...stack], cursor, current: stack[cursor] ?? null }),
  };
}

// 0041/271-280: Tam ifade, başlık veya bölgesel ondalık sayı araması ve döngüsel ileri/geri eşleşme.
export function searchReportEntries(
  entries: readonly { id: string; text: string; isHeading?: boolean; value?: number }[],
  query: string,
  options?: { headingsOnly?: boolean; valueOnly?: boolean },
) {
  const q = query.trim();
  if (!q) return { matches: [] as string[], count: 0 };
  const normalizedNum = Number(q.replace(",", "."));
  const qLower = q.toLowerCase();

  const matches = entries
    .filter(e => {
      if (options?.headingsOnly && !e.isHeading) return false;
      if (options?.valueOnly) {
        return Number.isFinite(normalizedNum) && e.value === normalizedNum;
      }
      return e.text.toLowerCase().includes(qLower) || (Number.isFinite(normalizedNum) && e.value === normalizedNum);
    })
    .map(e => e.id);

  return { matches, count: matches.length };
}

// 0041/281-290: Sonuç güveni denetimi (dayanaksız nedensellik, karşılaştırmasız artış, eksik kaynak, çelişen tarih).
export function auditClaimConfidence(claims: readonly {
  id: string;
  text: string;
  kind: "computed" | "commentary";
  hasSource: boolean;
  hasBaseline?: boolean;
  unitAllowed?: boolean;
}[]) {
  const issues: Array<{ id: string; code: "missing-source" | "unsupported-causation" | "no-baseline" | "disallowed-unit" }> = [];
  for (const c of claims) {
    if (!c.hasSource) issues.push({ id: c.id, code: "missing-source" });
    if (c.kind === "commentary" && /sebep oldu|neden oldu|caused/i.test(c.text) && !c.hasSource) {
      issues.push({ id: c.id, code: "unsupported-causation" });
    }
    if (/arttı|yükseldi|increased/i.test(c.text) && c.hasBaseline === false) {
      issues.push({ id: c.id, code: "no-baseline" });
    }
    if (c.unitAllowed === false) issues.push({ id: c.id, code: "disallowed-unit" });
  }
  const groundedCount = claims.filter(c => c.hasSource).length;
  return {
    total: claims.length,
    groundedCount,
    coverageRatio: claims.length > 0 ? Number((groundedCount / claims.length).toFixed(4)) : 0,
    issues,
  };
}

// 0041/291-300: İki kayıtlı rapor arasında yeni, kaldırılmış, kaynağı değişmiş ve yalnız tutarı değişmiş metrik farkı (0 kota).
export function diffSavedReports(
  left: readonly { name: string; value: number; sourceId: string; method: string }[],
  right: readonly { name: string; value: number; sourceId: string; method: string }[],
) {
  const lMap = new Map(left.map(m => [m.name, m]));
  const rMap = new Map(right.map(m => [m.name, m]));
  const added: string[] = [];
  const removed: string[] = [];
  const sourceChanged: string[] = [];
  const methodChanged: string[] = [];
  const valueOnlyChanged: string[] = [];

  for (const [name, rm] of rMap.entries()) {
    const lm = lMap.get(name);
    if (!lm) added.push(name);
    else if (lm.method !== rm.method) methodChanged.push(name);
    else if (lm.sourceId !== rm.sourceId) sourceChanged.push(name);
    else if (lm.value !== rm.value) valueOnlyChanged.push(name);
  }
  for (const name of lMap.keys()) {
    if (!rMap.has(name)) removed.push(name);
  }
  return { added, removed, sourceChanged, methodChanged, valueOnlyChanged, analysisQuotaConsumed: 0 };
}
