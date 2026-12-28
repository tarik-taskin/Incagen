// TASK-0048/201-300: Geçmiş filtre sayımı, hızlı durum görünümü, yeniden açma durum koruması,
// hesap izolasyonu anahtarlama ve saklama süresi kalan gün hesaplamaları.

export interface HistoryItemLite {
  id: string;
  ownerUid: string;
  title: string;
  status: "completed" | "active" | "failed" | "uploading";
  createdAt: number;
  betaExpiresAt?: number | null;
}

// 0048/201-220: Etkin filtre sayısını ve hızlı durum yongalarının adetlerini hesaplar.
export function summarizeHistoryQuickFilters(
  items: readonly HistoryItemLite[],
  filters: { query?: string; status?: string; period?: string; sort?: string },
) {
  const activeFilterCount =
    Number(Boolean(filters.query?.trim())) +
    Number(Boolean(filters.status && filters.status !== "all")) +
    Number(Boolean(filters.period && filters.period !== "all")) +
    Number(Boolean(filters.sort && filters.sort !== "newest"));
  return {
    activeFilterCount,
    counts: {
      all: items.length,
      completed: items.filter(i => i.status === "completed").length,
      active: items.filter(i => i.status === "active" || i.status === "uploading").length,
      failed: items.filter(i => i.status === "failed").length,
    },
  };
}

// 0048/221-250: Başka hesaba ait kayıtları kesinlikle dışlayan hesap izolasyon filtresi.
export function scopeRecordsToOwner(items: readonly HistoryItemLite[], activeUid: string | null) {
  if (!activeUid || activeUid.trim() === "") return [];
  return items.filter(item => item.ownerUid === activeUid);
}

// 0048/251-275: Geçmişten yeniden açma bağlantısında filtre durumunu URL güvenli biçimde korur.
export function buildReopenSearchQuery(filters: { query?: string; status?: string; period?: string; sort?: string }) {
  const params = new URLSearchParams();
  if (filters.query?.trim()) params.set("q", filters.query.trim());
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.period && filters.period !== "all") params.set("period", filters.period);
  if (filters.sort && filters.sort !== "newest") params.set("sort", filters.sort);
  const str = params.toString();
  return str ? `?${str}` : "";
}

// 0048/276-300: Etiketli beta kaydının saklama bitişine kalan tam gün sayısını ve uyarı durumunu verir.
export function evaluateRetentionCountdown(betaExpiresAt: number | null | undefined, nowMs: number) {
  if (betaExpiresAt === null || betaExpiresAt === undefined || !Number.isFinite(betaExpiresAt)) {
    return { tracked: false, daysLeft: null, expiringSoon: false, expired: false };
  }
  const diffMs = betaExpiresAt - nowMs;
  if (diffMs <= 0) return { tracked: true, daysLeft: 0, expiringSoon: true, expired: true };
  const daysLeft = Math.ceil(diffMs / 86_400_000);
  return { tracked: true, daysLeft, expiringSoon: daysLeft <= 7, expired: false };
}
