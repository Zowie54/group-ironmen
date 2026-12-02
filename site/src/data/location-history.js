// Helpers for the map's location history overlay (trail and heatmap).
//
// The server stores a step series per member: each point is where the member
// stood from that time until the next point. Points are only written when the
// member moves, so a long gap means they stood still or were logged out.
// Coordinates here are the raw game tile (x, y, plane), not the +1 y offset
// the live map markers use.

export const locationHistoryRanges = {
  "1h": 3600 * 1000,
  "6h": 6 * 3600 * 1000,
  "24h": 24 * 3600 * 1000,
  "7d": 7 * 24 * 3600 * 1000,
  "30d": 30 * 24 * 3600 * 1000,
};

// GUESS: a point counts for at most this long in the heatmap. Standing still
// and being logged out look the same in the data, so without a cap the last
// spot before logging out would look like the most visited place.
export const MAX_DWELL_MS = 10 * 60 * 1000;

// Running is about 3.3 tiles a second. Anything much faster between two
// samples is a teleport (or a logout and login somewhere else), so the trail
// is broken there instead of drawing a line across the map.
const MAX_TILES_PER_SECOND = 4;
const TELEPORT_SLACK_TILES = 12;

// Trail colors, in member order. Categorical palette (dark mode steps, since
// they sit on the map), assigned by member order. Groups have at most 5
// members, so every member gets its own hue.
export const TRAIL_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"];

/**
 * @param {Array<{name: string, history: Array<[number, number, number, number]>}>} response
 *   get-location-history response. Each point is [unix seconds, x, y, plane].
 * @returns {Array<{name: string, points: Array<{t: number, x: number, y: number, plane: number}>}>}
 */
export function parseLocationHistory(response) {
  return (response || []).map((member) => ({
    name: member.name,
    points: (member.history || [])
      .map(([seconds, x, y, plane]) => ({ t: seconds * 1000, x, y, plane }))
      .sort((a, b) => a.t - b.t),
  }));
}

/**
 * Keep the points inside [from, to]. The position held at `from` (the last
 * point before it) is kept with its time moved to `from`, so the trail starts
 * where the member actually was.
 */
export function clipPoints(points, from, to) {
  const result = [];
  let before;
  for (const point of points) {
    if (point.t <= from) {
      before = point;
    } else if (point.t <= to) {
      result.push(point);
    }
  }
  if (before) result.unshift({ ...before, t: from });
  return result;
}

function chebyshev(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function isJump(a, b) {
  if (a.plane !== b.plane) return true;
  const seconds = Math.max(0, (b.t - a.t) / 1000);
  return chebyshev(a, b) > seconds * MAX_TILES_PER_SECOND + TELEPORT_SLACK_TILES;
}

/**
 * Split a member's points into continuous trail segments. A new segment starts
 * on a floor change or a teleport. Single points are kept as their own segment
 * so a member who never moved still shows up.
 * @returns {Array<{plane: number, points: Array}>}
 */
export function splitTrail(points) {
  const segments = [];
  let current = null;
  for (let i = 0; i < points.length; ++i) {
    const point = points[i];
    if (!current || isJump(points[i - 1], point)) {
      current = { plane: point.plane, points: [] };
      segments.push(current);
    }
    current.points.push(point);
  }
  return segments;
}

/**
 * How long each point was held, capped at MAX_DWELL_MS. The last point is held
 * until `to`.
 */
export function dwellTimes(points, to) {
  return points.map((point, i) => {
    const end = i + 1 < points.length ? points[i + 1].t : to;
    return Math.min(Math.max(0, end - point.t), MAX_DWELL_MS);
  });
}

/**
 * Sum time spent per cell on one plane, across all given members.
 * @param {Array<{name: string, points: Array}>} series already clipped
 * @param {number} plane raw plane (0-3)
 * @param {number} cellSize cell edge in tiles (1 = one tile)
 * @param {number} to end of the range in ms
 * @returns {{cells: Array<{x: number, y: number, ms: number, members: Object<string, number>}>, max: number}}
 *   x/y are the cell's lowest tile.
 */
export function buildHeatmap(series, plane, cellSize, to) {
  const byKey = new Map();
  for (const { name, points } of series) {
    const dwell = dwellTimes(points, to);
    for (let i = 0; i < points.length; ++i) {
      const point = points[i];
      if (point.plane !== plane || dwell[i] <= 0) continue;
      const x = Math.floor(point.x / cellSize) * cellSize;
      const y = Math.floor(point.y / cellSize) * cellSize;
      const key = `${x},${y}`;
      let cell = byKey.get(key);
      if (!cell) {
        cell = { x, y, ms: 0, members: {} };
        byKey.set(key, cell);
      }
      cell.ms += dwell[i];
      cell.members[name] = (cell.members[name] || 0) + dwell[i];
    }
  }
  const cells = [...byKey.values()];
  const max = cells.reduce((m, c) => Math.max(m, c.ms), 0);
  return { cells, max };
}

/**
 * Time spent inside a box of tiles on one plane, in total and per member.
 * Uses the same capped dwell times as the heatmap, so the total matches the
 * cells inside the box.
 * @param {{minX: number, maxX: number, minY: number, maxY: number}} box inclusive tile bounds
 * @returns {{ms: number, members: Object<string, number>}}
 */
export function timeInArea(series, plane, box, to) {
  let ms = 0;
  const members = {};
  for (const { name, points } of series) {
    const dwell = dwellTimes(points, to);
    for (let i = 0; i < points.length; ++i) {
      const p = points[i];
      if (p.plane !== plane || p.x < box.minX || p.x > box.maxX || p.y < box.minY || p.y > box.maxY) continue;
      ms += dwell[i];
      members[name] = (members[name] || 0) + dwell[i];
    }
  }
  return { ms, members };
}

/** Planes (raw, 0-3) that have any point, with how many points each. */
export function pointsPerPlane(series) {
  const counts = [0, 0, 0, 0];
  for (const { points } of series) {
    for (const point of points) {
      if (counts[point.plane] !== undefined) counts[point.plane]++;
    }
  }
  return counts;
}

/** The point on `plane` nearest to (x, y) within `radius` tiles, or null. */
export function nearestPoint(series, plane, x, y, radius) {
  let best = null;
  let bestDistance = Infinity;
  for (const { name, points } of series) {
    for (const point of points) {
      if (point.plane !== plane) continue;
      const distance = Math.hypot(point.x - x, point.y - y);
      if (distance <= radius && distance < bestDistance) {
        best = { name, point };
        bestDistance = distance;
      }
    }
  }
  return best;
}

/** Bounding box of the points on a plane, or null. */
export function boundsOnPlane(series, plane) {
  let bounds = null;
  for (const { points } of series) {
    for (const p of points) {
      if (p.plane !== plane) continue;
      if (!bounds) bounds = { minX: p.x, maxX: p.x, minY: p.y, maxY: p.y };
      bounds.minX = Math.min(bounds.minX, p.x);
      bounds.maxX = Math.max(bounds.maxX, p.x);
      bounds.minY = Math.min(bounds.minY, p.y);
      bounds.maxY = Math.max(bounds.maxY, p.y);
    }
  }
  return bounds;
}

export function formatDuration(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}
