// TASK-0041/101-110: Yerel kayıt tekrarı incelemesi, bileşik anahtar denetimi ve tekilleştirme özeti.
// Ağ, kota veya Firestore çağrısı yapmaz; özgün satırları değiştirmez.

export interface DuplicateAuditOptions {
  keyColumns: readonly number[];
  amountColumn?: number | null;
  dateColumn?: number | null;
  keepStrategy?: "first" | "last";
  enabled?: boolean;
}

export interface DuplicateGroupConflict {
  key: string;
  rowIndices: number[];
  amounts: Array<number | null>;
  hasAmountConflict: boolean;
  hasDateTie: boolean;
  selectedRowIndex: number | null;
  eliminatedRowIndices: number[];
}

export interface DuplicateAuditResult {
  enabled: boolean;
  totalRows: number;
  exactDuplicateRowCount: number;
  emptyKeyRowIndices: number[];
  duplicateGroups: DuplicateGroupConflict[];
  eliminatedRowIndices: number[];
  sumBefore: number | null;
  sumAfter: number | null;
  hasAmbiguousTie: boolean;
}

// Sayısal hücre değerini güvenli biçimde sayıya çevirir; geçersiz/boş ise null döner.
function parseOptionalNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\s+/g, "");
  if (!trimmed) return null;
  const normalized = trimmed.includes(",") && !trimmed.includes(".") ? trimmed.replace(",", ".") : trimmed;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

// Tarih hücresini karşılaştırılabilir zaman damgasına çevirir; geçersizse null döner.
function parseOptionalDateMs(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  if (!text) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

// Satır listesi üzerinde tam tekrar, tekil/bileşik anahtar çakışması ve toplam farkını hesaplar.
export function inspectRecordDuplicates(
  rows: readonly (readonly unknown[])[],
  options: DuplicateAuditOptions,
): DuplicateAuditResult {
  const enabled = options.enabled !== false;
  const amountCol = typeof options.amountColumn === "number" && options.amountColumn >= 0 ? options.amountColumn : null;
  const dateCol = typeof options.dateColumn === "number" && options.dateColumn >= 0 ? options.dateColumn : null;
  const strategy = options.keepStrategy ?? "first";

  let sumBefore: number | null = amountCol === null ? null : 0;
  if (amountCol !== null) {
    let total = 0;
    for (const row of rows) {
      const val = parseOptionalNumber(row[amountCol]);
      if (val !== null) total += val;
    }
    sumBefore = Number(total.toFixed(6));
  }

  // 101: Birebir aynı satır tekrarlarını say.
  const exactSeen = new Set<string>();
  let exactDuplicateRowCount = 0;
  for (const row of rows) {
    const sig = JSON.stringify(row);
    if (exactSeen.has(sig)) exactDuplicateRowCount += 1;
    else exactSeen.add(sig);
  }

  if (!enabled || options.keyColumns.length === 0) {
    return {
      enabled,
      totalRows: rows.length,
      exactDuplicateRowCount,
      emptyKeyRowIndices: [],
      duplicateGroups: [],
      eliminatedRowIndices: [],
      sumBefore,
      sumAfter: sumBefore,
      hasAmbiguousTie: false,
    };
  }

  // 102-104: Tekil veya bileşik anahtara göre grupla; boş anahtarları ayır.
  const emptyKeyRowIndices: number[] = [];
  const groups = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const parts = options.keyColumns.map(colIdx => {
      const raw = row[colIdx];
      return raw === null || raw === undefined ? "" : String(raw).trim();
    });
    if (parts.some(part => part === "")) {
      emptyKeyRowIndices.push(index);
      return;
    }
    const key = parts.join("␟");
    const list = groups.get(key) ?? [];
    list.push(index);
    groups.set(key, list);
  });

  const duplicateGroups: DuplicateGroupConflict[] = [];
  const eliminatedRowIndices: number[] = [];
  let hasAmbiguousTie = false;

  for (const [key, rowIndices] of groups.entries()) {
    if (rowIndices.length < 2) continue;
    const amounts = rowIndices.map(idx => (amountCol !== null ? parseOptionalNumber(rows[idx]?.[amountCol]) : null));
    const distinctAmounts = new Set(amounts.map(a => (a === null ? "null" : String(a))));
    const hasAmountConflict = amountCol !== null && distinctAmounts.size > 1;

    let selectedRowIndex: number | null = rowIndices[0];
    let hasDateTie = false;

    // 106-107: Tarih sütunu verildiyse ilk/son kaydı tarihten belirle; eşit tarihlerde otomatik kazanan seçme.
    if (dateCol !== null) {
      const dated = rowIndices.map(idx => ({ idx, ms: parseOptionalDateMs(rows[idx]?.[dateCol]) }));
      const validDates = dated.filter(item => item.ms !== null) as Array<{ idx: number; ms: number }>;
      if (validDates.length === rowIndices.length) {
        const targetMs = strategy === "last"
          ? Math.max(...validDates.map(item => item.ms))
          : Math.min(...validDates.map(item => item.ms));
        const winners = validDates.filter(item => item.ms === targetMs);
        if (winners.length > 1) {
          hasDateTie = true;
          hasAmbiguousTie = true;
          selectedRowIndex = null;
        } else {
          selectedRowIndex = winners[0].idx;
        }
      } else {
        hasDateTie = true;
        hasAmbiguousTie = true;
        selectedRowIndex = null;
      }
    } else if (strategy === "last") {
      selectedRowIndex = rowIndices[rowIndices.length - 1];
    }

    const groupEliminated = selectedRowIndex === null
      ? []
      : rowIndices.filter(idx => idx !== selectedRowIndex);
    eliminatedRowIndices.push(...groupEliminated);
    duplicateGroups.push({
      key,
      rowIndices,
      amounts,
      hasAmountConflict,
      hasDateTie,
      selectedRowIndex,
      eliminatedRowIndices: groupEliminated,
    });
  }

  let sumAfter = sumBefore;
  if (amountCol !== null) {
    const eliminatedSet = new Set(eliminatedRowIndices);
    let total = 0;
    rows.forEach((row, idx) => {
      if (eliminatedSet.has(idx)) return;
      const val = parseOptionalNumber(row[amountCol]);
      if (val !== null) total += val;
    });
    sumAfter = Number(total.toFixed(6));
  }

  return {
    enabled,
    totalRows: rows.length,
    exactDuplicateRowCount,
    emptyKeyRowIndices,
    duplicateGroups,
    eliminatedRowIndices: eliminatedRowIndices.sort((a, b) => a - b),
    sumBefore,
    sumAfter,
    hasAmbiguousTie,
  };
}

// 109: Elenen satırların 1 tabanlı fiziksel satır dizinini CSV biçiminde dışa aktarır.
export function formatEliminatedIndicesCsv(result: DuplicateAuditResult, rowOffset = 2): string {
  const lines = ["rowIndex"];
  for (const idx of result.eliminatedRowIndices) {
    lines.push(String(idx + rowOffset));
  }
  return lines.join("\n");
}
