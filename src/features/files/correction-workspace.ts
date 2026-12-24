// TASK-0041/141-150: Yerel düzeltme çalışma alanı (kabul/ret, geri al/yeniden uygula yığını, değişen hücre sayımı ve CSV kopyası).
export interface CellPatch {
  id: string;
  row: number;
  col: number;
  originalValue: unknown;
  nextValue: unknown;
  ruleId?: string;
}

export function createCorrectionWorkspace(initialRows: readonly (readonly unknown[])[]) {
  const baseRows = initialRows.map(row => [...row]);
  const appliedStack: CellPatch[] = [];
  const undoneStack: CellPatch[] = [];
  const rejectedIds = new Set<string>();

  function applyPatch(patch: CellPatch): boolean {
    if (rejectedIds.has(patch.id)) return false;
    appliedStack.push(patch);
    undoneStack.length = 0;
    return true;
  }

  function rejectPatch(patchId: string): void {
    rejectedIds.add(patchId);
  }

  function undo(): CellPatch | null {
    const last = appliedStack.pop();
    if (!last) return null;
    undoneStack.push(last);
    return last;
  }

  function redo(): CellPatch | null {
    const next = undoneStack.pop();
    if (!next) return null;
    appliedStack.push(next);
    return next;
  }

  function getRows(): unknown[][] {
    const rows = baseRows.map(row => [...row]);
    for (const patch of appliedStack) {
      if (rows[patch.row]) rows[patch.row][patch.col] = patch.nextValue;
    }
    return rows;
  }

  function getChangedCellCount(): number {
    const keys = new Set(appliedStack.map(p => `${p.row}:${p.col}`));
    return keys.size;
  }

  function exportCsvCopy(headers: readonly string[]): string {
    const escape = (val: unknown) => {
      const s = val === null || val === undefined ? "" : String(val);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, "\"\"")}"` : s;
    };
    return [headers.map(escape).join(","), ...getRows().map(row => row.map(escape).join(","))].join("\n");
  }

  return { applyPatch, rejectPatch, undo, redo, getRows, getChangedCellCount, exportCsvCopy, isRejected: (id: string) => rejectedIds.has(id) };
}
