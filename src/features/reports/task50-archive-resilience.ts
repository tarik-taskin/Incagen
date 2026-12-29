// TASK-0050/0201-0300, 2901-4500: Geçmişe dönüş, silme sonrası odak, saklama, kota,
// davet kapısı, sekmeler arası durum, bağlantı onarımı, hata çözümü, dil, mobil, erişilebilirlik ve yerel mutabakat.

// 0201-0300: Geçmişten rapora gidip dönülürken filtre ve son açılan kayıt kimliğini kodlar.
export function encodeArchiveRoundTrip(state: {
  lastOpenedId: string;
  query: string;
  status: string;
  scrollY: number;
}): string {
  return JSON.stringify({
    lastOpenedId: state.lastOpenedId,
    query: state.query,
    status: state.status,
    scrollY: Math.max(0, Math.round(state.scrollY)),
  });
}

// 0201-0300: Bozuk depolama kaydında güvenli varsayılan döndürür.
export function decodeArchiveRoundTrip(raw: string | null) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.lastOpenedId !== "string" || !parsed.lastOpenedId) return null;
    return {
      lastOpenedId: parsed.lastOpenedId,
      query: typeof parsed.query === "string" ? parsed.query : "",
      status: typeof parsed.status === "string" ? parsed.status : "all",
      scrollY: typeof parsed.scrollY === "number" && Number.isFinite(parsed.scrollY) ? Math.max(0, parsed.scrollY) : 0,
    };
  } catch {
    return null;
  }
}

// 3101-3200: Satır silindikten sonra odaklanacak en yakın komşu kimliği seçer.
export function pickNeighborAfterDelete(orderedIds: readonly string[], removedId: string): string | null {
  const idx = orderedIds.indexOf(removedId);
  if (idx < 0) return orderedIds[0] ?? null;
  return orderedIds[idx + 1] ?? orderedIds[idx - 1] ?? null;
}

// 3201-3300: Saklama son tarihine göre kayıtları aktif, yakında silinecek veya süresi dolmuş sınıflandırır.
export function classifyRetentionSchedule(expiresAtMs: number | null, nowMs: number) {
  if (expiresAtMs === null) return { bucket: "standard" as const, daysLeft: null };
  const daysLeft = Math.ceil((expiresAtMs - nowMs) / 86_400_000);
  if (daysLeft < 0) return { bucket: "expired" as const, daysLeft: 0 };
  if (daysLeft <= 7) return { bucket: "expiring-soon" as const, daysLeft };
  return { bucket: "scheduled" as const, daysLeft };
}

// 3301-3400: Toplu silmeden önce çalışan işleri ve mükerrer kimlikleri denetler.
export function preflightDeletionBatch(items: readonly { id: string; deleting?: boolean }[]) {
  const uniqueIds = [...new Set(items.map(i => i.id))];
  const blockedIds = items.filter(i => i.deleting).map(i => i.id);
  return {
    allowedIds: uniqueIds.filter(id => !blockedIds.includes(id)),
    blockedIds,
    canProceed: uniqueIds.length > 0 && blockedIds.length === 0,
  };
}

// 3401-3500: Kişisel günlük kullanım kotasını ve kalan hakkı hesaplar.
export function evaluatePersonalQuota(used: number, limit: number) {
  const safeLimit = Math.max(0, limit);
  const safeUsed = Math.max(0, used);
  const remaining = Math.max(0, safeLimit - safeUsed);
  return { used: safeUsed, limit: safeLimit, remaining, exhausted: remaining === 0 };
}

// 3501-3600: Proje geneli günlük kota sınırını değerlendirir.
export function evaluateProjectQuota(projectUsed: number, projectLimit: number) {
  const safeLimit = Math.max(0, projectLimit);
  const safeUsed = Math.max(0, projectUsed);
  const utilizationPct = safeLimit > 0 ? Number(((safeUsed / safeLimit) * 100).toFixed(1)) : 100;
  return { remaining: Math.max(0, safeLimit - safeUsed), utilizationPct, blocked: safeUsed >= safeLimit };
}

