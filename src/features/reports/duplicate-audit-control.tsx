// TASK-0041/101-110: Seçili tablo önizlemesi üzerinde yerel kayıt tekrarı kontrolü ve elenen satır dizini aktarımı.
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { downloadBlob } from "./download-blob";
import { formatEliminatedIndicesCsv, inspectRecordDuplicates } from "../files/record-duplicates";
import { Button } from "../../components/ui/button";

interface DuplicateAuditControlProps {
  table: AnalysisTable;
}

// Kullanıcıya tekil anahtar seçimi, kural aç/kapatma, çakışma/eşitlik uyarısı ve elenen dizin CSV indirmesi sunar.
export function DuplicateAuditControl({ table }: DuplicateAuditControlProps) {
  useLocale();
  const [keyCol, setKeyCol] = useState<number>(0);
  const [amountCol, setAmountCol] = useState<number>(-1);
  const [dateCol, setDateCol] = useState<number>(-1);
  const [enabled, setEnabled] = useState(true);
  const [strategy, setStrategy] = useState<"first" | "last">("first");

  const rows = (table.sampleRows ?? []).map(row => row.values);
  if (rows.length === 0 || table.columns.length === 0) return null;

  const result = inspectRecordDuplicates(rows, {
    keyColumns: [keyCol],
    amountColumn: amountCol >= 0 ? amountCol : null,
    dateColumn: dateCol >= 0 ? dateCol : null,
    keepStrategy: strategy,
    enabled,
  });

  // Elenen satır dizinini ağ veya kota kullanmadan yerel CSV olarak indirir.
  function exportEliminated() {
    const csv = formatEliminatedIndicesCsv(result, table.sampleRows?.[0]?.row ?? 2);
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "elenen-tekrar-satirlari.csv");
  }

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
          {t("Kayıt tekrarı kontrolü")}
        </label>
        <label className="inline-flex items-center gap-1">
          <span>{t("Anahtar sütun")}</span>
          <select
            aria-label={t("Anahtar sütun")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={keyCol}
            disabled={!enabled}
            onChange={e => setKeyCol(Number(e.target.value))}
          >
            {table.columns.map((col, idx) => (
              <option key={`${col}-${idx}`} value={idx}>{col}</option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-1">
          <span>{t("Tutar sütunu")}</span>
          <select
            aria-label={t("Tutar sütunu")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={amountCol}
            disabled={!enabled}
            onChange={e => setAmountCol(Number(e.target.value))}
          >
            <option value={-1}>{t("Yok")}</option>
            {table.columns.map((col, idx) => (
              <option key={`${col}-${idx}`} value={idx}>{col}</option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-1">
          <span>{t("Tarih sütunu")}</span>
          <select
            aria-label={t("Tarih sütunu")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={dateCol}
            disabled={!enabled}
            onChange={e => setDateCol(Number(e.target.value))}
          >
            <option value={-1}>{t("Yok")}</option>
            {table.columns.map((col, idx) => (
              <option key={`${col}-${idx}`} value={idx}>{col}</option>
            ))}
          </select>
        </label>
        <select
          aria-label={t("Tutma kuralı")}
          className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
          value={strategy}
          disabled={!enabled}
          onChange={e => setStrategy(e.target.value as "first" | "last")}
        >
          <option value="first">{t("İlk kayıt")}</option>
          <option value="last">{t("Son kayıt")}</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{t("Tam tekrar")}: {result.exactDuplicateRowCount}</span>
        <span>{t("Yinelenen grup")}: {result.duplicateGroups.length}</span>
        <span>{t("Boş anahtar")}: {result.emptyKeyRowIndices.length}</span>
        {result.sumBefore !== null && (
          <span>{t("Toplam (önce / sonra)")}: {result.sumBefore} / {result.sumAfter}</span>
        )}
        {result.hasAmbiguousTie && (
          <span className="font-medium text-amber-800 dark:text-amber-200">{t("Eşit tarihli çakışmada otomatik kazanan seçilmedi.")}</span>
        )}
        {result.eliminatedRowIndices.length > 0 && (
          <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={exportEliminated}>
            {t("Elenen satır dizinini indir")}
          </Button>
        )}
      </div>
    </div>
  );
}
