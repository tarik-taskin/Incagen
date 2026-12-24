import { useEffect, useReducer, useRef } from "react";
import { computeFileSha256 } from "../features/files/file-hash";
import {
  FREE_PLAN_FILE_LIMIT,
  inspectRejectedFileFormats,
  validateFileSelection,
  type FileRejection,
  type PreparedFile,
} from "../features/files/file-rules";
import {
  detectDifferentNameSameContent,
  reorderCartByKeyboard,
  type CartEntry,
  type CartMoveDirection,
} from "../features/files/upload-cart";

export interface DuplicateContentWarning {
  sha256: string;
  names: string[];
  ids: string[];
}

export interface BatchSelectionSummary {
  accepted: number;
  rejected: number;
}

interface RemovedFileRecord {
  item: PreparedFile;
  index: number;
}

interface FileSelectionState {
  files: PreparedFile[];
  rejections: FileRejection[];
  lastAccepted: PreparedFile[];
  lastRemoved: RemovedFileRecord | null;
  lastBatchSummary: BatchSelectionSummary | null;
  duplicateWarnings: DuplicateContentWarning[];
}

type FileSelectionAction =
  | { type: "add"; files: File[]; limit: number }
  | { type: "apply-rejection-hints"; hints: Map<string, { formatHint?: "csv" | "tsv"; mismatchHint?: string }> }
  | { type: "set-duplicate-warnings"; warnings: DuplicateContentWarning[] }
  | { type: "remove"; id: string }
  | { type: "undo-remove" }
  | { type: "reorder"; fromIndex: number; direction: CartMoveDirection }
  | { type: "clear" }
  | { type: "dismiss-acceptance" }
  | { type: "dismiss-rejections" }
  | { type: "dismiss-batch-summary" };

const initialState: FileSelectionState = {
  files: [],
  rejections: [],
  lastAccepted: [],
  lastRemoved: null,
  lastBatchSummary: null,
  duplicateWarnings: [],
};

// PreparedFile listesini upload-cart yardımcılarının beklediği CartEntry biçimine dönüştürür.
function toCartEntries(files: readonly PreparedFile[], hashById?: ReadonlyMap<string, string>): CartEntry[] {
  return files.map(({ id, file }) => ({
    id,
    name: file.name,
    size: file.size,
    sha256: hashById?.get(id) ?? "",
    ext: file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase() : "",
  }));
}

// Dosya seçimi durumunu tek noktada ve öngörülebilir eylemlerle günceller.
function fileSelectionReducer(state: FileSelectionState, action: FileSelectionAction): FileSelectionState {
  if (action.type === "add") {
    const { accepted, rejected } = validateFileSelection(state.files, action.files, action.limit);
    return {
      ...state,
      files: [...state.files, ...accepted],
      rejections: rejected,
      lastAccepted: accepted,
      lastRemoved: accepted.length > 0 ? null : state.lastRemoved,
      lastBatchSummary: accepted.length > 0 && rejected.length > 0
        ? { accepted: accepted.length, rejected: rejected.length }
        : null,
    };
  }

  if (action.type === "apply-rejection-hints") {
    if (state.rejections.length === 0 || action.hints.size === 0) return state;
    return {
      ...state,
      rejections: state.rejections.map(item => {
        const hint = action.hints.get(item.id);
        return hint ? { ...item, ...hint } : item;
      }),
    };
  }

  if (action.type === "set-duplicate-warnings") {
    return { ...state, duplicateWarnings: action.warnings };
  }

  if (action.type === "remove") {
    const index = state.files.findIndex(({ id }) => id === action.id);
    if (index < 0) return state;
    const item = state.files[index];
    return {
      ...state,
      files: state.files.filter(({ id }) => id !== action.id),
      lastAccepted: [],
      lastRemoved: { item, index },
    };
  }

  if (action.type === "undo-remove") {
    if (!state.lastRemoved) return state;
    if (state.files.some(entry => entry.id === state.lastRemoved!.item.id)) {
      return { ...state, lastRemoved: null };
    }
    const insertAt = Math.min(state.lastRemoved.index, state.files.length);
    const next = [...state.files.slice(0, insertAt), state.lastRemoved.item, ...state.files.slice(insertAt)];
    return { ...state, files: next, lastRemoved: null };
  }

  if (action.type === "reorder") {
    const reordered = reorderCartByKeyboard(toCartEntries(state.files), action.fromIndex, action.direction);
    const byId = new Map(state.files.map(entry => [entry.id, entry]));
    const next = reordered.map(entry => byId.get(entry.id)).filter((item): item is PreparedFile => Boolean(item));
    return { ...state, files: next };
  }

  if (action.type === "dismiss-rejections") {
    return { ...state, rejections: [] };
  }

  if (action.type === "dismiss-batch-summary") {
    return { ...state, lastBatchSummary: null };
  }

  if (action.type === "dismiss-acceptance") {
    return { ...state, lastAccepted: [] };
  }

  return initialState;
}

