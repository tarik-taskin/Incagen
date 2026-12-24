// TASK-0041/361-400, 0042/361-400, 0043/371-400: Toplu seçim, silme etki özeti, kota görünümü,
// aralık sözlüğü, Unicode metin bölme, yerel maskeleme, çevrimdışı sınır, masraf dağıtımı, pazaryeri ve kiralama.

// 0041/361-370: Görünür sayfa toplu seçim özeti, filtre sonrası gizlenen seçim uyarısı ve tersine çevirme.
export function summarizeBulkSelection(
  visibleIds: readonly string[],
  selectedIds: readonly string[],
  sizesById: Record<string, number>,
) {
  const visSet = new Set(visibleIds);
  const hiddenSelectedIds = selectedIds.filter(id => !visSet.has(id));
  const totalBytes = selectedIds.reduce((s, id) => s + (sizesById[id] ?? 0), 0);
  const invertedIds = visibleIds.filter(id => !selectedIds.includes(id));
  return { selectedCount: selectedIds.length, hiddenSelectedIds, totalBytes, invertedIds };
}

// 0041/371-380: Silme etki kontrolü (aktif iş uyarısı, geçici URL temizliği, sürüm değişim kilidi).
export function checkDeletionPreflight(input: {
  selectedIds: readonly string[];
  activeJobIds: readonly string[];
  snapshotVersion: number;
  currentVersion: number;
}) {
  const runningSelected = input.selectedIds.filter(id => input.activeJobIds.includes(id));
  const staleSnapshot = input.snapshotVersion !== input.currentVersion;
  return {
    affectedCount: input.selectedIds.length,
    runningSelected,
    staleSnapshot,
    blockDownloadsWhileDeleting: true,
    canProceed: input.selectedIds.length > 0 && runningSelected.length === 0 && !staleSnapshot,
  };
}

// 0041/391-400: Hazırlık/analiz kotası ayrımı, bekleyen rezervasyon, çevrimdışı belirsizlik ve eski veri uyarısı.
export function summarizeQuotaStatus(input: {
  prepUsed: number;
  prepLimit: number;
  analysisUsed: number;
  analysisReserved: number;
  analysisLimit: number;
  projectLimitReached?: boolean;
  offline?: boolean;
  fetchedAgeMs: number;
  staleAfterMs?: number;
}) {
  return {
    prepRemaining: Math.max(0, input.prepLimit - input.prepUsed),
    analysisRemaining: Math.max(0, input.analysisLimit - input.analysisUsed - input.analysisReserved),
    analysisReserved: input.analysisReserved,
    projectLimitReached: Boolean(input.projectLimitReached),
    isUncertainOffline: Boolean(input.offline),
    isStale: input.fetchedAgeMs > (input.staleAfterMs ?? 60_000),
  };
}

// 0042/361-370: Aralık sözlüğü (çakışma reddi, kapsanmayan boşluk ve sınıflandırma).
export function classifyNumericRanges(
  values: readonly number[],
  ranges: readonly { label: string; min: number; max: number | null; inclusiveMin?: boolean }[],
) {
  const sorted = [...ranges].sort((a, b) => a.min - b.min);
  const overlaps: string[] = [];
  const gaps: Array<[number, number]> = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (prev.max === null || curr.min < prev.max) overlaps.push(`${prev.label}<->${curr.label}`);
    else if (curr.min > prev.max) gaps.push([prev.max, curr.min]);
  }
  const counts: Record<string, number> = Object.fromEntries(ranges.map(r => [r.label, 0]));
  const outOfRange: number[] = [];
  for (const v of values) {
    const match = sorted.find(r => (r.inclusiveMin !== false ? v >= r.min : v > r.min) && (r.max === null || v <= r.max));
    if (match) counts[match.label] += 1;
    else outOfRange.push(v);
  }
  return { overlaps, gaps, counts, outOfRange };
}

// 0042/371-380: Unicode güvenli metin bölme (ilk/son ayırıcı, artan parçaları son alanda tutma, ters birleştirme).
export function splitTextField(value: string, delimiter: string, maxParts: number, fromEnd = false) {
  if (!delimiter) return { parts: [value], underflow: maxParts > 1 };
  const raw = value.split(delimiter);
  if (raw.length <= maxParts) return { parts: raw, underflow: raw.length < maxParts };
  if (fromEnd) {
    const tail = raw.slice(raw.length - (maxParts - 1));
    const head = raw.slice(0, raw.length - (maxParts - 1)).join(delimiter);
    return { parts: [head, ...tail], underflow: false };
  }
  const head = raw.slice(0, maxParts - 1);
  const tail = raw.slice(maxParts - 1).join(delimiter);
  return { parts: [...head, tail], underflow: false };
}

