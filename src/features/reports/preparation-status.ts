import type { PreparationFailure, Report, ReportSource } from "../../../functions/src/contracts";

export type SourceReadingKind = "image" | "no-text" | "partial" | "readable";

export interface FailureGuidance {
  code: NonNullable<PreparationFailure["code"]>;
  label: string;
  actionHint: string;
}

export const TABULAR_PREPARATION_HINTS = [
  "CSV ayıracı virgül veya noktalı virgül değilse dosyayı UTF-8 CSV olarak yeniden kaydedin.",
  "XLSX dosyasında verilerin bulunduğu çalışma sayfasının boş veya yalnızca not içermediğinden emin olun.",
  "Tablo analizinde en az bir sayısal ölçüm sütunu ve açıklayıcı satır başlığı bulunmalıdır.",
] as const;

// Sunucunun bildirdiği hazırlık hata kodunu kullanıcı eylemine dönüştürür.
export function getFailureGuidance(failure: Pick<PreparationFailure, "code" | "reason">): FailureGuidance {
  const code = failure.code ?? (
    /sınır|boyut|limit|aşamaz|aşıyor/i.test(failure.reason) ? "limit-exceeded"
      : /metin katmanı|metin bulunamadı|boş|empty/i.test(failure.reason) ? "empty-text-layer"
      : /manifest|eşleşmiyor/i.test(failure.reason) ? "manifest-mismatch"
      : /geçici|zaman aşımı|unavailable|tekrar/i.test(failure.reason) ? "transient-error"
      : "corrupt-or-unsupported"
  );
  if (/ayraç|ayırac|ayırıcı|delimiter|virgül|noktalı virgül/i.test(failure.reason)) {
    return {
      code,
      label: "Ayraç uyumsuzluğu",
      actionHint: "CSV sütunları tek sütun gibi okunduysa dosyayı virgül veya noktalı virgül ayıracıyla UTF-8 olarak kaydedin.",
    };
  }
  if (/çalışma sayfası|sayfa bulunamadı|sheet|sekme/i.test(failure.reason)) {
    return {
      code,
      label: "Çalışma sayfası uygun değil",
      actionHint: "Doğru çalışma sayfasını seçin veya yalnızca boş/not içeren sayfaları çalışma kitabından ayırın.",
    };
  }
  if (/sayısal|ölçüm|numeric/i.test(failure.reason)) {
    return {
      code,
      label: "Ölçüm sütunu eksik",
      actionHint: "Seçili tabloda toplanabilecek en az bir sayısal değer sütunu bulunduğunu doğrulayın.",
    };
  }
  switch (code) {
    case "empty-text-layer":
      return {
        code,
        label: "Metin katmanı yok",
        actionHint: "Taranmış PDF veya boş belge metin katmanı içermiyor; metin katmanlı PDF ya da başka bir belge seçebilirsiniz.",
      };
    case "limit-exceeded":
      return {
        code,
        label: "Sınır dışı",
        actionHint: "Belge boyut veya tablo sınırını aşıyor; kapsamı küçültüp dosyayı yeniden seçin.",
      };
    case "manifest-mismatch":
      return {
        code,
        label: "Dosya eşleşmedi",
        actionHint: "Yüklenen dosya boyutu veya türü başlangıç seçimiyle uyuşmuyor; dosyayı yeniden seçin.",
      };
    case "transient-error":
      return {
        code,
        label: "Geçici hata",
        actionHint: "Geçici okuma hatası oluştu; sağlam dosyalar korunur, yeniden hazırlamayı deneyebilirsiniz.",
      };
    default:
      return {
        code: "corrupt-or-unsupported",
        label: "Okunamadı",
        actionHint: "Belge bozuk veya desteklenmeyen biçimde; sağlam bir dosya ile değiştirip devam edebilirsiniz.",
      };
  }
}

export interface SourceReadingStatus {
  kind: SourceReadingKind;
  label: string;
}

export interface PreparationSummaryCopy {
  description: string;
  warningCount: number;
  allImages: boolean;
  hasTabularSources: boolean;
}

// Kaynak dizisinden güvenli uyarı listesini okur; eski kayıtlardaki eksik alanları korur.
export function getSourceWarnings(source: Pick<ReportSource, "warnings">): string[] {
  return Array.isArray(source.warnings) ? source.warnings.filter(warning => typeof warning === "string" && warning.trim().length > 0) : [];
}

// Kaynak listesinde CSV veya XLSX tablo belgesi bulunup bulunmadığını belirler.
export function hasTabularSources(sources: readonly Pick<ReportSource, "name">[]): boolean {
  return sources.some(source => /\.(csv|xlsx)$/i.test(source.name));
}

// Tek bir hazırlanmış belgenin gerçek okuma durumunu metin katmanı, görsel ve uyarılara göre sınıflandırır.
export function getSourceReadingStatus(source: Partial<ReportSource>): SourceReadingStatus {
  const warnings = getSourceWarnings({ warnings: source.warnings ?? [] });
  const characterCount = typeof source.characterCount === "number" && Number.isFinite(source.characterCount) ? source.characterCount : 0;

  if (source.category === "Görsel") {
    return {
      kind: "image",
      label: "Görsel bilgileri hazır · OCR ve görsel yorum sonraki aşamada",
    };
  }
  if (characterCount <= 0) {
    return {
      kind: "no-text",
      label: "Metin katmanı bulunamadı · OCR gerekli",
    };
  }
  if (warnings.length > 0) {
    return {
      kind: "partial",
      label: "Metin katmanı okundu · Okuma notu var",
    };
  }
  return {
    kind: "readable",
    label: source.category === "Belge" || source.category === "Sunum" ? "Metin katmanı okundu" : "İçerik okundu",
  };
}

// Hazırlık kartının üst açıklamasını kullanıcının gerçekten göreceği kapsam ve erişim durumuna göre seçer.
export function getPreparationSummaryCopy(
  report: Pick<Report, "sources">,
  options: { tabularClosed?: boolean } = {},
): PreparationSummaryCopy {
  const sources = Array.isArray(report.sources) ? report.sources : [];
  const statuses = sources.map(source => getSourceReadingStatus(source));
  const warningCount = sources.reduce((sum, source) => sum + getSourceWarnings(source).length, 0);
  const allImages = sources.length > 0 && statuses.every(status => status.kind === "image");
  const hasImage = statuses.some(status => status.kind === "image");
  const hasNoText = statuses.some(status => status.kind === "no-text");
  const tabularSourcesPresent = hasTabularSources(sources);
  const tabularClosed = Boolean(options.tabularClosed) && tabularSourcesPresent;

  let description: string;
  if (allImages) {
    description = "Dosya bilgileri ve boyutlar hazır. OCR ve görsel yorum henüz etkin değil.";
  } else if (hasNoText || hasImage || warningCount > 0) {
    description = tabularClosed
      ? "Bazı belgelerde okuma notu veya görsel kapsamı var. Tablo AI yorumu şu anda kapalı; her belgenin durumu aşağıda yer alır."
      : "Bazı belgelerde okuma notu veya görsel kapsamı var. Her belgenin okuma durumu aşağıda yer alır.";
  } else if (tabularClosed) {
    description = "Tablo kaynakları hazırlandı. Tablo AI yorumu şu anda kapalı; belge ayrıntıları aşağıda korunur.";
  } else {
    description = "Belgeler doğrulandı ve okundu. Ayrıntılı dosya bilgileri aşağıda korunur.";
  }

  return {
    description,
    warningCount,
    allImages,
    hasTabularSources: tabularSourcesPresent,
  };
}