// Dosya ekleme, kaldırma, geri alma, klavye sıralaması ve aynı içerik uyarılarını sayfadan bağımsız yönetir.
export function useFileSelectionState(limit = FREE_PLAN_FILE_LIMIT) {
  const [state, dispatch] = useReducer(fileSelectionReducer, initialState);
  const addGeneration = useRef(0);

  // Aynı boyuta sahip birden fazla dosya seçildiğinde içerik özetlerini iptal edilebilir biçimde karşılaştırır.
  useEffect(() => {
    const countBySize = new Map<number, number>();
    for (const item of state.files) {
      countBySize.set(item.file.size, (countBySize.get(item.file.size) ?? 0) + 1);
    }
    const candidates = state.files.filter(item => (countBySize.get(item.file.size) ?? 0) > 1);
    if (candidates.length < 2) {
      if (state.duplicateWarnings.length > 0) {
        dispatch({ type: "set-duplicate-warnings", warnings: [] });
      }
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const hashById = new Map<string, string>();
        for (const item of candidates) {
          if (controller.signal.aborted) return;
          const hash = await computeFileSha256(item.file, { signal: controller.signal });
          hashById.set(item.id, hash);
        }
        if (controller.signal.aborted) return;
        const warnings = detectDifferentNameSameContent(toCartEntries(candidates, hashById));
        dispatch({ type: "set-duplicate-warnings", warnings });
      } catch {
        // İptal veya yerel okuma hatası seçim durumunu bozmaz.
      }
    })();
    return () => controller.abort();
  }, [state.files, state.duplicateWarnings.length]);

  // Seçimi senkron doğrular; desteklenmeyen dosyalar için yerel biçim önerisini asenkron ekler.
  function addFiles(files: File[]) {
    addGeneration.current += 1;
    const gen = addGeneration.current;
    const { rejected } = validateFileSelection(state.files, files, limit);
    dispatch({ type: "add", files, limit });
    if (rejected.some(item => item.reason === "Bu dosya türü şu anda desteklenmiyor.")) {
      void inspectRejectedFileFormats(files, rejected).then(hints => {
        if (gen !== addGeneration.current || hints.size === 0) return;
        dispatch({ type: "apply-rejection-hints", hints });
      });
    }
  }

  return {
    ...state,
    canUndoRemoval: state.lastRemoved !== null,
    addFiles,
    removeFile: (id: string) => dispatch({ type: "remove", id }),
    undoRemove: () => dispatch({ type: "undo-remove" }),
    reorderFile: (fromIndex: number, direction: CartMoveDirection) => dispatch({ type: "reorder", fromIndex, direction }),
    clearFiles: () => dispatch({ type: "clear" }),
    dismissAcceptance: () => dispatch({ type: "dismiss-acceptance" }),
    dismissRejections: () => dispatch({ type: "dismiss-rejections" }),
    dismissBatchSummary: () => dispatch({ type: "dismiss-batch-summary" }),
  };
}
