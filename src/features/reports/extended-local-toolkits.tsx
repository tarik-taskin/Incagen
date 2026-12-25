// TASK-0041/221-400, 0042/191-400, 0043/201-400, 0044/001-400, A3: Gerçek tablo verisine ve etkileşimli yerel kontrollere bağlı araç paneli.
import { useMemo, useRef, useState } from "react";
import type { AnalysisTable } from "../../../functions/src/analysis/tabular-contract";
import { t, useLocale } from "../../i18n/runtime";
import { extractPhysicalNumericSeries, findRealDateColumn, findRealNumericColumn } from "../files/strict-table-values";
import { computeConcentration, detectIqrOutliers } from "../files/wave13-analytics";
import { describeResultScope, inspectDateProvenance, summarizeStrictValues } from "../files/task44-provenance";
import {
  calculateTieredCost,
  classifyIdentifierValues,
  computeWeightedUnitPrice,
  escapeSpreadsheetCellSafe,
  flattenTwoLevelHeaders,
} from "../files/task44-domains";
import {
  auditMultiCurrencyAmounts,
  createFilenameAliasMap,
  createReviewDecisionStore,
  createSessionNotesStore,
  createTrialSnapshotStore,
  explainRunDifference,
} from "../files/task44-workspace";

type CategoryKey = "outliers" | "documents" | "formats" | "controls";

interface ExtendedLocalToolkitsProps {
  table: AnalysisTable;
}

// Para birimi sütununu (3 harfli ISO kodu taşıyan metin sütunu) başlıktan veya içerikten gerçek örneklerle bulur.
function findCurrencyColumn(table: AnalysisTable, exclude: Set<number>): number {
  const sampleRows = table.sampleRows ?? [];
  return table.columns.findIndex((col, idx) => {
    if (exclude.has(idx)) return false;
    if (/para|currency|cur|doviz|döviz|birim/i.test(col)) return true;
    const vals = sampleRows.map(r => String(r.values[idx] ?? "").trim()).filter(Boolean);
    return vals.length > 0 && vals.every(v => /^[A-Za-z]{3}$/.test(v));
  });
}

