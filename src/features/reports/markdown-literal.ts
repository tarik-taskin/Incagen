// Tek satırlık kod görünümü, özgün metni Markdown veya HTML olarak yorumlatmaz.
export function markdownLiteral(value: string) {
  const line = value.replace(/[\r\n\t\u2028\u2029]+/g, " ").trim();
  if (!line) return "—";
  const ticks = (line.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = "`".repeat(ticks + 1);
  return fence + " " + line + " " + fence;
}
