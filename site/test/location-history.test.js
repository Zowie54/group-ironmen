import { describe, expect, it } from "vitest";
import {
  MAX_DWELL_MS,
  buildHeatmap,
  clipPoints,
  dwellTimes,
  nearestPoint,
  parseLocationHistory,
  pointsPerPlane,
  splitTrail,
  timeInArea,
} from "../src/data/location-history";

const p = (seconds, x, y, plane = 0) => ({ t: seconds * 1000, x, y, plane });

describe("location history", () => {
  it("parses the compact server format and sorts by time", () => {
    const parsed = parseLocationHistory([
      {
        name: "alice",
        history: [
          [20, 5, 6, 1],
          [10, 1, 2, 0],
        ],
      },
    ]);
    expect(parsed).toEqual([{ name: "alice", points: [p(10, 1, 2, 0), p(20, 5, 6, 1)] }]);
  });

  it("starts the clipped range at the position held when it begins", () => {
    const points = [p(0, 1, 1), p(50, 2, 2), p(150, 3, 3), p(300, 4, 4)];
    expect(clipPoints(points, 100 * 1000, 200 * 1000)).toEqual([p(100, 2, 2), p(150, 3, 3)]);
  });

  it("breaks the trail on teleports and floor changes but not on walking", () => {
    const points = [
      p(0, 3200, 3200),
      p(10, 3230, 3200), // 30 tiles in 10s: running
      p(20, 3230, 3200, 1), // stairs
      p(30, 3230, 3201, 1),
      p(40, 2900, 3400, 1), // teleport
      p(3600, 2950, 3400, 1), // stood still for an hour, then walked 50 tiles
    ];
    const segments = splitTrail(points);
    expect(segments.map((s) => s.points.length)).toEqual([2, 2, 2]);
    expect(segments.map((s) => s.plane)).toEqual([0, 1, 1]);
  });

  it("caps how long one point counts in the heatmap", () => {
    const points = [p(0, 1, 1), p(60, 2, 2), p(60 + 3600, 3, 3)];
    expect(dwellTimes(points, (60 + 3600 + 30) * 1000)).toEqual([60 * 1000, MAX_DWELL_MS, 30 * 1000]);
  });

  it("sums time per cell on one plane across members", () => {
    const series = [
      { name: "alice", points: [p(0, 10, 10), p(60, 11, 10), p(120, 50, 50, 1)] },
      { name: "bob", points: [p(0, 10, 11)] },
    ];
    const to = 180 * 1000;
    const tiles = buildHeatmap(series, 0, 1, to);
    expect(tiles.cells).toHaveLength(3);
    expect(tiles.max).toBe(180 * 1000);

    const cells = buildHeatmap(series, 0, 4, to);
    expect(cells.cells).toEqual([{ x: 8, y: 8, ms: 300 * 1000, members: { alice: 120 * 1000, bob: 180 * 1000 } }]);

    expect(pointsPerPlane(series)).toEqual([3, 1, 0, 0]);
  });

  it("finds the nearest point on the plane being shown", () => {
    const series = [{ name: "alice", points: [p(0, 10, 10), p(10, 12, 10, 1)] }];
    expect(nearestPoint(series, 0, 11, 10, 2).point).toEqual(p(0, 10, 10));
    expect(nearestPoint(series, 0, 20, 10, 2)).toBeNull();
  });

  it("totals capped time inside a box on one plane", () => {
    const series = [
      { name: "alice", points: [p(0, 10, 10), p(60, 20, 20), p(120, 10, 10, 1), p(180, 11, 11)] },
      { name: "bob", points: [p(0, 12, 12), p(3600, 50, 50)] },
    ];
    const box = { minX: 10, maxX: 12, minY: 10, maxY: 12 };
    const to = 3660 * 1000;
    expect(timeInArea(series, 0, box, to)).toEqual({
      ms: 60 * 1000 + MAX_DWELL_MS + MAX_DWELL_MS,
      members: { alice: 60 * 1000 + MAX_DWELL_MS, bob: MAX_DWELL_MS },
    });
    expect(timeInArea(series, 0, { minX: 0, maxX: 1, minY: 0, maxY: 1 }, to)).toEqual({ ms: 0, members: {} });
  });
});
