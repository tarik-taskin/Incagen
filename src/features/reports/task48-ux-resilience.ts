// TASK-0048/301-400: Erişilebilirlik, RTL yönü, çevrimdışı durum dayanıklılığı,
// başlangıç paket bütçesi denetimi ve odak dönüş yardımcıları.

export const STARTUP_JS_GZIP_LIMIT_BYTES = 409_600;
export const STARTUP_JS_GZIP_TARGET_BYTES = 390_000;

// 0048/301-325: Dil koduna göre belge yönü (LTR/RTL) ve ok yönü dönüşümünü sağlar.
export function resolveLocaleDirection(locale: string): "ltr" | "rtl" {
  return locale.toLowerCase().startsWith("ar") ? "rtl" : "ltr";
}

// 0048/326-350: Çevrimdışı/geçici ağ hatasında veri kaybı olmadan güvenli yeniden deneme kararını verir.
export function classifyResilienceAction(input: { online: boolean; statusCode?: number; hasLocalDraft: boolean }) {
  if (!input.online) {
    return {
      retryable: true,
      preserveDraft: input.hasLocalDraft,
      mode: "offline-hold" as const,
    };
  }
  if (input.statusCode === 429 || (input.statusCode !== undefined && input.statusCode >= 500)) {
    return {
      retryable: true,
      preserveDraft: input.hasLocalDraft,
      mode: "transient-backoff" as const,
    };
  }
  if (input.statusCode === 401 || input.statusCode === 403) {
    return {
      retryable: false,
      preserveDraft: input.hasLocalDraft,
      mode: "reauth-required" as const,
    };
  }
  return {
    retryable: false,
    preserveDraft: input.hasLocalDraft,
    mode: "terminal-error" as const,
  };
}

// 0048/351-375: Başlangıç JS gzip boyutunun 400 KiB sınırına uyumunu ve kalan payı ölçer.
export function evaluateStartupBundleBudget(gzipBytes: number, limitBytes = STARTUP_JS_GZIP_LIMIT_BYTES) {
  const remainingBytes = limitBytes - gzipBytes;
  return {
    gzipBytes,
    limitBytes,
    withinLimit: gzipBytes <= limitBytes,
    withinTarget: gzipBytes <= STARTUP_JS_GZIP_TARGET_BYTES,
    remainingBytes,
    utilizationPct: Number(((gzipBytes / limitBytes) * 100).toFixed(2)),
  };
}

// 0048/376-400: Modal veya çekmece kapanışında odak geri dönüş hedefini güvenli biçimde seçer.
export function pickFocusReturnTarget<T extends { isConnected: boolean; disabled?: boolean }>(
  trigger: T | null,
  fallback: T | null,
): T | null {
  if (trigger && trigger.isConnected && !trigger.disabled) return trigger;
  if (fallback && fallback.isConnected && !fallback.disabled) return fallback;
  return null;
}
