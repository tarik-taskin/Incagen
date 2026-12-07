// Yerel OCR kaynaklı özet denemesi yalnızca yerel emülatör geliştirme modunda açılır; bulut/üretim paketine girmez.
export const localOcrSummaryEnabled =
  import.meta.env.VITE_FIREBASE_MODE !== "cloud"
  && import.meta.env.VITE_LOCAL_OCR_SUMMARY_ENABLED === "true";
