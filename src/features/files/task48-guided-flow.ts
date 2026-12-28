// TASK-0048/001-100: Dosyadan rapora yönlendirmeli akış, kaynak sepeti, reddedilen dosya toplamları,
// sayfa indeksi/sütun harf rozetleri, güvenli geri dönüş, kapsam ön kontrolü ve başlatma özeti yardımcıları.

export interface IntakeItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  accepted: boolean;
  tabularCandidate: boolean;
  rejectionReason?: string;
}

export interface SheetOption {
  originalIndex: number;
  name: string;
  rowCount: number;
}

// 0048/001-020: Kabul edilen ve reddedilen dosyaları numaralandırıp bayt toplamlarını ayrı hesaplar.
export function summarizeIntakeCart(items: readonly IntakeItem[]) {
  const numbered = items.map((item, idx) => ({ ...item, order: idx + 1 }));
  const accepted = numbered.filter(i => i.accepted);
  const rejected = numbered.filter(i => !i.accepted);
  const acceptedBytes = accepted.reduce((sum, i) => sum + Math.max(0, i.sizeBytes), 0);
  const rejectedBytes = rejected.reduce((sum, i) => sum + Math.max(0, i.sizeBytes), 0);
  const tabularCount = accepted.filter(i => i.tabularCandidate).length;
  return {
    numbered,
    accepted,
    rejected,
    acceptedBytes,
    rejectedBytes,
    tabularCount,
    documentOnlyCount: accepted.length - tabularCount,
    totalCount: numbered.length,
  };
}

// 0048/021-030: XLSX sayfa listesini özgün 1-tabanlı sırayı koruyarak sorguya göre süzer.
export function filterWorkbookSheets(sheets: readonly SheetOption[], query: string): SheetOption[] {
  const q = query.trim().toLocaleLowerCase("tr");
  if (!q) return [...sheets];
  return sheets.filter(s => s.name.toLocaleLowerCase("tr").includes(q) || String(s.originalIndex).includes(q));
}

// 0048/031-040: Sıfır tabanlı sütun indeksini A, B, ..., Z, AA biçimine dönüştürür.
export function toColumnLetter(index: number): string {
  if (!Number.isInteger(index) || index < 0) return "";
  let n = index;
  let out = "";
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

// 0048/031-040: Sütun başlıklarını harf rozeti, örnek değerler ve tür tahminiyle profiller.
export function profileColumnsForPrep(
  columns: readonly string[],
  sampleRows: readonly { values: readonly unknown[] }[],
  typeFilter: "all" | "number" | "text" = "all",
) {
  const profiled = columns.map((name, idx) => {
    const nonEmpty = sampleRows
      .map(r => r.values[idx])
      .filter(v => v !== null && v !== undefined && String(v).trim() !== "");
    const numericCount = nonEmpty.filter(v =>
      (typeof v === "number" && Number.isFinite(v)) ||
      (typeof v === "string" && /^-?[\d.,\s]+$/.test(v.trim()) && /\d/.test(v)),
    ).length;
    const kind: "number" | "text" | "empty" = nonEmpty.length === 0 ? "empty" : numericCount === nonEmpty.length ? "number" : "text";
    return {
      index: idx,
      letter: toColumnLetter(idx),
      name,
      kind,
      preview: nonEmpty.slice(0, 2).map(String),
    };
  });
  return typeFilter === "all" ? profiled : profiled.filter(c => c.kind === typeFilter);
}

// 0048/041-060: Adım ilerleyişi ve güvenli geri dönüşte yüklü dosyaları koruyan akış durumu üretir.
export function computeGuidedSteps(input: {
  acceptedCount: number;
  fieldsValid: boolean;
  busy: boolean;
  hasScope: boolean;
  hasReport: boolean;
}) {
  const steps = [
    { key: "files", done: input.acceptedCount > 0 },
    { key: "details", done: input.fieldsValid },
    { key: "scope", done: input.hasScope },
    { key: "report", done: input.hasReport },
  ];
  const currentIndex = input.busy
    ? Math.min(steps.length - 1, Math.max(0, steps.findIndex(s => !s.done)))
    : steps.findIndex(s => !s.done);
  return {
    steps,
    activeKey: currentIndex === -1 ? "report" : steps[currentIndex].key,
    canGoBackSafely: !input.busy && input.acceptedCount > 0,
    completedCount: steps.filter(s => s.done).length,
  };
}

// 0048/061-080: Hatalı kaynak düzeltme akışında değiştirilen kaynak sonrası yeniden doğrulama gereğini belirler.
export function evaluateSourceReplacement(
  previous: { sourceId: string; sha256: string; columns: readonly string[] },
  next: { sourceId: string; sha256: string; columns: readonly string[] },
) {
  const changed = previous.sha256 !== next.sha256;
  const removedColumns = previous.columns.filter(c => !next.columns.includes(c));
  const addedColumns = next.columns.filter(c => !previous.columns.includes(c));
  return {
    changed,
    removedColumns,
    addedColumns,
    requiresScopeRecheck: changed && (removedColumns.length > 0 || addedColumns.length > 0),
    keepPreviousOnFailure: true,
  };
}

// 0048/081-100: Başlatma öncesi son onay özetini (kapsam dışı liste, kotaya ilişkin zaman ve bayt toplamı) üretir.
export function buildPreStartConfirmation(input: {
  items: readonly IntakeItem[];
  quotaUsed: number;
  quotaLimit: number;
  checkedAtIso: string;
}) {
  const cart = summarizeIntakeCart(input.items);
  const quotaRemaining = Math.max(0, input.quotaLimit - input.quotaUsed);
  return {
    canStart: cart.accepted.length > 0 && quotaRemaining > 0,
    acceptedCount: cart.accepted.length,
    acceptedBytes: cart.acceptedBytes,
    excludedFiles: cart.rejected.map(r => ({ fileName: r.fileName, reason: r.rejectionReason ?? "unsupported" })),
    tabularCount: cart.tabularCount,
    documentOnlyCount: cart.documentOnlyCount,
    quotaRemaining,
    checkedAtIso: input.checkedAtIso,
  };
}
