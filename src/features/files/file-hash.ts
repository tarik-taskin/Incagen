// Dosya içeriğinin SHA-256 özetini tarayıcı Web Crypto API ile küçük harf hex olarak hesaplar.
// İptal sinyali verilirse okuma ve özetleme sınırlarında AbortError fırlatarak eski sonucu atar.
export async function computeFileSha256(file: Blob, options?: { signal?: AbortSignal }): Promise<string> {
  const signal = options?.signal;
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const bytes = await file.arrayBuffer();
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
