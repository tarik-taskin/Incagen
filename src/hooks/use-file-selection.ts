import { useReducer, useRef } from "react";
import {
  FREE_PLAN_FILE_LIMIT,
  inspectRejectedFileFormats,
  validateFileSelection,
  type FileRejection,
  type PreparedFile,
} from "../features/files/file-rules";

interface FileSelectionState {
  files: PreparedFile[];
  rejections: FileRejection[];
  lastAccepted: PreparedFile[];
}

type FileSelectionAction =
  | { type: "add"; files: File[]; limit: number }
  | { type: "apply-rejection-hints"; hints: Map<string, { formatHint?: "csv" | "tsv"; mismatchHint?: string }> }
  | { type: "remove"; id: string }
  | { type: "clear" }
  | { type: "dismiss-acceptance" }
  | { type: "dismiss-rejections" };

const initialState: FileSelectionState = { files: [], rejections: [], lastAccepted: [] };

// Dosya seçimi durumunu tek noktada ve öngörülebilir eylemlerle günceller.
function fileSelectionReducer(state: FileSelectionState, action: FileSelectionAction): FileSelectionState {
  if (action.type === "add") {
    const { accepted, rejected } = validateFileSelection(state.files, action.files, action.limit);
    return { files: [...state.files, ...accepted], rejections: rejected, lastAccepted: accepted };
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

  if (action.type === "remove") {
    return { ...state, files: state.files.filter(({ id }) => id !== action.id), lastAccepted: [] };
  }

  if (action.type === "dismiss-rejections") {
    return { ...state, rejections: [] };
  }

  if (action.type === "dismiss-acceptance") {
    return { ...state, lastAccepted: [] };
  }

  return initialState;
}

// Dosya ekleme, kaldırma, temizleme ve son doğrulama hatalarını sayfadan bağımsız yönetir.
export function useFileSelectionState(limit = FREE_PLAN_FILE_LIMIT) {
  const [state, dispatch] = useReducer(fileSelectionReducer, initialState);
  const addGeneration = useRef(0);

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
    addFiles,
    removeFile: (id: string) => dispatch({ type: "remove", id }),
    clearFiles: () => dispatch({ type: "clear" }),
    dismissAcceptance: () => dispatch({ type: "dismiss-acceptance" }),
    dismissRejections: () => dispatch({ type: "dismiss-rejections" }),
  };
}
