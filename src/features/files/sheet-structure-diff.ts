// TASK-0043/071-080: İki sayfa arasındaki başlık/sütun/tip/gizlilik yapı farkı (hücre içeriği içermez).
export interface SheetSchemaSnapshot {
  name: string;
  headerDepth: number;
  columns: Array<{ name: string; type: string; hidden?: boolean; scale?: string }>;
}

export interface SheetStructureDiff {
  headerDepthChanged: boolean;
  headerDepthDelta: number;
  reorderedColumns: string[];
  movedCount: number;
  addedColumns: string[];
  removedColumns: string[];
  typeChanges: Array<{ name: string; from: string; to: string }>;
  newlyHiddenColumns: string[];
  scaleChanges: Array<{ name: string; from: string; to: string }>;
  compatibleForSharedSelection: boolean;
  containsCellValues: false;
}

// 071-080: Taşınan başlıkları kayıptan ayırır ve hücre içeriği olmadan yapı farkı raporu üretir.
export function compareSheetStructures(prev: SheetSchemaSnapshot, next: SheetSchemaSnapshot): SheetStructureDiff {
  const prevIdx = new Map(prev.columns.map((c, i) => [c.name, { col: c, idx: i }]));
  const nextIdx = new Map(next.columns.map((c, i) => [c.name, { col: c, idx: i }]));

  const reorderedColumns: string[] = [];
  const addedColumns: string[] = [];
  const removedColumns: string[] = [];
  const typeChanges: Array<{ name: string; from: string; to: string }> = [];
  const newlyHiddenColumns: string[] = [];
  const scaleChanges: Array<{ name: string; from: string; to: string }> = [];

  for (const [name, p] of prevIdx.entries()) {
    const n = nextIdx.get(name);
    if (!n) {
      removedColumns.push(name);
      continue;
    }
    if (p.idx !== n.idx) reorderedColumns.push(name);
    if (p.col.type !== n.col.type) typeChanges.push({ name, from: p.col.type, to: n.col.type });
    if (!p.col.hidden && n.col.hidden) newlyHiddenColumns.push(name);
    if ((p.col.scale ?? "") !== (n.col.scale ?? "")) {
      scaleChanges.push({ name, from: p.col.scale ?? "1", to: n.col.scale ?? "1" });
    }
  }
  for (const name of nextIdx.keys()) {
    if (!prevIdx.has(name)) addedColumns.push(name);
  }

  return {
    headerDepthChanged: prev.headerDepth !== next.headerDepth,
    headerDepthDelta: next.headerDepth - prev.headerDepth,
    reorderedColumns,
    movedCount: reorderedColumns.length,
    addedColumns,
    removedColumns,
    typeChanges,
    newlyHiddenColumns,
    scaleChanges,
    compatibleForSharedSelection: addedColumns.length === 0 && removedColumns.length === 0 && typeChanges.length === 0,
    containsCellValues: false,
  };
}
