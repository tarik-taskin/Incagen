import { describe, expect, it } from "vitest";
import {
  alignCartWithPreparationSummary,
  computeFileSizeShares,
  createCartUndoManager,
  deduplicateCartEntries,
  detectDifferentNameSameContent,
  detectSameNameDifferentContent,
  filterEligibleBatchSelection,
  markFittingCandidates,
  reorderCartByKeyboard,
  replaceOversizedWithSmaller,
  type CartEntry,
} from "./upload-cart";

const entry = (id: string, name: string, size: number, sha256 = `sha-${id}`, ext = "csv"): CartEntry => ({
  id,
  name,
  size,
  sha256,
  ext,
});

describe("upload-cart (TASK-0041/011-020)", () => {
  it("011-012: computes size shares and marks fitting candidates within limits", () => {
    const cart = [entry("1", "a.csv", 60), entry("2", "b.csv", 40)];
    const shares = computeFileSizeShares(cart, 200);
    expect(shares[0]).toMatchObject({ shareOfLimit: 0.3, shareOfCart: 0.6 });
    expect(shares[1]).toMatchObject({ shareOfLimit: 0.2, shareOfCart: 0.4 });

    const fit = markFittingCandidates(
      cart,
      [entry("3", "ok.csv", 100), entry("4", "big.csv", 101), entry("5", "bad.csv", -1)],
      { maxFiles: 3, maxTotalBytes: 200 },
    );
    expect(fit.map(item => [item.id, item.fits, item.reason])).toEqual([
      ["3", true, "ok"],
      ["4", false, "size-limit"],
      ["5", false, "invalid-size"],
    ]);
    const full = markFittingCandidates(cart, [entry("6", "c.csv", 1)], { maxFiles: 2, maxTotalBytes: 200 });
    expect(full[0]).toMatchObject({ fits: false, reason: "file-limit" });
  });

  it("013-015: distinguishes same-name different-content, flags different-name identical-content, and deduplicates exact pairs", () => {
    const entries = [
      entry("1", "sales.csv", 100, "hash-a"),
      entry("2", "Sales.csv", 100, "hash-b"),
      entry("3", "sales-copy.csv", 100, "hash-a"),
      entry("4", "sales.csv", 100, "hash-a"),
    ];
    expect(detectSameNameDifferentContent(entries)).toEqual([
      { name: "sales.csv", ids: ["1", "2", "4"], hashes: ["hash-a", "hash-b"] },
    ]);
    expect(detectDifferentNameSameContent(entries)).toEqual([
      { sha256: "hash-a", names: ["sales.csv", "sales-copy.csv"], ids: ["1", "3", "4"] },
    ]);
    const dedup = deduplicateCartEntries(entries);
    expect(dedup.kept.map(i => i.id)).toEqual(["1", "2", "3"]);
    expect(dedup.removed.map(i => i.id)).toEqual(["4"]);
  });

  it("016-017: supports pre-upload remove undo and keyboard reordering", () => {
    const mgr = createCartUndoManager([entry("1", "a.csv", 10), entry("2", "b.csv", 20), entry("3", "c.csv", 30)]);
    expect(mgr.remove("2")?.id).toBe("2");
    expect(mgr.getEntries().map(i => i.id)).toEqual(["1", "3"]);
    expect(mgr.undo()).toBe(true);
    expect(mgr.getEntries().map(i => i.id)).toEqual(["1", "2", "3"]);
    mgr.remove("1");
    mgr.commitUploadStart();
    expect(mgr.canUndo()).toBe(false);
    expect(mgr.undo()).toBe(false);

    const base = [entry("1", "a.csv", 10), entry("2", "b.csv", 20), entry("3", "c.csv", 30)];
    expect(reorderCartByKeyboard(base, 2, "top").map(i => i.id)).toEqual(["3", "1", "2"]);
    expect(reorderCartByKeyboard(base, 0, "down").map(i => i.id)).toEqual(["2", "1", "3"]);
    expect(reorderCartByKeyboard(base, 0, "up").map(i => i.id)).toEqual(["1", "2", "3"]);
    expect(reorderCartByKeyboard(base, 0, "bottom").map(i => i.id)).toEqual(["2", "3", "1"]);
    expect(reorderCartByKeyboard(base, 99, "up").map(i => i.id)).toEqual(["1", "2", "3"]);
  });

  it("018-020: filters batch selection, swaps oversized file with smaller one, and aligns summary order", () => {
    const batch = filterEligibleBatchSelection(
      [
        entry("1", "ok.csv", 40, "h1", "csv"),
        entry("2", "bad.exe", 5, "h2", "exe"),
        entry("3", "huge.xlsx", 70, "h3", "xlsx"),
        entry("4", "fit.xlsx", 50, "h4", "xlsx"),
        entry("5", "extra.csv", 5, "h5", "csv"),
      ],
      { maxFiles: 2, maxTotalBytes: 100 },
      ext => ext === "csv" || ext === "xlsx",
    );
    expect(batch.accepted.map(i => i.id)).toEqual(["1", "4"]);
    expect(batch.rejected.map(r => [r.entry.id, r.reason])).toEqual([
      ["2", "unsupported-type"],
      ["3", "size-limit"],
      ["5", "file-limit"],
    ]);

    const swapped = replaceOversizedWithSmaller([entry("1", "big.csv", 120), entry("2", "b.csv", 30)], "1", entry("1s", "small.csv", 60), 100);
    expect(swapped.ok).toBe(true);
    if (swapped.ok) {
      expect(swapped.savedBytes).toBe(60);
      expect(swapped.entries.map(i => i.id)).toEqual(["1s", "2"]);
    }
    expect(replaceOversizedWithSmaller([entry("1", "big.csv", 120)], "1", entry("1x", "bigger.csv", 120), 200)).toEqual({
      ok: false,
      reason: "not-smaller",
    });

    const aligned = alignCartWithPreparationSummary([entry("1", "a.csv", 10), entry("2", "b.csv", 20)], ["1", "2"]);
    expect(aligned.aligned).toBe(true);
    const drifted = alignCartWithPreparationSummary([entry("1", "a.csv", 10), entry("2", "b.csv", 20)], ["2", "9"]);
    expect(drifted.aligned).toBe(false);
    expect(drifted.missingFromSummary).toEqual(["1"]);
    expect(drifted.extraInSummary).toEqual(["9"]);
  });
});
