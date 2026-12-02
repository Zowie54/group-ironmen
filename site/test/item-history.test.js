import { describe, expect, it } from "vitest";
import { buildItemHistorySeries, clipSeries, seriesSummary, valueAt } from "../src/data/item-history";

const t = (iso) => new Date(iso).getTime();

describe("item history series", () => {
  const history = [
    {
      name: "alice",
      history: [
        { time: "2026-12-01T00:00:00Z", quantity: 100 },
        { time: "2026-12-01T06:00:00Z", quantity: 40 },
      ],
    },
    { name: "@SHARED", history: [{ time: "2026-12-01T03:00:00Z", quantity: 500 }] },
    {
      name: "bob",
      history: [
        { time: "2026-12-01T01:00:00Z", quantity: 7 },
        { time: "2026-12-01T02:00:00Z", quantity: 0 },
      ],
    },
  ];
  const now = t("2026-12-02T00:00:00Z");

  it("ends each member at the live amount and sums a step-wise group total", () => {
    const { members, total } = buildItemHistorySeries(history, { alice: 45, bob: 0, "@SHARED": 500, carol: 0 }, now);

    expect(members.map((m) => m.name)).toEqual(["alice", "bob", "@SHARED"]);
    expect(members[0].points.at(-1)).toEqual({ time: now, quantity: 45 });

    expect(total).toEqual([
      { time: t("2026-12-01T00:00:00Z"), quantity: 100 },
      { time: t("2026-12-01T01:00:00Z"), quantity: 107 },
      { time: t("2026-12-01T02:00:00Z"), quantity: 100 },
      { time: t("2026-12-01T03:00:00Z"), quantity: 600 },
      { time: t("2026-12-01T06:00:00Z"), quantity: 540 },
      { time: now, quantity: 545 },
    ]);
  });

  it("includes members who only have a live amount, and drops all-zero members", () => {
    const { members } = buildItemHistorySeries([], { carol: 3, dave: 0 }, now);
    expect(members).toEqual([{ name: "carol", points: [{ time: now, quantity: 3 }] }]);
  });

  it("keeps removed members' history without adding a live point", () => {
    const { members } = buildItemHistorySeries(history, {}, now);
    expect(members[0].points.at(-1).quantity).toBe(40);
  });

  it("clips to a start time, carrying the value in at the left edge", () => {
    const points = [
      { time: 0, quantity: 1 },
      { time: 10, quantity: 2 },
      { time: 20, quantity: 3 },
    ];
    expect(clipSeries(points, 15)).toEqual([
      { time: 15, quantity: 2 },
      { time: 20, quantity: 3 },
    ]);
    expect(clipSeries(points, -Infinity)).toEqual(points);
    expect(valueAt(points, -1)).toBeUndefined();
    expect(seriesSummary(clipSeries(points, 15))).toEqual({ start: 2, end: 3, change: 1 });
  });
});
