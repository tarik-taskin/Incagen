import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, orderBy, query } from "firebase/firestore";
import type { Analysis } from "../../functions/src/contracts";
import { useAuth } from "../lib/auth-context";
import { getServices } from "../lib/firebase";
import { userError } from "../lib/errors";
import { authOnlyPreview } from "../lib/deployment-mode";

// Kullanıcının geçmişini canlı ve yalnız kendi koleksiyonu üzerinden izler; kapanan aboneliğin geç callback'ini yoksayar.
export function useAnalyses() {
  const { user } = useAuth();
  const [state, setState] = useState<{ uid: string; rows: Analysis[]; error: string }>({ uid: "", rows: [], error: "" });
  useEffect(() => {
    if (!user || authOnlyPreview) return;
    let active = true;
    const q = query(collection(getServices().db, "users", user.uid, "analyses"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, snap => {
      if (!active) return;
      setState({ uid: user.uid, rows: snap.docs.map(d => ({ ...d.data(), id: d.id }) as Analysis), error: "" });
    }, e => {
      if (!active) return;
      setState({ uid: user.uid, rows: [], error: userError(e) });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user]);
  if (authOnlyPreview) return { uid: user?.uid ?? "", rows: [], error: "Bu önizlemede analiz geçmişi henüz etkin değil.", loading: false };
  const matched = Boolean(user?.uid) && state.uid === user?.uid;
  return { uid: user?.uid ?? "", rows: matched ? state.rows : [], error: matched ? state.error : "", loading: !matched };
}

// Sonuç değiştiğinde önceki raporu göstermeden yeni belgenin yüklenmesini bekler ve kapanan callback'i engeller.
export function useAnalysis(id: string) {
  const { user } = useAuth();
  const [state, setState] = useState<{ key: string; analysis: Analysis | null; error: string }>({ key: "", analysis: null, error: "" });
  const key = user?.uid + "/" + id;
  useEffect(() => {
    if (!user || !id || authOnlyPreview) return;
    let active = true;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      queueMicrotask(() => {
        if (active) setState({ key, analysis: null, error: "Geçersiz analiz adresi." });
      });
      return () => { active = false; };
    }
    const unsubscribe = onSnapshot(doc(getServices().db, "users", user.uid, "analyses", id),
      snap => {
        if (!active) return;
        setState({ key, analysis: snap.exists() ? { ...snap.data(), id: snap.id } as Analysis : null, error: "" });
      },
      e => {
        if (!active) return;
        setState({ key, analysis: null, error: userError(e) });
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user, id, key]);
  if (authOnlyPreview) return { key, analysis: null, error: "Bu önizlemede kayıtlı analizler henüz açılmaz.", loading: false };
  const matched = Boolean(user?.uid) && state.key === key;
  return { key, analysis: matched ? state.analysis : null, error: matched ? state.error : "", loading: !matched };
}
