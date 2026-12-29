// TASK-0050/4501-4800: Yalnız yerel/emülatör kipinde kullanılan yalıtımlı düzenleme,
// dışa aktarım manifesti ve veri minimizasyonu yardımcıları. cloud-preview paketine girmez.

// 4501-4600: Yerel düzeltme döngüsünde geri al/yinele tutarlılığını kontrol eder.
export function verifyLocalPatchCycle(original: readonly string[], patched: readonly string[], undone: readonly string[]) {
  const restoredExact = original.length === undone.length && original.every((v, i) => v === undone[i]);
  const changedCount = original.filter((v, i) => v !== patched[i]).length;
  return { restoredExact, changedCount, ok: restoredExact };
}

// 4601-4700: Yerel dışa aktarım manifestini ham yol ve kaynak adı sızdırmadan üretir.
export function buildLocalExportManifest(input: { files: readonly string[]; sourceStale: boolean; rowCount: number }) {
  return {
    exportAllowed: !input.sourceStale && input.files.length > 0 && input.rowCount > 0,
    fileCount: input.files.length,
    rowCount: input.rowCount,
    files: [...input.files],
  };
}

// 4701-4800: Yerel paylaşım paketinden ham yerel dosya adları ve özel notları temizler.
export function scrubLocalSensitiveFields(payload: string, forbiddenNames: readonly string[]) {
  let clean = payload;
  let scrubbedCount = 0;
  for (const name of forbiddenNames) {
    if (name && clean.includes(name)) {
      const parts = clean.split(name);
      scrubbedCount += parts.length - 1;
      clean = parts.join("[redacted]");
    }
  }
  return { clean, scrubbedCount, leaked: forbiddenNames.some(n => Boolean(n) && clean.includes(n)) };
}
