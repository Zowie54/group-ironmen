import { describe, it, expect } from "vitest";
import {
  buildValueSeries,
  pairsToMap,
  cumulativeAddedSeries,
  valueSummary,
  formatGp,
  FIXED_ITEM_VALUES,
} from "../src/data/value-history.js";

const COINS = 995;
const SHARK = 385;
const WHIP = 4151;
const prices = { [SHARK]: 1000, [WHIP]: 1500000 };
const priceOf = (id) => FIXED_ITEM_VALUES[id] ?? prices[id] ?? 0;

const T0 = Date.parse("2026-12-01T00:00:00Z");
const H = 3600 * 1000;
const iso = (t) => new Date(t).toISOString();

describe("pairsToMap", () => {
  it("drops zero quantities", () => {
    expect([...pairsToMap([COINS, 10, SHARK, 0])]).toEqual([[COINS, 10]]);
  });
});

describe("buildValueSeries", () => {
  it("prices the start totals and every change, and ends at the live value", () => {
    const history = {
      since: iso(T0),
      members: [
        {
          name: "alice",
          start: [COINS, 100, SHARK, 10],
          changes: [
            { time: iso(T0 + H), items: [SHARK, 5] },
            { time: iso(T0 + 2 * H), items: [WHIP, 1, COINS, 0] },
          ],
        },
      ],
    };
    const live = new Map([
      [
        "alice",
        new Map([
          [WHIP, 1],
          [SHARK, 7],
        ]),
      ],
    ]);
    const { start, members, total } = buildValueSeries(history, priceOf, live, T0 + 3 * H);
    expect(start).toBe(T0);
    expect(members).toHaveLength(1);
    expect(members[0].points).toEqual([
      { time: T0, value: 10100 },
      { time: T0 + H, value: 5100 },
      { time: T0 + 2 * H, value: 1505000 },
      { time: T0 + 3 * H, value: 1507000 },
    ]);
    expect(total.map((p) => p.value)).toEqual([10100, 5100, 1505000, 1507000]);
  });

  it("starts a member at their first snapshot when they had nothing recorded at the window start", () => {
    const history = {
      since: iso(T0),
      members: [{ name: "bob", start: [], changes: [{ time: iso(T0 + 5 * H), items: [COINS, 500] }] }],
    };
    const { members } = buildValueSeries(history, priceOf, new Map(), T0 + 6 * H);
    expect(members[0].points).toEqual([{ time: T0 + 5 * H, value: 500 }]);
  });

  it("gives members without history only a live point and puts group storage last", () => {
    const live = new Map([
      ["@SHARED", new Map([[COINS, 7]])],
      ["carol", new Map([[COINS, 3]])],
      ["empty", new Map()],
    ]);
    const { members } = buildValueSeries({ since: iso(T0), members: [] }, priceOf, live, T0 + H);
    expect(members.map((m) => m.name)).toEqual(["carol", "@SHARED"]);
    expect(members[0].points).toEqual([{ time: T0 + H, value: 3 }]);
  });
});

describe("cumulativeAddedSeries", () => {
  it("starts every member at 0 and sums members for the total", () => {
    const members = [
      {
        name: "alice",
        points: [
          { time: T0, value: 1000 },
          { time: T0 + 2 * H, value: 1500 },
        ],
      },
      {
        name: "bob",
        points: [
          { time: T0 + H, value: 9000 },
          { time: T0 + 3 * H, value: 8000 },
        ],
      },
    ];
    const { members: added, total } = cumulativeAddedSeries(members);
    expect(added[0].points.map((p) => p.value)).toEqual([0, 500]);
    expect(added[1].points.map((p) => p.value)).toEqual([0, -1000]);
    expect(total).toEqual([
      { time: T0, value: 0 },
      { time: T0 + H, value: 0 },
      { time: T0 + 2 * H, value: 500 },
      { time: T0 + 3 * H, value: -500 },
    ]);
  });
});

describe("valueSummary and formatGp", () => {
  it("summarises and formats", () => {
    expect(valueSummary([{ value: 5 }, { value: 2 }])).toEqual({ start: 5, end: 2, change: -3 });
    expect(formatGp(1234567890)).toBe("1.23B");
    expect(formatGp(-2500000)).toBe("-2.5M");
    expect(formatGp(45600)).toBe("45.6k");
    expect(formatGp(999)).toBe("999");
  });
});
