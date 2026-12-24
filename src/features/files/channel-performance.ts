// TASK-0042/051-060: Gün ve kanal performans analizi (tekil ziyaret vs oturum, takipsiz sipariş, sıfır ziyaret koruması, çift atama bayrağı).
export interface ChannelTrafficRow {
  day: string;
  channel: string;
  uniqueVisits: number;
  sessions: number;
  clicks: number;
  spend: number;
}

export interface ChannelOrderRow {
  orderId: string;
  day: string;
  channel: string | null;
  revenue: number;
}

export interface ChannelPerformanceEntry {
  day: string;
  channel: string;
  uniqueVisits: number;
  sessions: number;
  orders: number;
  revenue: number;
  spend: number;
  conversionRateByVisits: number | null;
  conversionRateBySessions: number | null;
  costPerClick: number | null;
  costPerOrder: number | null;
  hasSpend: boolean;
}

const round4 = (n: number) => Number(n.toFixed(4));
const round2 = (n: number) => Number(n.toFixed(2));

// 051-060: Ziyaret ve siparişleri gün+kanal bazında bağlar; takipsiz ve çift atanmış siparişleri ayırır.
export function computeChannelPerformance(
  traffic: readonly ChannelTrafficRow[],
  orders: readonly ChannelOrderRow[],
) {
  const trafficMap = new Map<string, ChannelTrafficRow>();
  for (const row of traffic) {
    trafficMap.set(`${row.day}::${row.channel}`, row);
  }

  const orderCountById = new Map<string, number>();
  for (const o of orders) orderCountById.set(o.orderId, (orderCountById.get(o.orderId) ?? 0) + 1);
  const doubleAttributedOrderIds = Array.from(orderCountById.entries()).filter(([, c]) => c > 1).map(([id]) => id);

  const unattributedOrders: ChannelOrderRow[] = [];
  const ordersByKey = new Map<string, { count: number; revenue: number }>();

  for (const o of orders) {
    if (!o.channel || !o.channel.trim()) {
      unattributedOrders.push(o);
      continue;
    }
    const key = `${o.day}::${o.channel}`;
    const entry = ordersByKey.get(key) ?? { count: 0, revenue: 0 };
    entry.count += 1;
    entry.revenue += o.revenue;
    ordersByKey.set(key, entry);
  }

  const allKeys = new Set([...trafficMap.keys(), ...ordersByKey.keys()]);
  const rows: ChannelPerformanceEntry[] = Array.from(allKeys).map(key => {
    const [day, channel] = key.split("::");
    const tr = trafficMap.get(key);
    const ord = ordersByKey.get(key) ?? { count: 0, revenue: 0 };
    const uniqueVisits = tr?.uniqueVisits ?? 0;
    const sessions = tr?.sessions ?? 0;
    const clicks = tr?.clicks ?? 0;
    const spend = tr?.spend ?? 0;
    return {
      day,
      channel,
      uniqueVisits,
      sessions,
      orders: ord.count,
      revenue: round2(ord.revenue),
      spend: round2(spend),
      conversionRateByVisits: uniqueVisits > 0 ? round4(ord.count / uniqueVisits) : null,
      conversionRateBySessions: sessions > 0 ? round4(ord.count / sessions) : null,
      costPerClick: clicks > 0 && spend > 0 ? round2(spend / clicks) : null,
      costPerOrder: ord.count > 0 && spend > 0 ? round2(spend / ord.count) : null,
      hasSpend: spend > 0,
    };
  });

  return { rows, unattributedOrders, doubleAttributedOrderIds };
}
