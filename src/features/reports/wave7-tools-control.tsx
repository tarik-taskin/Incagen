// TASK-0041/151-160, 0042/061-070, 0043/061-070, D1: Gerçek kullanıcı girdisine bağlı Excel formül denetleyicisi (sabit join/huni sonucu içermez).
import { useState } from "react";
import { t, useLocale } from "../../i18n/runtime";
import { inspectExcelFormulaRecord } from "../files/excel-formula-inspector";

// Kullanıcının girdiği formülü ağ çağrısı yapmadan denetler; harici bağlantı, sabit değer ve eksik önbellek uyarısını gösterir.
export function Wave7ToolsControl() {
  useLocale();
  const [formulaInput, setFormulaInput] = useState("");
  const trimmed = formulaInput.trim();
  const formulaInfo = trimmed
    ? inspectExcelFormulaRecord({ address: "B2", formula: trimmed, cachedResult: null })
    : null;

  return (
    <details className="mt-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <summary className="cursor-pointer font-medium text-foreground">{t("Birleştirme kilidi, huni ve formül denetimi")}</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1">
            <span>{t("Formül")}</span>
            <input
              aria-label={t("Formül")}
              type="text"
              placeholder="=[dosya.xlsx]Sayfa1!A1*1.2"
              className="w-48 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={formulaInput}
              onChange={e => setFormulaInput(e.target.value)}
            />
          </label>
          {formulaInfo ? (
            <>
              {formulaInfo.hasExternalLink && <span className="font-medium text-amber-800 dark:text-amber-200">{t("Harici bağlantı (çağrılmadı)")}</span>}
              {formulaInfo.hasHardcodedConstant && <span>{t("Sabit değer içeriyor")}</span>}
              {formulaInfo.cacheWarning && <span>{t("Önbellek sonucu eksik")}</span>}
            </>
          ) : (
            <span>{t("Gerekli sütunlar bulunamadı")}</span>
          )}
        </div>
      </div>
    </details>
  );
}
