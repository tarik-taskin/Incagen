// Dosya içeriğinin SHA-256 özetini tarayıcı Web Crypto API ile küçük harf hex olarak hesaplar.
export async function computeFileSha256(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
