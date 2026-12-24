// TASK-0041/151-160, 0042/061-070, 0043/061-070: Çapraz tablo birleştirme kilidi, dört aşamalı satış hunisi ve Excel formül denetimi.
import { useState } from "react";
import { t, useLocale } from "../../i18n/runtime";
import { inspectCrossTableJoin } from "../files/cross-table-join";
import { computeSalesFunnel } from "../files/sales-funnel";
import { inspectExcelFormulaRecord } from "../files/excel-formula-inspector";

// Yerel olarak çoka-çok birleştirme kilidini, satış hunisi dönüşüm oranını ve formül uyarılarını gösterir.
export function Wave7ToolsControl() {
  useLocale();
  const [formulaInput, setFormulaInput] = useState("=[dis.xlsx]Sayfa1!A1*1.2");

  const joinDemo = inspectCrossTableJoin(["A", "A", "B"], ["A", "A", "C"]);
  const funnelDemo = computeSalesFunnel(
    [
      { entityId: "u1", stage: "Lead", timestampMs: 100 },
      { entityId: "u1", stage: "Demo", timestampMs: 200 },
      { entityId: "u1", stage: "Offer", timestampMs: 300 },
      { entityId: "u1", stage: "Won", timestampMs: 500 },
      { entityId: "u2", stage: "Lead", timestampMs: 100 },
      { entityId: "u2", stage: "Offer", timestampMs: 200 },
    ],
    ["Lead", "Demo", "Offer", "Won"],
  );
  const formulaInfo = inspectExcelFormulaRecord({ address: "B2", formula: formulaInput, cachedResult: null });

  return (
    <details className="mt-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Birleştirme kilidi, huni ve formül denetimi")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span>{t("İlişki türü")}: {joinDemo.cardinality}</span>
          <span>{joinDemo.totalsLocked ? t("Toplam kilitli") : t("Toplam açık")}</span>
          <span>{t("Huni tamamlanma")}: %{Math.round(funnelDemo.endToEndCompletionRate * 100)}</span>
          <span>{t("Atlanan aşama")}: {funnelDemo.skippedStageEntities.length}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border/40 pt-2">
          <label className="inline-flex items-center gap-1">
            <span>{t("Formül")}</span>
            <input
              aria-label={t("Formül")}
              type="text"
              className="w-48 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={formulaInput}
              onChange={e => setFormulaInput(e.target.value)}
            />
          </label>
          {formulaInfo.hasExternalLink && <span className="font-medium text-amber-800 dark:text-amber-200">{t("Harici bağlantı (çağrılmadı)")}</span>}
          {formulaInfo.hasHardcodedConstant && <span>{t("Sabit değer içeriyor")}</span>}
          {formulaInfo.cacheWarning && <span>{t("Önbellek sonucu eksik")}</span>}
        </div>
      </div>
    </details>
  );
}
