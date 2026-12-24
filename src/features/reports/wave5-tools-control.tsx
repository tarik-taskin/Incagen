// TASK-0041/131-140, 0042/031-050, 0043/021-040: Kural kontrolü, çok dilli başlık eşleme ve sabit genişlikli satır inceleyici.
import { useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { getLocale, t, useLocale } from "../../i18n/runtime";
import { evaluateValidationRules } from "../files/rule-checks";
import { mapSalesHeader } from "../files/multilingual-headers";
import { inspectFixedWidthLine } from "../files/fixed-width-parser";

interface Wave5ToolsControlProps {
  table: AnalysisTable;
}

// Seçili tablo önizlemesinde başlık eşleme, alt sınır kural kontrolü ve sabit genişlikli metin ölçümünü yerelde gösterir.
export function Wave5ToolsControl({ table }: Wave5ToolsControlProps) {
  useLocale();
  const [ruleCol, setRuleCol] = useState(0);
  const [minBound, setMinBound] = useState("0");
  const [ruleEnabled, setRuleEnabled] = useState(true);
  const [fixedLine, setFixedLine] = useState("Şeker  00125");

  const rows = (table.sampleRows ?? []).map(row => row.values);
  if (rows.length === 0 || table.columns.length === 0) return null;

  const colIdx = Math.min(ruleCol, table.columns.length - 1);
  const ruleEval = evaluateValidationRules(rows, [
    { id: "min-bound", kind: "min", column: colIdx, value: Number(minBound) || 0, enabled: ruleEnabled },
  ]);
  const mappedHeaders = table.columns.slice(0, 6).map(col => mapSalesHeader(col, { locale: getLocale() }));
  const lineInfo = inspectFixedWidthLine(fixedLine);

  return (
    <details className="mt-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Kural kontrolü ve başlık eşleme")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <input type="checkbox" checked={ruleEnabled} onChange={e => setRuleEnabled(e.target.checked)} />
            {t("Alt sınır kuralı")}
          </label>
          <select
            aria-label={t("Kural sütunu")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={colIdx}
            disabled={!ruleEnabled}
            onChange={e => setRuleCol(Number(e.target.value))}
          >
            {table.columns.map((col, idx) => (
              <option key={`${col}-${idx}`} value={idx}>{col}</option>
            ))}
          </select>
          <input
            aria-label={t("Alt sınır değeri")}
            type="number"
            className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground tabular-nums"
            value={minBound}
            disabled={!ruleEnabled}
            onChange={e => setMinBound(e.target.value)}
          />
          <span>{t("İhlal sayısı")}: {ruleEval.uniqueAffectedRowCount}</span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {mappedHeaders.map(item => (
            <span key={item.original}>
              <bdi dir="auto" className="font-medium text-foreground">{item.original}</bdi> → {item.canonicalField ?? t("Özel")}
              {item.unit ? ` (${item.unit})` : ""}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
          <label className="inline-flex items-center gap-1">
            <span>{t("Sabit genişlikli satır")}</span>
            <input
              aria-label={t("Sabit genişlikli satır")}
              type="text"
              className="w-36 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={fixedLine}
              onChange={e => setFixedLine(e.target.value)}
            />
          </label>
          <span>{t("Karakter / bayt")}: {lineInfo.charLength} / {lineInfo.byteLength}</span>
        </div>
      </div>
    </details>
  );
}
