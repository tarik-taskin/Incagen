// TASK-0041/141-150, 0042/051-060, 0043/041-060: Düzeltme çalışma alanı (geri al/yeniden uygula/CSV kopyası), kanal özeti ve Excel biçim inceleyici.
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { createCorrectionWorkspace, type CellPatch } from "../files/correction-workspace";
import { computeChannelPerformance } from "../files/channel-performance";
import { inspectExcelFormattedCell } from "../files/header-matrix-and-formats";
import { Button } from "../../components/ui/button";

interface Wave6ToolsControlProps {
  table: AnalysisTable;
}

// Yerel düzeltme geri alma/yeniden uygulama, kanal performans örneği ve Excel biçim ayrımını tek açılır bölümde sunar.
export function Wave6ToolsControl({ table }: Wave6ToolsControlProps) {
  useLocale();
  const [patches, setPatches] = useState<CellPatch[]>([]);
  const [undone, setUndone] = useState<CellPatch[]>([]);
  const [rawInput, setRawInput] = useState("0.25");
  const [fmtInput, setFmtInput] = useState("0%");

  const rows = (table.sampleRows ?? []).map(row => row.values);
  if (rows.length === 0 || table.columns.length === 0) return null;

  const ws = createCorrectionWorkspace(rows);
  for (const p of patches) ws.applyPatch(p);

  const channelDemo = computeChannelPerformance(
    [{ day: "2026-01-01", channel: "Web", uniqueVisits: 0, sessions: 10, clicks: 5, spend: 100 }],
    [{ orderId: "O1", day: "2026-01-01", channel: "Web", revenue: 200 }],
  );
  const cellPreview = inspectExcelFormattedCell(Number(rawInput), fmtInput);

  // Örnek ilk satır için düzeltme kaydı ekler.
  function applySampleFix() {
    const first = rows[0]?.[0];
    setPatches(curr => [
      ...curr,
      { id: `fix-${curr.length + 1}`, row: 0, col: 0, originalValue: first, nextValue: String(first ?? "").trim() },
    ]);
    setUndone([]);
  }

  // Son düzeltmeyi geri alır.
  function handleUndo() {
    if (patches.length === 0) return;
    const last = patches[patches.length - 1];
    setPatches(patches.slice(0, -1));
    setUndone([...undone, last]);
  }

  // Geri alınan son düzeltmeyi yeniden uygular.
  function handleRedo() {
    if (undone.length === 0) return;
    const last = undone[undone.length - 1];
    setUndone(undone.slice(0, -1));
    setPatches([...patches, last]);
  }

  // Değiştirilmiş satırların yerel CSV kopyasını indirir.
  function handleExport() {
    const csv = ws.exportCsvCopy(table.columns);
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "duzeltilmis-ornek.csv");
  }

  return (
    <details className="mt-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Düzeltme alanı ve biçim kontrolü")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={applySampleFix}>
            {t("Boşlukları kırp (örnek)")}
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" disabled={patches.length === 0} onClick={handleUndo}>
            {t("Geri al")}
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" disabled={undone.length === 0} onClick={handleRedo}>
            {t("Yeniden uygula")}
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={handleExport}>
            {t("CSV kopyası indir")}
          </Button>
          <span>{t("Değişen hücre")}: {ws.getChangedCellCount()}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
          <label className="inline-flex items-center gap-1">
            <span>{t("Ham değer")}</span>
            <input aria-label={t("Ham değer")} type="number" step="any" className="w-16 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground tabular-nums" value={rawInput} onChange={e => setRawInput(e.target.value)} />
          </label>
          <label className="inline-flex items-center gap-1">
            <span>{t("Excel biçimi")}</span>
            <input aria-label={t("Excel biçimi")} type="text" className="w-20 rounded-md border border-border bg-background px-1 py-0.5 text-[11px] text-foreground" value={fmtInput} onChange={e => setFmtInput(e.target.value)} />
          </label>
          <span>{t("Görünen")}: {cellPreview.displayValue}</span>
          <span>{t("Tıklama maliyeti")}: {channelDemo.rows[0]?.costPerClick ?? "—"}</span>
        </div>
      </div>
    </details>
  );
}
