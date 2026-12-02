// Helpers for turning the server's item history into chart series.
//
// The server stores a step series per member: each point is the member's total
// quantity of the item from that time until the next point. Members with no
// points for an item had none of it while history was being recorded.

export const SHARED_MEMBER = "@SHARED";

export const itemHistoryPeriods = {
  Day: 24 * 3600 * 1000,
  Week: 7 * 24 * 3600 * 1000,
  Month: 30 * 24 * 3600 * 1000,
  Year: 365 * 24 * 3600 * 1000,
  All: Infinity,
};

/**
 * Value of a step series at time t: the last point at or before t, or
 * undefined if the series starts after t.
 */
export function valueAt(points, t) {
  let value;
  for (const point of points) {
    if (point.time > t) break;
    value = point.quantity;
  }
  return value;
}

/**
 * Build one series per member plus a group total.
 *
 * @param {Array<{name: string, history: Array<{time: string, quantity: number}>}>} history
 *   Response of get-item-history.
 * @param {Object<string, number>} currentQuantities Live quantity per member
 *   from the group data, used as the final point so the chart ends at "now".
 *   Members missing from this map (e.g. removed members) get no final point.
 * @param {number} now Timestamp in ms.
 * @returns {{members: Array<{name: string, points: Array<{time: number, quantity: number}>}>,
 *            total: Array<{time: number, quantity: number}>}}
 */
export function buildItemHistorySeries(history, currentQuantities, now) {
  const byName = new Map();
  for (const memberHistory of history || []) {
    const points = memberHistory.history
      .map((p) => ({ time: new Date(p.time).getTime(), quantity: p.quantity }))
      .filter((p) => p.time <= now)
      .sort((a, b) => a.time - b.time);
    byName.set(memberHistory.name, points);
  }

  for (const [name, quantity] of Object.entries(currentQuantities || {})) {
    if (!byName.has(name)) byName.set(name, []);
    const points = byName.get(name);
    const last = points[points.length - 1];
    if (points.length === 0 && !quantity) continue;
    if (!last || last.time < now) {
      points.push({ time: now, quantity });
    }
  }

  const members = [];
  for (const [name, points] of byName.entries()) {
    if (points.length === 0) continue;
    if (points.every((p) => p.quantity === 0)) continue;
    members.push({ name, points });
  }
  members.sort((a, b) => {
    // Group storage last, the rest alphabetical.
    if (a.name === SHARED_MEMBER) return 1;
    if (b.name === SHARED_MEMBER) return -1;
    return a.name.localeCompare(b.name);
  });

  const times = [...new Set(members.flatMap((m) => m.points.map((p) => p.time)))].sort((a, b) => a - b);
  const total = times.map((time) => {
    let quantity = 0;
    for (const member of members) {
      quantity += valueAt(member.points, time) || 0;
    }
    return { time, quantity };
  });

  return { members, total };
}

/**
 * Clip a step series to [start, end]. If the series has a value at `start`
 * it becomes the first point, so the line starts at the left edge.
 */
export function clipSeries(points, start) {
  if (!isFinite(start)) return points.slice();
  const result = [];
  const startValue = valueAt(points, start);
  if (startValue !== undefined) result.push({ time: start, quantity: startValue });
  for (const point of points) {
    if (point.time > start) result.push(point);
  }
  return result;
}

/** First and last value of a clipped series and the change between them. */
export function seriesSummary(points) {
  if (points.length === 0) return { start: 0, end: 0, change: 0 };
  const start = points[0].quantity;
  const end = points[points.length - 1].quantity;
  return { start, end, change: end - start };
}
