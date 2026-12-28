// TASK-0048/101-200: Bulgudan fiziksel kaynak satırına bağlama, son açılan kaynak izi,
// çok kaynaklı dayanak kontrolü, güvenli satır atlama ve kaynak bazlı özet metrik yardımcıları.

export interface EvidenceRef {
  sourceId: string;
  sha256: string;
  chunkId: string;
  rowStart?: number;
  rowEnd?: number;
}

export interface SourceRecordTrailEntry {
  sourceId: string;
  label: string;
  row?: number;
  openedAt: number;
}

// 0048/101-120: Bulgudan gelen satır numarasını fiziksel aralıkta doğrular; hatalı/negatif/kesirli girdiyi reddeder.
export function validatePhysicalRowJump(rawInput: string, availableRows: readonly number[]) {
  const trimmed = rawInput.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return { ok: false, reason: "invalid-row-format" as const, targetRow: null };
  }
  const target = Number(trimmed);
  if (!Number.isSafeInteger(target) || target <= 0) {
    return { ok: false, reason: "invalid-row-format" as const, targetRow: null };
  }
  if (!availableRows.includes(target)) {
    return { ok: false, reason: "row-not-found" as const, targetRow: null };
  }
  return { ok: true, reason: null, targetRow: target };
}

// 0048/121-140: Son incelenen kaynakları tekrarlı kayıt bırakmadan sabit boyutta izler.
export function pushRecentSourceTrail(
  trail: readonly SourceRecordTrailEntry[],
  next: SourceRecordTrailEntry,
  maxItems = 5,
): SourceRecordTrailEntry[] {
  const deduped = trail.filter(entry => !(entry.sourceId === next.sourceId && entry.row === next.row));
  return [next, ...deduped].slice(0, Math.max(1, maxItems));
}

// 0048/141-160: Dayanak listesindeki kaynak kimliği ve SHA-256 eşleşmesini doğrular; kopuk bağlantıyı işaretler.
export function auditFindingEvidenceLinks(
  evidence: readonly EvidenceRef[],
  availableSources: readonly { sourceId: string; sha256: string }[],
) {
  const byId = new Map(availableSources.map(s => [s.sourceId, s.sha256]));
  const matched: EvidenceRef[] = [];
  const broken: Array<{ ref: EvidenceRef; reason: "missing-source" | "sha-mismatch" }> = [];
  for (const ref of evidence) {
    const actualSha = byId.get(ref.sourceId);
    if (!actualSha) {
      broken.push({ ref, reason: "missing-source" });
    } else if (actualSha !== ref.sha256) {
      broken.push({ ref, reason: "sha-mismatch" });
    } else {
      matched.push(ref);
    }
  }
  return {
    allValid: broken.length === 0 && matched.length > 0,
    matched,
    broken,
  };
}

// 0048/161-180: Bir rapordaki bulgu ve metriklerden gerçek kaynak kapsama özetini hesaplar.
export function summarizeReportEvidenceCoverage(
  findings: readonly { id: string; evidence: readonly EvidenceRef[] }[],
  sourceIds: readonly string[],
) {
  const referenced = new Set<string>();
  let ungroundedFindings = 0;
  for (const f of findings) {
    if (f.evidence.length === 0) ungroundedFindings += 1;
    for (const ev of f.evidence) referenced.add(ev.sourceId);
  }
  const usedSources = sourceIds.filter(id => referenced.has(id));
  const unusedSources = sourceIds.filter(id => !referenced.has(id));
  return {
    totalSources: sourceIds.length,
    usedSources,
    unusedSources,
    ungroundedFindings,
    coveragePct: sourceIds.length > 0 ? Number(((usedSources.length / sourceIds.length) * 100).toFixed(2)) : null,
  };
}

// 0048/181-200: Aynı adlı iki kaynakta benzersiz kullanıcı etiketi üretir.
export function disambiguateSourceLabels(sources: readonly { sourceId: string; fileName: string; sheet?: string }[]) {
  const counts = new Map<string, number>();
  for (const s of sources) {
    counts.set(s.fileName, (counts.get(s.fileName) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return sources.map(s => {
    const total = counts.get(s.fileName) ?? 1;
    const sheetPart = s.sheet ? ` · ${s.sheet}` : "";
    if (total === 1) return { sourceId: s.sourceId, displayLabel: `${s.fileName}${sheetPart}` };
    const nextIdx = (seen.get(s.fileName) ?? 0) + 1;
    seen.set(s.fileName, nextIdx);
    return { sourceId: s.sourceId, displayLabel: `${s.fileName} (#${nextIdx})${sheetPart}` };
  });
}
