import { describe, expect, it } from "vitest";
import { bestInSlot, EQUIPMENT_STATS, targetBonusesFor } from "../src/data/best-in-slot";

// [slot, ...14 stats] with one stat set.
const gear = (slot, stat, value) => {
  const stats = EQUIPMENT_STATS.map(() => 0);
  stats[EQUIPMENT_STATS.indexOf(stat)] = value;
  return [slot, ...stats];
};

describe("best in slot", () => {
  it("takes the best items until the group has 5 of them", () => {
    const equipment = {
      1: gear("weapon", "Slash attack", 100),
      2: gear("weapon", "Slash attack", 90),
      3: gear("weapon", "Slash attack", 80),
      4: gear("weapon", "Slash attack", 70),
    };
    const items = [
      { id: 1, quantity: 3 },
      { id: 2, quantity: 2 },
      { id: 3, quantity: 1 },
      { id: 4, quantity: 1 },
    ];
    expect([...bestInSlot(items, equipment).keys()].sort()).toEqual([1, 2]);

    items[0].quantity = 2; // 2 + 2 + 1 = 5
    expect([...bestInSlot(items, equipment).keys()].sort()).toEqual([1, 2, 3]);
  });

  it("ranks each slot and stat separately", () => {
    const equipment = {
      1: gear("head", "Prayer", 10),
      2: gear("head", "Magic attack", 5),
      3: gear("body", "Prayer", 1),
    };
    const items = [
      { id: 1, quantity: 10 },
      { id: 2, quantity: 1 },
      { id: 3, quantity: 1 },
    ];
    const result = bestInSlot(items, equipment);
    expect([...result.keys()].sort()).toEqual([1, 2, 3]);
    expect(result.get(2)).toEqual(["Magic attack"]);
  });

  it("keeps ties together and ignores zero stats", () => {
    const equipment = {
      1: gear("feet", "Stab defence", 50),
      2: gear("feet", "Stab defence", 40),
      3: gear("feet", "Stab defence", 40),
      4: gear("feet", "Stab defence", 0),
    };
    const items = [1, 2, 3, 4].map((id) => ({ id, quantity: id === 1 ? 4 : 1 }));
    expect([...bestInSlot(items, equipment).keys()].sort()).toEqual([1, 2, 3]);
  });

  it("counts bonuses against specific targets", () => {
    expect(targetBonusesFor("Salve amulet(ei)")).toEqual({
      "Undead (melee)": 20,
      "Undead (ranged and magic)": 20,
    });
    expect(targetBonusesFor("Black slayer helmet (i)")["Slayer task (ranged and magic)"]).toBe(15);

    const equipment = {
      1: gear("neck", "Prayer", 0),
      2: gear("neck", "Melee strength", 10),
    };
    const items = [
      { id: 1, quantity: 1, name: "Salve amulet(ei)" },
      { id: 2, quantity: 9, name: "Amulet of strength" },
    ];
    expect(bestInSlot(items, equipment).get(1)).toEqual(["Undead (melee)", "Undead (ranged and magic)"]);
  });
});
