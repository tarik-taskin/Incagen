import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { LIMITS } from "../../functions/src/contracts";
import { useAuth } from "../lib/auth-context";
import { getServices } from "../lib/firebase";
import { authOnlyPreview } from "../lib/deployment-mode";

// Backend ile aynı Europe/Istanbul takvim gününü (YYYY-MM-DD) üretir.
export function getIstanbulQuotaDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
}

export interface DailyQuotaState {
  used: number;
  limit: number;
  remaining: number;
  day: string;
  ready: boolean;
}

// Oturumdaki kullanıcının günlük Free analiz kotasını yalnızca kendi Firestore belgesinden canlı izler.
export function useDailyQuota(): DailyQuotaState {
  const { user } = useAuth();
  const [day, setDay] = useState(() => getIstanbulQuotaDay());
  const [snapshot, setSnapshot] = useState<{ key: string; used: number } | null>(null);
  const key = user?.uid ? `${user.uid}/${day}` : "";

  useEffect(() => {
    function refreshDay() {
      const currentDay = getIstanbulQuotaDay();
      setDay(previous => (previous === currentDay ? previous : currentDay));
    }
    const handleVisibility = () => {
      if (document.visibilityState === "visible") refreshDay();
    };
    const timer = setInterval(refreshDay, 60_000);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!user?.uid || authOnlyPreview) return;
    let db: ReturnType<typeof getServices>["db"] | undefined;
    try {
      db = getServices().db;
    } catch {
      return;
    }
    if (!db) return;
    return onSnapshot(
      doc(db, "users", user.uid, "quotas", day),
      docSnap => {
        const raw = docSnap.exists() ? Number(docSnap.data()?.used) : 0;
        const used = Number.isFinite(raw) && raw > 0 ? Math.min(LIMITS.daily, Math.floor(raw)) : 0;
        setSnapshot({ key: `${user.uid}/${day}`, used });
      },
      () => {
        setSnapshot(current => (current?.key === `${user.uid}/${day}` ? null : current));
      },
    );
  }, [user?.uid, day]);

  if (!user?.uid || authOnlyPreview || !snapshot || snapshot.key !== key) {
    return { used: 0, limit: LIMITS.daily, remaining: LIMITS.daily, day, ready: false };
  }
  const used = snapshot.used;
  return {
    used,
    limit: LIMITS.daily,
    remaining: Math.max(0, LIMITS.daily - used),
    day,
    ready: true,
  };
}