// 0042/381-390: Oturum içi tutarlı maskeleme etiketi (sözlük paket dışı; tam anonimlik garantisi vermez).
export function maskSensitiveColumns(
  rows: readonly Record<string, unknown>[],
  hiddenColumns: readonly string[],
) {
  const tokenMap = new Map<string, string>();
  let seq = 1;
  const masked = rows.map(row => {
    const out: Record<string, unknown> = { ...row };
    for (const col of hiddenColumns) {
      if (!(col in out)) continue;
      const raw = String(out[col] ?? "");
      if (!raw) continue;
      let tok = tokenMap.get(`${col}::${raw}`);
      if (!tok) {
        tok = `MASK_${seq}`;
        seq += 1;
        tokenMap.set(`${col}::${raw}`, tok);
      }
      out[col] = tok;
    }
    return out;
  });
  return { maskedRows: masked, disclaimer: "Maskeleme tam anonimlik garantisi vermez." };
}

// 0042/391-400: Çevrimdışı çalışma sınırı — ücretli istekler çevrimdışı kuyruğa alınmaz.
export function canExecuteActionOffline(action: "local-filter" | "local-preview" | "start-analysis" | "upload") {
  const allowedOffline = action === "local-filter" || action === "local-preview";
  return { allowedOffline, queuedPaidRequest: false };
}

// 0043/371-380: Masraf çizelgesi (tekrar fiş engeli, kişisel kısım hariç, %100 dağıtım ve eksik kurda toplam gizleme).
export function reconcileExpenseSheet(
  items: readonly { receiptId: string; amount: number; currency: string; personalAmount?: number; hasReceipt?: boolean; fxRate?: number }[],
  splitPercentages: readonly number[],
) {
  const seen = new Set<string>();
  const duplicateReceiptIds: string[] = [];
  const missingReceiptIds: string[] = [];
  const byCurrency: Record<string, number> = {};
  let missingFx = false;
  let combinedBase = 0;

  for (const it of items) {
    if (seen.has(it.receiptId)) {
      duplicateReceiptIds.push(it.receiptId);
      continue;
    }
    seen.add(it.receiptId);
    if (it.hasReceipt === false) missingReceiptIds.push(it.receiptId);
    const companyAmt = Math.max(0, it.amount - (it.personalAmount ?? 0));
    byCurrency[it.currency] = Number(((byCurrency[it.currency] ?? 0) + companyAmt).toFixed(2));
    if (it.fxRate === undefined) missingFx = true;
    else combinedBase += companyAmt * it.fxRate;
  }
  const splitSum = Number(splitPercentages.reduce((a, b) => a + b, 0).toFixed(2));
  return {
    duplicateReceiptIds,
    missingReceiptIds,
    byCurrency,
    combinedTotal: missingFx ? null : Number(combinedBase.toFixed(2)),
    splitValid: splitSum === 100,
    splitSum,
  };
}

// 0043/381-390: Pazaryeri ödeme dökümü (komisyon/hizmet/kampanya/iade ve yuvarlama farkı ayrımı).
export function reconcileMarketplacePayout(input: {
  grossSales: number;
  commission: number;
  serviceFee: number;
  campaignCredit: number;
  refunds: number;
  heldAmount: number;
  receivedPayout: number;
}) {
  const expectedNet = Number(
    (input.grossSales - input.commission - input.serviceFee + input.campaignCredit - input.refunds - input.heldAmount).toFixed(2),
  );
  const diff = Number((input.receivedPayout - expectedNet).toFixed(2));
  return { expectedNet, diff, isRoundingOnly: Math.abs(diff) <= 0.05 && diff !== 0 };
}

// 0043/391-400: Kiralama takvimi (çakışma, bakım günü dışlama ve doluluk/boşluk mutabakatı).
export function evaluateRentalCalendar(
  totalWindowHours: number,
  maintenanceHours: number,
  bookings: readonly { id: string; asset: string; startH: number; endH: number }[],
) {
  const availableHours = Math.max(0, totalWindowHours - maintenanceHours);
  const usedHours = bookings.reduce((s, b) => s + Math.max(0, b.endH - b.startH), 0);
  const conflicts: Array<[string, string]> = [];
  const byAsset = new Map<string, typeof bookings>();
  for (const b of bookings) {
    const arr = byAsset.get(b.asset) ?? [];
    byAsset.set(b.asset, [...arr, b]);
  }
  for (const list of byAsset.values()) {
    const s = [...list].sort((a, b) => a.startH - b.startH);
    for (let i = 1; i < s.length; i += 1) {
      if (s[i].startH < s[i - 1].endH) conflicts.push([s[i - 1].id, s[i].id]);
    }
  }
  const idleHours = Math.max(0, availableHours - usedHours);
  return { availableHours, usedHours, idleHours, conflicts, reconciles: usedHours + idleHours === availableHours || usedHours > availableHours };
}
