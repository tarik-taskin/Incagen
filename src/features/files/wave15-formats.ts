// TASK-0042/231-290: Sunum, metin belgesi, JSON/NDJSON gezgini, belge sürüm farkı ve oturum terim sözlüğü.

// 0042/231-240: Gizli slayt, konuşmacı notu dışlama, tekrar eden şablon metni ve görsel ağırlıklı slayt uyarısı.
export function inspectPresentationSlides(
  slides: readonly { number: number; hidden?: boolean; title: string; body: string; speakerNotes?: string; imageHeavy?: boolean }[],
) {
  const visible = slides.filter(s => !s.hidden);
  const bodyCounts = new Map<string, number>();
  for (const s of visible) bodyCounts.set(s.body, (bodyCounts.get(s.body) ?? 0) + 1);
  return {
    totalSlides: slides.length,
    hiddenSlideNumbers: slides.filter(s => s.hidden).map(s => s.number),
    imageHeavySlideNumbers: visible.filter(s => s.imageHeavy).map(s => s.number),
    duplicateTemplateTexts: [...bodyCounts.entries()].filter(([, c]) => c > 1).map(([txt]) => txt),
    notesExcludedByDefault: true,
    chartImageAmountDerived: false,
  };
}

// 0042/251-260: JSON kökü, dizi yolları, null/missing ayrımı ve JSON Pointer adresleri.
export function exploreJsonStructure(input: unknown, maxDepth = 4) {
  const arrayPaths: Array<{ pointer: string; length: number }> = [];
  const typeByPath = new Map<string, Set<string>>();
  let truncatedBranches = 0;

  const escape = (k: string) => k.replace(/~/g, "~0").replace(/\//g, "~1");
  const walk = (node: unknown, pointer: string, depth: number) => {
    const kind = node === null ? "null" : Array.isArray(node) ? "array" : typeof node;
    const set = typeByPath.get(pointer || "/") ?? new Set<string>();
    set.add(kind);
    typeByPath.set(pointer || "/", set);
    if (depth >= maxDepth && node !== null && typeof node === "object") {
      truncatedBranches += 1;
      return;
    }
    if (Array.isArray(node)) {
      arrayPaths.push({ pointer: pointer || "/", length: node.length });
      node.slice(0, 20).forEach((el, i) => walk(el, `${pointer}/${i}`, depth + 1));
    } else if (node !== null && typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        walk(v, `${pointer}/${escape(k)}`, depth + 1);
      }
    }
  };

  walk(input, "", 0);
  const conflictingTypePaths = [...typeByPath.entries()].filter(([, s]) => s.size > 1).map(([p]) => p);
  return { rootKind: Array.isArray(input) ? "array" : input === null ? "null" : typeof input, arrayPaths, conflictingTypePaths, truncatedBranches };
}

// 0042/261-270: Satır bazlı JSON (NDJSON) ayrıştırıcı; boş satır numarası, bozuk satırlar ve şema değişimi.
export function parseNdjsonLines(raw: string, maxLineBytes = 1024 * 64) {
  const lines = raw.split(/\r?\n/);
  const validRows: Array<{ line: number; data: Record<string, unknown> }> = [];
  const blankLines: number[] = [];
  const invalidLines: Array<{ line: number; reason: string }> = [];
  const schemaAdditions: Array<{ line: number; keys: string[] }> = [];
  let knownKeys: Set<string> | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i];
    const lineNo = i + 1;
    if (text.trim() === "") {
      blankLines.push(lineNo);
      continue;
    }
    if (text.length > maxLineBytes) {
      invalidLines.push({ line: lineNo, reason: "line-too-large" });
      continue;
    }
    try {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        invalidLines.push({ line: lineNo, reason: "not-an-object" });
        continue;
      }
      const obj = parsed as Record<string, unknown>;
      const keys = Object.keys(obj);
      if (!knownKeys) knownKeys = new Set(keys);
      else {
        const extra = keys.filter(k => !knownKeys!.has(k));
        if (extra.length > 0) {
          schemaAdditions.push({ line: lineNo, keys: extra });
          extra.forEach(k => knownKeys!.add(k));
        }
      }
      validRows.push({ line: lineNo, data: obj });
    } catch {
      invalidLines.push({ line: lineNo, reason: "invalid-json" });
    }
  }
  return { validRows, blankLines, invalidLines, schemaAdditions, validCount: validRows.length };
}

// 0042/271-290: Belge sürüm farkı (taşınan paragraf, rakam değişikliği, boşluk farkını yoksayma).
export function diffDocumentParagraphs(oldParas: readonly string[], newParas: readonly string[]) {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const oldNorm = oldParas.map(norm);
  const newNorm = newParas.map(norm);
  const oldSet = new Set(oldNorm);
  const newSet = new Set(newNorm);

  const moved: Array<{ text: string; oldIndex: number; newIndex: number }> = [];
  const added: number[] = [];
  const removed: number[] = [];
  const numericChanged: number[] = [];

  oldNorm.forEach((t, i) => {
    const ni = newNorm.indexOf(t);
    if (ni === -1) removed.push(i);
    else if (ni !== i) moved.push({ text: t, oldIndex: i, newIndex: ni });
  });
  newNorm.forEach((t, i) => {
    if (!oldSet.has(t)) {
      added.push(i);
      if (/\d/.test(t)) numericChanged.push(i);
    }
  });
  const unchangedCount = oldNorm.filter(t => newSet.has(t)).length;
  return { moved, added, removed, numericChanged, unchangedCount };
}
