// Helpers for the wealth graphs (Value and Value added).
//
// The server sends every recorded item total for each member over a window
// (get-items-history): what each member held at the start of the window and
// every change after it. Here those totals are priced and turned into a value
// series per member.
//
// Prices are today's prices, applied to every point in time. The server does
// not keep old GE prices, and using one price list means "value added" shows
// what was gained or spent rather than GE price swings.

export const SHARED_MEMBER = "@SHARED";

// Not tradeable on the GE, so the price list has no entry for them, but they
// are worth their face value.
export const FIXED_ITEM_VALUES = {
  995: 1, // Coins
  13204: 1000, // Platinum token
};

/**
 * Turn a flat [id, quantity, id, quantity, ...] array into a Map.
 */
export function pairsToMap(pairs) {
  const result = new Map();
  for (let i = 0; i + 1 < (pairs || []).length; i += 2) {
    if (pairs[i + 1] > 0) result.set(pairs[i], pairs[i + 1]);
  }
  return result;
}

export function valueOfHoldings(quantities, priceOf) {
  let value = 0;
  for (const [itemId, quantity] of quantities) {
    value += quantity * (priceOf(itemId) || 0);
  }
  return value;
}

/**
 * Value of a step series at time t: the last point at or before t, or
 * undefined if the series starts after t.
 */
export function valueAt(points, t) {
  let value;
  for (const point of points) {
    if (point.time > t) break;
    value = point.value;
  }
  return value;
}

/**
 * Build a value series per member plus a group total.
 *
 * A member's series starts at the window start if they had recorded items
 * then, otherwise at their first recorded snapshot. Before that their value is
 * unknown (history wasn't being recorded yet), not zero, so it doesn't show
 * up as a jump in value added.
 *
 * @param {{since: string, members: Array<{name: string, start: number[],
 *   changes: Array<{time: string, items: number[]}>}>}} itemsHistory
 *   Response of get-items-history.
 * @param {(itemId: number) => number} priceOf Price per item.
 * @param {Map<string, Map<number, number>>} currentHoldings Live item totals
 *   per member, used as the last point so the chart ends at "now". Members
 *   missing from it (e.g. removed members) get no final point.
 * @param {number} now Timestamp in ms.
 * @returns {{start: number, members: Array<{name: string, points: Array<{time: number, value: number}>}>,
 *            total: Array<{time: number, value: number}>}}
 */
export function buildValueSeries(itemsHistory, priceOf, currentHoldings, now) {
  const start = Math.min(new Date(itemsHistory?.since ?? now).getTime(), now);
  const byName = new Map();

  for (const member of itemsHistory?.members || []) {
    const quantities = pairsToMap(member.start);
    const points = [];
    let value = valueOfHoldings(quantities, priceOf);
    if (quantities.size > 0) points.push({ time: start, value });

    const changes = [...(member.changes || [])]
      .map((c) => ({ time: new Date(c.time).getTime(), items: c.items }))
      .filter((c) => c.time <= now)
      .sort((a, b) => a.time - b.time);
    for (const change of changes) {
      for (let i = 0; i + 1 < change.items.length; i += 2) {
        const itemId = change.items[i];
        const quantity = change.items[i + 1];
        const price = priceOf(itemId) || 0;
        value += (quantity - (quantities.get(itemId) || 0)) * price;
        if (quantity > 0) quantities.set(itemId, quantity);
        else quantities.delete(itemId);
      }
      const last = points[points.length - 1];
      if (last && last.time === change.time) last.value = value;
      else points.push({ time: change.time, value });
    }
    byName.set(member.name, points);
  }

  for (const [name, holdings] of currentHoldings || new Map()) {
    if (!byName.has(name)) byName.set(name, []);
    const points = byName.get(name);
    const value = valueOfHoldings(holdings, priceOf);
    if (points.length === 0 && value === 0) continue;
    const last = points[points.length - 1];
    if (last && last.time === now) last.value = value;
    else points.push({ time: now, value });
  }

  const members = [];
  for (const [name, points] of byName.entries()) {
    if (points.length === 0) continue;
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
    let value = 0;
    for (const member of members) value += valueAt(member.points, time) || 0;
    return { time, value };
  });

  return { start, members, total };
}

/**
 * Cumulative value added: each member's value minus their first known value,
 * so every line starts at 0. The group total is the sum of the members' added
 * value, so a member whose history starts partway through the period doesn't
 * show up as a jump.
 *
 * @param {Array<{name: string, points: Array<{time: number, value: number}>}>} members
 * @returns {{members: Array<{name: string, points: Array<{time: number, value: number}>}>,
 *            total: Array<{time: number, value: number}>}}
 */
export function cumulativeAddedSeries(members) {
  const added = members.map((m) => {
    const base = m.points.length ? m.points[0].value : 0;
    return { name: m.name, points: m.points.map((p) => ({ time: p.time, value: p.value - base })) };
  });
  const times = [...new Set(added.flatMap((m) => m.points.map((p) => p.time)))].sort((a, b) => a - b);
  const total = times.map((time) => {
    let value = 0;
    for (const member of added) value += valueAt(member.points, time) || 0;
    return { time, value };
  });
  return { members: added, total };
}

/** First and last value of a series, the change between them. */
export function valueSummary(points) {
  if (points.length === 0) return { start: 0, end: 0, change: 0 };
  const start = points[0].value;
  const end = points[points.length - 1].value;
  return { start, end, change: end - start };
}

/** 1.23B, 45.6M, 789k, 999 (signed values keep their sign). */
export function formatGp(value) {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${+(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${+(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${+(value / 1e3).toFixed(1)}k`;
  return Math.round(value).toLocaleString();
}
