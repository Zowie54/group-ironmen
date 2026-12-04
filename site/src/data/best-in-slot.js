// Works out the group's best-in-slot gear for the "Gear > Best in slot"
// filter. For every equipment slot and every stat, the group's items are
// ranked by that stat, and the best ones are taken until they add up to
// TOP_COUNT items (counting every copy the group owns, group storage
// included). For example 3 of the best and 2 of the second best. An item
// that makes that cut for any stat is best in slot.
//
// Stats come from public/data/item_equipment.json (made by
// scripts/generate-item-categories.mjs). Weight is not a stat here. Bonuses
// against specific targets (slayer helmet, salve amulet, dragon hunter
// gear...) are not in that data, so they are listed in TARGET_BONUSES.

export const TOP_COUNT = 5;

// Order of the numbers in item_equipment.json, after the slot.
export const EQUIPMENT_STATS = [
  "Stab attack",
  "Slash attack",
  "Crush attack",
  "Magic attack",
  "Ranged attack",
  "Stab defence",
  "Slash defence",
  "Crush defence",
  "Magic defence",
  "Ranged defence",
  "Melee strength",
  "Ranged strength",
  "Magic damage",
  "Prayer",
];

// Bonus % against a kind of target. Only the order matters for ranking.
// Matched against the lower-case item name.
export const TARGET_BONUSES = {
  "Slayer task (melee)": [
    [/slayer helmet/, 16.67],
    [/^black mask/, 16.67],
  ],
  "Slayer task (ranged and magic)": [
    [/slayer helmet ?\(i\)$/, 15],
    [/^black mask.*\(i\)$/, 15],
  ],
  "Undead (melee)": [
    [/^salve amulet ?\((e|ei)\)$/, 20],
    [/^salve amulet ?(\(i\))?$/, 16.67],
  ],
  "Undead (ranged and magic)": [
    [/^salve amulet ?\(ei\)$/, 20],
    [/^salve amulet ?\(i\)$/, 16.67],
  ],
  "Dragons (melee)": [[/^dragon hunter lance$/, 20]],
  "Dragons (ranged)": [[/^dragon hunter crossbow/, 25]],
  "Demons (melee)": [
    [/^emberlight$/, 70],
    [/^arclight$/, 70],
    [/^darklight$/, 60],
    [/^silverlight$/, 60],
  ],
  "Demons (ranged)": [[/^scorching bow$/, 30]],
  "Demons (magic)": [[/^purging staff$/, 25]],
  Kalphites: [[/^keris/, 33]],
  "Kurask and turoth": [[/^leaf-bladed/, 17.5]],
  "Wilderness (melee)": [[/^(viggora's|ursine) chainmace/, 50]],
  "Wilderness (ranged)": [[/^(craw's|webweaver) bow/, 50]],
  "Wilderness (magic)": [[/^(thammaron's|accursed) sceptre/, 50]],
};

export function targetBonusesFor(name) {
  const lower = name.toLowerCase();
  const result = {};
  for (const [stat, rules] of Object.entries(TARGET_BONUSES)) {
    for (const [pattern, value] of rules) {
      if (pattern.test(lower)) {
        result[stat] = value;
        break;
      }
    }
  }
  return result;
}

// items: [{ id, quantity, name }]. equipment: { id: [slot, ...stats] }.
// Returns the ids of best-in-slot items, and for each the stats it won.
export function bestInSlot(items, equipment, topCount = TOP_COUNT) {
  // slot -> stat -> [{ id, quantity, value }]
  const ranking = new Map();
  const add = (slot, stat, id, quantity, value) => {
    if (!(value > 0)) return;
    if (!ranking.has(slot)) ranking.set(slot, new Map());
    const stats = ranking.get(slot);
    if (!stats.has(stat)) stats.set(stat, []);
    stats.get(stat).push({ id, quantity, value });
  };

  for (const { id, quantity, name } of items) {
    const entry = equipment[id];
    if (!entry || !(quantity > 0)) continue;
    const [slot, ...stats] = entry;
    stats.forEach((value, i) => add(slot, EQUIPMENT_STATS[i], id, quantity, value));
    for (const [stat, value] of Object.entries(targetBonusesFor(name || ""))) {
      add(slot, stat, id, quantity, value);
    }
  }

  const winners = new Map();
  for (const stats of ranking.values()) {
    for (const [stat, candidates] of stats) {
      candidates.sort((a, b) => b.value - a.value);
      let counted = 0;
      let i = 0;
      while (i < candidates.length && counted < topCount) {
        // Items tied on this stat go in together.
        const value = candidates[i].value;
        while (i < candidates.length && candidates[i].value === value) {
          const { id, quantity } = candidates[i];
          if (!winners.has(id)) winners.set(id, []);
          winners.get(id).push(stat);
          counted += quantity;
          i++;
        }
      }
    }
  }
  return winners;
}
