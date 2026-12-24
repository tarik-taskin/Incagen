// TASK-0043/081-100: Kayıt sınırı simülasyonu ve okuma kararı kayıp incelemesi.
export interface RecordLimitSimulation {
  totalDataRows: number;
  nonDataRowCount: number;
  limit: number;
  fitsWithoutTruncation: boolean;
  excludedRowCount: number;
  excludedRatio: number;
  firstAddress: string;
  lastAddress: string;
  silentlyTruncated: false;
}

// 081-090: Başlık/veri dışı satır değişiminde kalan kayıt sayısını ve sessiz kırpılma olmadığını doğrular.
export function simulateRecordLimit(options: {
  totalRawRows: number;
  headerRows: number;
  nonDataRows: number;
  limit: number;
  startRowOffset?: number;
}): RecordLimitSimulation {
  const offset = options.startRowOffset ?? 1;
  const totalDataRows = Math.max(0, options.totalRawRows - options.headerRows - options.nonDataRows);
  const fitsWithoutTruncation = totalDataRows <= options.limit;
  const kept = Math.min(totalDataRows, options.limit);
  const excludedRowCount = Math.max(0, totalDataRows - options.limit);
  const firstRowNum = offset + options.headerRows;
  const lastRowNum = firstRowNum + Math.max(0, kept - 1);
  return {
    totalDataRows,
    nonDataRowCount: options.nonDataRows,
    limit: options.limit,
    fitsWithoutTruncation,
    excludedRowCount,
    excludedRatio: totalDataRows > 0 ? Number((excludedRowCount / totalDataRows).toFixed(4)) : 0,
    firstAddress: totalDataRows > 0 ? `R${firstRowNum}` : "",
    lastAddress: kept > 0 ? `R${lastRowNum}` : "",
    silentlyTruncated: false,
  };
}

export interface ReadingDecisionLossSummary {
  affectedCells: number;
  leadingZeroLosses: number;
  precisionLosses: number;
  distinctBefore: number;
  distinctAfter: number;
  distinctnessLost: boolean;
  requiresExplicitApproval: boolean;
}

// 091-100: Dönüşümün baştaki sıfır, kesir ve benzersizlik kaybına yol açıp açmadığını bellekte ölçer.
export function inspectReadingDecisionLoss(
  beforeValues: readonly string[],
  afterValues: readonly string[],
): ReadingDecisionLossSummary {
  let affectedCells = 0;
  let leadingZeroLosses = 0;
  let precisionLosses = 0;
  const len = Math.min(beforeValues.length, afterValues.length);
  for (let i = 0; i < len; i += 1) {
    const b = beforeValues[i];
    const a = afterValues[i];
    if (b === a) continue;
    affectedCells += 1;
    if (/^0\d+/.test(b) && !/^0\d+/.test(a)) leadingZeroLosses += 1;
    const bFrac = b.includes(".") ? b.split(".")[1].length : 0;
    const aFrac = a.includes(".") ? a.split(".")[1].length : 0;
    if (aFrac < bFrac) precisionLosses += 1;
  }
  const distinctBefore = new Set(beforeValues).size;
  const distinctAfter = new Set(afterValues).size;
  const distinctnessLost = distinctAfter < distinctBefore;
  return {
    affectedCells,
    leadingZeroLosses,
    precisionLosses,
    distinctBefore,
    distinctAfter,
    distinctnessLost,
    requiresExplicitApproval: leadingZeroLosses > 0 || precisionLosses > 0 || distinctnessLost,
  };
}