// Her seçeneği gerçek tablo sütunlarına bağlar; sabit örnek sayı veya koşulsuz eksik sütun uyarısı üretmez.
export default function ExtendedLocalToolkits({ table }: ExtendedLocalToolkitsProps) {
  useLocale();
  const [category, setCategory] = useState<CategoryKey>("outliers");
  const [cellDraft, setCellDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [noteMessage, setNoteMessage] = useState("");
  const [aliasDraft, setAliasDraft] = useState("");
  const [aliasMessage, setAliasMessage] = useState("");
  const [tierQtyDraft, setTierQtyDraft] = useState("10");
  const [tierMaxDraft, setTierMaxDraft] = useState("10");
  const [tierPriceDraft, setTierPriceDraft] = useState("2");
  const [snapshotCount, setSnapshotCount] = useState(0);

  const notesRef = useRef(createSessionNotesStore());
  const decisionsRef = useRef(createReviewDecisionStore());
  const aliasRef = useRef(createFilenameAliasMap());
  const trialRef = useRef(createTrialSnapshotStore<{ sourceId: string; rows: number }>({
    sourceId: table.sourceId,
    rows: table.rows,
  }));

  const sampleRows = useMemo(() => table.sampleRows ?? [], [table.sampleRows]);
  const numIdx = findRealNumericColumn(table);
  const secondNumIdx = numIdx >= 0 ? findRealNumericColumn(table, numIdx) : -1;
  const labelIdx = table.columns.findIndex((_, idx) => idx !== numIdx);
  const dateIdx = findRealDateColumn(table);
  const currencyIdx = findCurrencyColumn(table, new Set([numIdx, secondNumIdx, dateIdx].filter(i => i >= 0)));

  const series = numIdx >= 0 ? extractPhysicalNumericSeries(table, numIdx) : null;
  const secondSeries = secondNumIdx >= 0 ? extractPhysicalNumericSeries(table, secondNumIdx) : null;

  const scope = describeResultScope({
    mode: sampleRows.length < table.rows ? "sample" : "full",
    visibleRowCount: sampleRows.length,
    totalTableRows: table.rows,
  });

  const strictSummary = numIdx >= 0
    ? summarizeStrictValues(sampleRows.map(r => r.values[numIdx]))
    : null;
  const dateInfo = inspectDateProvenance(table, "");
  const idColIdx = table.columns.findIndex((_, idx) =>
    idx !== numIdx && sampleRows.some(r => String(r.values[idx] ?? "").trim() !== ""),
  );
  const idProfile = idColIdx >= 0
    ? classifyIdentifierValues(sampleRows.map(r => String(r.values[idColIdx] ?? "")))
    : null;

  const escapeCheck = cellDraft !== "" ? escapeSpreadsheetCellSafe(cellDraft) : null;
  const headerPreview = useMemo(
    () => flattenTwoLevelHeaders(table.columns.map(() => table.sheet || ""), table.columns).slice(0, 3),
    [table.columns, table.sheet],
  );

  const items = (series?.validPoints ?? []).map(p => {
    const rawRow = sampleRows.find(r => r.row === p.row);
    const label = labelIdx >= 0 ? String(rawRow?.values[labelIdx] ?? `R${p.row}`) : `R${p.row}`;
    return { id: `R${p.row}`, label, value: p.value };
  });
  const outliers = detectIqrOutliers(items);
  const concentration = computeConcentration(items, 3);

  // documents sekmesi: gerçek sayısal/para birimi sütunlarıyla ağırlıklı birim fiyat, dönem yarısı farkı ve çoklu para birimi özeti
  const currencyAudit = useMemo(() => {
    if (numIdx < 0 || currencyIdx < 0) return null;
    return auditMultiCurrencyAmounts(
      sampleRows.map(r => ({
        amount: series?.validPoints.find(p => p.row === r.row)?.value ?? null,
        codes: String(r.values[currencyIdx] ?? "").trim()
          ? String(r.values[currencyIdx]).trim().split(/[/,;\s]+/).filter(Boolean)
          : [],
      })),
    );
  }, [currencyIdx, numIdx, sampleRows, series]);

  const weightedResult = useMemo(() => {
    if (!series || !secondSeries || series.validCount === 0 || secondSeries.validCount === 0) return null;
    const byRowSecond = new Map(secondSeries.validPoints.map(p => [p.row, p.value]));
    const lines = series.validPoints
      .filter(p => byRowSecond.has(p.row))
      .map(p => ({ qty: byRowSecond.get(p.row) ?? 0, totalAmount: p.value }));
    return lines.length > 0 ? computeWeightedUnitPrice(lines) : null;
  }, [secondSeries, series]);

  const halfDiff = useMemo(() => {
    if (!series || series.validPoints.length < 2) return null;
    const mid = Math.floor(series.validPoints.length / 2);
    const first = series.validPoints.slice(0, mid).reduce((a, b) => a + b.value, 0);
    const second = series.validPoints.slice(mid).reduce((a, b) => a + b.value, 0);
    const delta = Number((second - first).toFixed(4));
    const unit = currencyIdx >= 0 ? String(sampleRows[0]?.values[currencyIdx] ?? "UNIT") : "UNIT";
    return explainRunDifference({
      baseUnit: unit,
      nextUnit: unit,
      addedRowDelta: 0,
      removedRowDelta: 0,
      valueDelta: delta,
      filterDelta: 0,
      totalDelta: delta,
    });
  }, [currencyIdx, sampleRows, series]);

  const tieredPreview = useMemo(() => {
    const qty = Number(tierQtyDraft);
    const max = Number(tierMaxDraft);
    const price = Number(tierPriceDraft);
    if (!Number.isFinite(qty) || !Number.isFinite(max) || !Number.isFinite(price)) return null;
    return calculateTieredCost(qty, [{ min: 1, max, unitPrice: price, unit: "kg" }]);
  }, [tierMaxDraft, tierPriceDraft, tierQtyDraft]);

  const handleSaveNote = () => {
    const res = notesRef.current.save("ext", `${table.sourceId}:${table.rows}`, noteDraft);
    if (!res.saved) {
      setNoteMessage(t("Gerekli sütunlar bulunamadı"));
      return;
    }
    decisionsRef.current.set("ext", "accept", `${table.rows}`, noteDraft);
    setNoteMessage(`${notesRef.current.list().length} saved`);
    setNoteDraft("");
  };

  const handleAssignAlias = () => {
    const res = aliasRef.current.assign(table.fileName, aliasDraft);
    setAliasMessage(res.ok ? res.alias ?? "" : res.reason ?? "invalid");
  };

  const handleForkTrial = () => {
    const res = trialRef.current.fork(`t-${snapshotCount + 1}`, { rows: table.rows });
    setSnapshotCount(res.snapshotCount);
  };

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <span>{t("Ek araçlar")}</span>
          <select
            aria-label={t("Ek araçlar")}
            className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
            value={category}
            onChange={e => setCategory(e.target.value as CategoryKey)}
          >
            <option value="outliers">{t("Aykırı değer ve yoğunlaşma")}</option>
            <option value="documents">{t("Belge ve kapasite")}</option>
            <option value="formats">{t("Biçim ve güven denetimi")}</option>
            <option value="controls">{t("Kontrol ve bölme")}</option>
          </select>
        </label>
        <span>{t("Ücretli iş")}: 0</span>
        <span>{scope.watermark}</span>
      </div>

      {category === "outliers" && (
        !series || series.validCount === 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{t("Gerekli sütunlar bulunamadı")} (numeric)</span>
            <span>{t("Önizleme")}: {sampleRows.length}/{table.rows}</span>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <span>{t("Önizleme")}: {series.sampleCount}/{series.totalTableRows}</span>
              <span>{t("Satır")}: {series.firstPhysicalRow}–{series.lastPhysicalRow}</span>
              <span>{t("Geçerli")}: {strictSummary?.validCount ?? series.validCount}</span>
              <span>{t("Boş")}: {strictSummary?.emptyCount ?? series.emptyCount}</span>
              {strictSummary && strictSummary.zeroCount > 0 && <span>0: {strictSummary.zeroCount}</span>}
              {strictSummary && strictSummary.booleanCount > 0 && <span>bool: {strictSummary.booleanCount}</span>}
              {outliers.insufficientSample ? (
                <span>{t("Az gözlem (nedensellik değildir)")}</span>
              ) : (
                <span>IQR Out: {outliers.lowOutliers.length + outliers.highOutliers.length}</span>
              )}
              <span>Top3: {concentration.top3SharePct !== null ? `%${concentration.top3SharePct}` : "—"}</span>
              <span>80%: {concentration.groupsTo80 ?? "—"}</span>
            </div>
            {series.isPartialSample && (
              <p className="text-[11px] text-amber-800 dark:text-amber-200">
                {t("Önizleme kapsamıdır; tam tablo toplamı değildir")}
              </p>
            )}
          </div>
        )
      )}

      {category === "documents" && (
        !series || series.validCount === 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{t("Gerekli sütunlar bulunamadı")} (numeric)</span>
            <span>{t("Önizleme")}: {sampleRows.length}/{table.rows}</span>
          </div>
        ) : (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{t("Satır")}: {series.firstPhysicalRow}–{series.lastPhysicalRow}</span>
            <span>{table.columns[numIdx]}: {series.validPoints.reduce((a, b) => a + b.value, 0).toFixed(2)}</span>
            {weightedResult && weightedResult.weightedUnitPrice !== null && (
              <span>WAvg: {weightedResult.weightedUnitPrice}</span>
            )}
            {halfDiff && !halfDiff.stoppedForUnitChange && (
              <span>ΔH1→H2: {halfDiff.explained}</span>
            )}
            {currencyAudit && (
              <span>{Object.entries(currencyAudit.totalsByCode).map(([k, v]) => `${k}:${v}`).join(" · ") || "—"}</span>
            )}
          </div>
        )
      )}

      {category === "formats" && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>{dateInfo.hasRealDateColumn ? `${dateInfo.minDate}–${dateInfo.maxDate}` : t("Tarih sütunu yok")}</span>
            <span>Headers: {headerPreview.join(" | ") || "—"}</span>
            {idProfile && idProfile.leadingZeroMergeRisk && (
              <span className="font-medium text-amber-800 dark:text-amber-200">001≠1</span>
            )}
            {idProfile && idProfile.excludeFromAutoSum && (
              <span>ID-guard: {idProfile.distinctRaw}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label={t("Formül")}
              placeholder="=1+1"
              className="w-32 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={cellDraft}
              onChange={e => setCellDraft(e.target.value)}
            />
            {escapeCheck && (
              <span>{escapeCheck.protected ? "ESCAPED" : "RAW"}: {escapeCheck.cell}</span>
            )}
          </div>
        </div>
      )}

      {category === "controls" && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="Note"
              placeholder="Note"
              className="w-32 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={noteDraft}
              onChange={e => setNoteDraft(e.target.value)}
            />
            <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleSaveNote}>
              Save
            </button>
            {noteMessage && <span>Note: {noteMessage}</span>}
            <input
              type="text"
              aria-label="Alias"
              placeholder="Alias"
              className="w-28 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={aliasDraft}
              onChange={e => setAliasDraft(e.target.value)}
            />
            <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleAssignAlias}>
              Set
            </button>
            {aliasMessage && <span>Alias: {aliasMessage}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              aria-label="Qty"
              className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={tierQtyDraft}
              onChange={e => setTierQtyDraft(e.target.value)}
            />
            <input
              type="number"
              aria-label="Tier max"
              className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={tierMaxDraft}
              onChange={e => setTierMaxDraft(e.target.value)}
            />
            <input
              type="number"
              aria-label="Unit price"
              className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground"
              value={tierPriceDraft}
              onChange={e => setTierPriceDraft(e.target.value)}
            />
            {tieredPreview && (
              <span>
                {tieredPreview.stopped
                  ? `${tieredPreview.reason} (missing: ${tieredPreview.uncoveredUnits})`
                  : `Total: ${tieredPreview.total}`}
              </span>
            )}
            <button type="button" className="rounded border border-border px-1.5 py-0.5 text-foreground" onClick={handleForkTrial}>
              Snapshot ({snapshotCount})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