// 3601-3700: Davet kapısı durumuna göre yeni analiz başlatma ve mevcut raporu okuma iznini ayırır.
export function evaluateInviteGate(input: { invited: boolean; signedIn: boolean; hasCompletedReport: boolean }) {
  return {
    canStartNewAnalysis: input.signedIn && input.invited,
    canReadExistingReport: input.signedIn && input.hasCompletedReport,
    gateReason: !input.signedIn ? "auth-required" as const : !input.invited ? "invite-required" as const : null,
  };
}

// 3701-3800: Sekmeler arası olaylarda eski revizyonun yeni durumu ezmesini engeller.
export function reconcileCrossTabEvent(currentRev: number, incomingRev: number) {
  if (incomingRev <= currentRev) return { apply: false, nextRev: currentRev };
  return { apply: true, nextRev: incomingRev };
}

// 3801-3900: Geçici ağ kesintilerinde üstel geri çekilme bekleme süresini hesaplar.
export function planReconnectRetry(attempt: number, maxAttempts = 4, baseMs = 1000) {
  if (attempt >= maxAttempts) return { retry: false, delayMs: 0 };
  const delayMs = Math.min(15_000, baseMs * 2 ** Math.max(0, attempt));
  return { retry: true, delayMs };
}

// 3901-4000: Backend hata kodlarını yeniden denenebilirlik ve kullanıcı eylemiyle eşler.
export function resolveActionableError(code: string) {
  switch (code) {
    case "functions/unavailable":
    case "functions/deadline-exceeded":
      return { category: "transient" as const, retryable: true, action: "reload" as const };
    case "functions/permission-denied":
    case "functions/unauthenticated":
      return { category: "access" as const, retryable: false, action: "sign-in" as const };
    case "functions/resource-exhausted":
      return { category: "quota" as const, retryable: false, action: "wait-reset" as const };
    default:
      return { category: "unknown" as const, retryable: false, action: "review" as const };
  }
}

// 4001-4100: Desteklenen 5 dil ve RTL yön kuralını doğrular.
export function validateLocaleSwitch(locale: string) {
  const supported = new Set(["tr", "en", "de", "es", "ar"]);
  const normalized = supported.has(locale) ? locale : "tr";
  return { locale: normalized, dir: normalized === "ar" ? "rtl" as const : "ltr" as const, valid: supported.has(locale) };
}

// 4101-4200: 320/375px mobil ekranlarda taşma ve dokunma hedefi alt sınırını denetler.
export function checkMobileTaskPath(input: { viewportWidth: number; scrollWidth: number; minTargetHeight: number }) {
  return {
    overflowFree: input.scrollWidth <= input.viewportWidth,
    touchTargetOk: input.minTargetHeight >= 32,
    passed: input.scrollWidth <= input.viewportWidth && input.minTargetHeight >= 32,
  };
}

// 4201-4300: WCAG okunabilirlik oranının normal/büyük metin eşiğini denetler.
export function checkReadabilityMetrics(contrastRatio: number, isLargeText = false) {
  const threshold = isLargeText ? 3 : 4.5;
  return { contrastRatio, threshold, passesAA: contrastRatio >= threshold };
}

// 4301-4400: Klavye ok/tab gezinmesinde sınır aşmadan sonraki odak indeksini hesaplar.
export function resolveKeyboardRoute(currentIdx: number, total: number, key: "ArrowDown" | "ArrowUp" | "Home" | "End") {
  if (total <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return total - 1;
  if (key === "ArrowDown") return (currentIdx + 1) % total;
  return (currentIdx - 1 + total) % total;
}

// 4401-4500: Yerel özet toplamıyla alt satır toplamının mutabakatını doğrular.
export function reconcileLocalSummary(reportedTotal: number, rowValues: readonly number[], tolerance = 0.01) {
  const computed = Number(rowValues.reduce((s, v) => s + v, 0).toFixed(4));
  const diff = Number((reportedTotal - computed).toFixed(4));
  return { reportedTotal, computed, diff, reconciled: Math.abs(diff) <= tolerance };
}
