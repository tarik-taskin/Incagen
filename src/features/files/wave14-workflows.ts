// TASK-0043/201-260: Proje süreleri, iş teslim performansı, destek kuyruğu SLA, hizmet hedefleri, randevu ve etkinlik kayıtları.

// 0043/201-210: Çakışan kesintileri tekilleştirir, dakika/ondalık saat dönüşümü ve bütçe sapması üretir.
export function computeProjectDurations(input: {
  startMin: number;
  endMin: number;
  breaks: readonly { startMin: number; endMin: number }[];
  budgetHours: number;
}) {
  const clamped = input.breaks
    .map(b => ({ startMin: Math.max(input.startMin, b.startMin), endMin: Math.min(input.endMin, b.endMin) }))
    .filter(b => b.endMin > b.startMin)
    .sort((a, b) => a.startMin - b.startMin);
  const merged: typeof clamped = [];
  for (const b of clamped) {
    const last = merged[merged.length - 1];
    if (last && b.startMin <= last.endMin) last.endMin = Math.max(last.endMin, b.endMin);
    else merged.push({ ...b });
  }
  const breakMinutes = merged.reduce((s, b) => s + (b.endMin - b.startMin), 0);
  const grossMinutes = Math.max(0, input.endMin - input.startMin);
  const netMinutes = Math.max(0, grossMinutes - breakMinutes);
  const decimalHours = Number((netMinutes / 60).toFixed(2));
  return { grossMinutes, breakMinutes, netMinutes, decimalHours, budgetVarianceHours: Number((decimalHours - input.budgetHours).toFixed(2)) };
}

// 0043/211-220: Kapanmamış işi gecikmiş saymaz; ilk ve güncel plana göre sapmayı ayırır.
export function evaluateWorkDeliveries(
  items: readonly { id: string; originalDueDay: number; currentDueDay: number; completedDay: number | null }[],
) {
  let completed = 0;
  let openCount = 0;
  let lateCount = 0;
  const rows = items.map(it => {
    if (it.completedDay === null) {
      openCount += 1;
      return { id: it.id, isOpen: true, late: false, originalVariance: null, currentVariance: null, planShifted: it.currentDueDay !== it.originalDueDay };
    }
    completed += 1;
    const currentVariance = it.completedDay - it.currentDueDay;
    const late = currentVariance > 0;
    if (late) lateCount += 1;
    return { id: it.id, isOpen: false, late, originalVariance: it.completedDay - it.originalDueDay, currentVariance, planShifted: it.currentDueDay !== it.originalDueDay };
  });
  return { rows, completed, openCount, lateCount, completionRate: items.length > 0 ? Number((completed / items.length).toFixed(4)) : 0 };
}

// 0043/221-240: Otomatik bildirimi hariç tutan destek ilk yanıt SLA ve sınır/aşım hesabı.
export function analyzeSupportQueue(
  tickets: readonly { id: string; openedMin: number; firstHumanReplyMin: number | null; targetMin: number; reopened?: boolean; knownPriority?: boolean }[],
) {
  const responseTimes: number[] = [];
  const unansweredIds: string[] = [];
  const unknownPriorityIds: string[] = [];
  let breachedCount = 0;
  let reopenedCount = 0;

  for (const t of tickets) {
    if (t.knownPriority === false) unknownPriorityIds.push(t.id);
    if (t.reopened) reopenedCount += 1;
    if (t.firstHumanReplyMin === null) {
      unansweredIds.push(t.id);
      continue;
    }
    const elapsed = Math.max(0, t.firstHumanReplyMin - t.openedMin);
    responseTimes.push(elapsed);
    if (elapsed > t.targetMin) breachedCount += 1;
  }
  const sorted = [...responseTimes].sort((a, b) => a - b);
  const p90 = sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] : null;
  return { total: tickets.length, answered: responseTimes.length, unansweredIds, unknownPriorityIds, breachedCount, reopenedCount, p90ResponseMin: p90 };
}

// 0043/241-250: Randevu çakışması, son dakika iptali ve doluluk oranı.
export function analyzeAppointments(
  bookings: readonly { id: string; room: string; startMin: number; endMin: number; cancelledLate?: boolean }[],
  availableRoomMinutes: number,
) {
  const active = bookings.filter(b => !b.cancelledLate);
  const lateCancelCount = bookings.length - active.length;
  const bookedMinutes = active.reduce((s, b) => s + Math.max(0, b.endMin - b.startMin), 0);
  const roomConflicts: Array<[string, string]> = [];
  const byRoom = new Map<string, typeof active>();
  for (const b of active) {
    const list = byRoom.get(b.room) ?? [];
    list.push(b);
    byRoom.set(b.room, list);
  }
  for (const list of byRoom.values()) {
    const s = [...list].sort((a, b) => a.startMin - b.startMin);
    for (let i = 1; i < s.length; i += 1) {
      if (s[i].startMin < s[i - 1].endMin) roomConflicts.push([s[i - 1].id, s[i].id]);
    }
  }
  return {
    activeCount: active.length,
    lateCancelCount,
    bookedMinutes,
    utilizationRate: availableRoomMinutes > 0 ? Number((bookedMinutes / availableRoomMinutes).toFixed(4)) : 0,
    roomConflicts,
  };
}

// 0043/251-260: Çoklu okutmayı tek giriş sayar, kayıtsız giriş ve iptal ayrımı yapar.
export function reconcileEventCheckIns(
  registeredIds: readonly string[],
  cancelledIds: readonly string[],
  scans: readonly { attendeeId: string; sessionId: string; capacity?: number }[],
) {
  const regSet = new Set(registeredIds);
  const cancelSet = new Set(cancelledIds);
  const uniqueCheckedIn = new Set<string>();
  const walkIns = new Set<string>();
  const sessionCounts: Record<string, number> = {};
  const sessionSeen = new Set<string>();

  for (const s of scans) {
    if (cancelSet.has(s.attendeeId)) continue;
    uniqueCheckedIn.add(s.attendeeId);
    if (!regSet.has(s.attendeeId)) walkIns.add(s.attendeeId);
    const pair = `${s.sessionId}::${s.attendeeId}`;
    if (!sessionSeen.has(pair)) {
      sessionSeen.add(pair);
      sessionCounts[s.sessionId] = (sessionCounts[s.sessionId] ?? 0) + 1;
    }
  }
  return { uniqueCheckIns: uniqueCheckedIn.size, walkInCount: walkIns.size, sessionCounts };
}
