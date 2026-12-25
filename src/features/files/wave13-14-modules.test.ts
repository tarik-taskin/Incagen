import { describe, expect, it } from "vitest";
import {
  buildEvidenceIndex,
  computeConcentration,
  detectIqrOutliers,
  summarizeReadingQueue,
} from "./wave13-analytics";
import {
  buildPdfDocumentIndex,
  checkTableContinuation,
  evaluateCapacityPlan,
  linkPageFootnotes,
} from "./wave13-documents";
import {
  analyzeAppointments,
  analyzeSupportQueue,
  computeProjectDurations,
  evaluateWorkDeliveries,
  reconcileEventCheckIns,
} from "./wave14-workflows";

describe("Wave 13-14 modules (0041/221-260, 0042/191-230, 0043/201-260)", () => {
  it("0041/221-260: handles IQR outliers safely, Pareto 80% concentration, reading queue, and evidence index", () => {
    expect(detectIqrOutliers([{ id: "1", value: 10 }]).insufficientSample).toBe(true);
    expect(detectIqrOutliers([1, 2, 3, 4].map((_, i) => ({ id: `${i}`, value: 5 }))).zeroSpread).toBe(true);
    const out = detectIqrOutliers([
      { id: "a", value: 10 },
      { id: "b", value: 11 },
      { id: "c", value: 12 },
      { id: "d", value: 13 },
      { id: "e", value: 100 },
    ]);
    expect(out.highOutliers).toEqual(["e"]);
    expect(out.originalTotal).toBe(146);
    expect(out.excludedTotal).toBe(46);

    const conc = computeConcentration([{ label: "A", value: 85 }, { label: "B", value: 10 }, { label: "C", value: 5 }], 2);
    expect(conc.groupsTo80).toBe(1);
    expect(conc.otherRows).toHaveLength(1);
    expect(computeConcentration([{ label: "A", value: -5 }, { label: "B", value: 10 }]).hasNegative).toBe(true);
    // D3 & 0044/071-080: Ham değerden %80 eşiği (79.996% < 80% -> 2 grup; tam %80 -> 1 grup; üstü -> 1 grup).
    expect(computeConcentration([{ label: "A", value: 79996 }, { label: "B", value: 20004 }]).groupsTo80).toBe(2);
    expect(computeConcentration([{ label: "A", value: 80000 }, { label: "B", value: 20000 }]).groupsTo80).toBe(1);
    expect(computeConcentration([{ label: "A", value: 80001 }, { label: "B", value: 19999 }]).groupsTo80).toBe(1);

    const q = summarizeReadingQueue([
      { id: "f1", reviewed: true, evidenceOpened: true, requiredEvidenceCount: 1, attachedEvidenceCount: 1 },
      { id: "f2", reviewed: false, evidenceOpened: false, requiredEvidenceCount: 2, attachedEvidenceCount: 1 },
    ]);
    expect(q).toMatchObject({ firstUnreadId: "f2", remainingCount: 1, missingEvidenceIds: ["f2"] });

    const idx = buildEvidenceIndex([
      { sourceId: "s1", fileName: "a.pdf", page: 2, kind: "pdf", findingId: "f1", reachable: true },
      { sourceId: "s2", fileName: "a.pdf", page: 1, kind: "ocr", reachable: false },
    ]);
    expect(idx.ordered[0].sourceId).toBe("s2");
    expect(idx.unreferencedSources).toEqual(["s2"]);
    expect(idx.unreachableCount).toBe(1);
  });

  it("0042/191-230: evaluates capacity overlaps, PDF index, table continuation, and scoped footnotes", () => {
    const cap = evaluateCapacityPlan(100, [
      { jobId: "j1", machine: "M1", startMin: 0, endMin: 70 },
      { jobId: "j2", machine: "M1", startMin: 50, endMin: 110 },
      { jobId: "j3", machine: "M1", startMin: 0, endMin: 30, holiday: true },
    ]);
    expect(cap).toMatchObject({ plannedMinutes: 130, overloadMinutes: 30, overlappingPairs: [["j1", "j2"]], mutatesSavedPlan: false });

    const pdfIdx = buildPdfDocumentIndex([
      { title: "Giriş", depth: 1, filePage: 1, printedLabel: "ii" },
      { title: "Özet", depth: 1, filePage: 3, printedLabel: "1" },
      { title: "Özet", depth: 2, filePage: 5, printedLabel: "3" },
    ]);
    expect(pdfIdx.entries[0].isRomanFrontMatter).toBe(true);
    expect(pdfIdx.entries[2].key).toBe("Özet#2");

    const cont = checkTableContinuation(
      { headers: ["Ürün", "Tutar"], units: ["", "TRY"], rows: [["A", "10"]] },
      { headers: ["Ürün", "Tutar"], units: ["", "TRY"], rows: [["Ürün", "Tutar"], ["Ara Toplam", "10"], ["B", "20"]] },
    );
    expect(cont).toMatchObject({ canMerge: true, addedRowCount: 1, subtotalRowsExcluded: 1 });

    const fn = linkPageFootnotes(
      [{ page: 1, symbol: "*", cellRef: "B2" }, { page: 2, symbol: "*", cellRef: "C3" }],
      [{ page: 1, symbol: "*", text: "KDV hariç", isScaleNote: true }, { page: 3, symbol: "1", text: "Boş not" }],
    );
    expect(fn.links).toHaveLength(1);
    expect(fn.missingExplanation).toHaveLength(1);
    expect(fn.orphanNotes).toHaveLength(1);
  });

  it("0043/201-260: covers project duration, work delivery, support SLA, appointments, and event check-ins", () => {
    const dur = computeProjectDurations({
      startMin: 0,
      endMin: 180,
      breaks: [{ startMin: 30, endMin: 60 }, { startMin: 45, endMin: 75 }],
      budgetHours: 2,
    });
    expect(dur).toMatchObject({ breakMinutes: 45, netMinutes: 135, decimalHours: 2.25, budgetVarianceHours: 0.25 });

    const del = evaluateWorkDeliveries([
      { id: "w1", originalDueDay: 5, currentDueDay: 7, completedDay: 6 },
      { id: "w2", originalDueDay: 5, currentDueDay: 5, completedDay: null },
    ]);
    expect(del).toMatchObject({ completed: 1, openCount: 1, lateCount: 0 });
    expect(del.rows[0]).toMatchObject({ originalVariance: 1, currentVariance: -1, planShifted: true });

    const sup = analyzeSupportQueue([
      { id: "t1", openedMin: 0, firstHumanReplyMin: 20, targetMin: 20 },
      { id: "t2", openedMin: 0, firstHumanReplyMin: 45, targetMin: 30, reopened: true },
      { id: "t3", openedMin: 0, firstHumanReplyMin: null, targetMin: 30, knownPriority: false },
    ]);
    expect(sup).toMatchObject({ answered: 2, breachedCount: 1, reopenedCount: 1, unansweredIds: ["t3"], unknownPriorityIds: ["t3"] });

    const appt = analyzeAppointments(
      [
        { id: "b1", room: "R1", startMin: 0, endMin: 60 },
        { id: "b2", room: "R1", startMin: 30, endMin: 90 },
        { id: "b3", room: "R1", startMin: 90, endMin: 120, cancelledLate: true },
      ],
      240,
    );
    expect(appt).toMatchObject({ activeCount: 2, lateCancelCount: 1, utilizationRate: 0.5, roomConflicts: [["b1", "b2"]] });

    const evt = reconcileEventCheckIns(
      ["u1", "u2"],
      ["u2"],
      [
        { attendeeId: "u1", sessionId: "s1" },
        { attendeeId: "u1", sessionId: "s1" },
        { attendeeId: "u2", sessionId: "s1" },
        { attendeeId: "u3", sessionId: "s1" },
      ],
    );
    expect(evt).toMatchObject({ uniqueCheckIns: 2, walkInCount: 1, sessionCounts: { s1: 2 } });
  });
});
