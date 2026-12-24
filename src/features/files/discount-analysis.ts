// TASK-0042/011-020: İndirim analizi (liste vs net fiyat, fiş indirimi oransal dağıtımı ve kuruş kalıntısı).
export interface DiscountLineInput {
  id: string;
  quantity: number;
  listUnitPrice: number;
  lineDiscountRate?: number; // 0..1 (örn. 0.10 = %10)
  lineDiscountAmount?: number;
  isReturn?: boolean;
}

export interface DiscountLineResult {
  id: string;
  grossAmount: number;
  lineDiscount: number;
  allocatedReceiptDiscount: number;
  totalDiscount: number;
  netAmount: number;
}

export interface DiscountAnalysisResult {
  grossTotal: number;
  lineDiscountTotal: number;
  receiptDiscountTotal: number;
  netTotal: number;
  averageBasketUndiscounted: number;
  averageBasketDiscounted: number;
  lines: DiscountLineResult[];
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// 011-020: Satır ve fiş indirimlerini çift düşmeden ve kuruş kalıntısını deterministik dağıtarak hesaplar.
export function computeDiscountAnalysis(
  lines: readonly DiscountLineInput[],
  receiptDiscount = 0,
  basketCount = 1,
): DiscountAnalysisResult {
  const safeBaskets = basketCount > 0 ? basketCount : 1;
  const prelim = lines.map(line => {
    const sign = line.isReturn ? -1 : 1;
    const gross = round2(sign * line.quantity * line.listUnitPrice);
    const hasExplicitAmount = typeof line.lineDiscountAmount === "number" && Number.isFinite(line.lineDiscountAmount);
    const lineDiscount = hasExplicitAmount
      ? round2(sign * Math.abs(line.lineDiscountAmount!))
      : round2(gross * (line.lineDiscountRate ?? 0));
    const afterLine = round2(gross - lineDiscount);
    return { id: line.id, gross, lineDiscount, afterLine, eligible: !line.isReturn && afterLine > 0 };
  });

  const weightTotal = prelim.reduce((sum, item) => (item.eligible ? sum + item.afterLine : sum), 0);
  const receiptTotalCents = Math.round(Math.max(0, receiptDiscount) * 100);
  let remainingCents = receiptTotalCents;

  const eligibleIndices = prelim.map((item, idx) => (item.eligible ? idx : -1)).filter(idx => idx >= 0);
  const allocatedCents = new Array<number>(prelim.length).fill(0);

  if (weightTotal > 0 && receiptTotalCents > 0 && eligibleIndices.length > 0) {
    eligibleIndices.forEach((idx, pos) => {
      if (pos === eligibleIndices.length - 1) {
        allocatedCents[idx] = remainingCents;
      } else {
        const share = Math.floor((receiptTotalCents * prelim[idx].afterLine) / weightTotal);
        allocatedCents[idx] = share;
        remainingCents -= share;
      }
    });
  }

  const results: DiscountLineResult[] = prelim.map((item, idx) => {
    const allocatedReceiptDiscount = round2(allocatedCents[idx] / 100);
    const totalDiscount = round2(item.lineDiscount + allocatedReceiptDiscount);
    const netAmount = round2(item.gross - totalDiscount);
    return {
      id: item.id,
      grossAmount: item.gross,
      lineDiscount: item.lineDiscount,
      allocatedReceiptDiscount,
      totalDiscount,
      netAmount,
    };
  });

  const grossTotal = round2(results.reduce((s, l) => s + l.grossAmount, 0));
  const lineDiscountTotal = round2(results.reduce((s, l) => s + l.lineDiscount, 0));
  const receiptDiscountTotal = round2(results.reduce((s, l) => s + l.allocatedReceiptDiscount, 0));
  const netTotal = round2(results.reduce((s, l) => s + l.netAmount, 0));

  return {
    grossTotal,
    lineDiscountTotal,
    receiptDiscountTotal,
    netTotal,
    averageBasketUndiscounted: round2(grossTotal / safeBaskets),
    averageBasketDiscounted: round2(netTotal / safeBaskets),
    lines: results,
  };
}
