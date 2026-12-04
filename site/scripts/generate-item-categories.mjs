// Builds public/data/item_categories.json from public/data/item_data.json.
//
// Whether an item can be worn comes from the osrsreboxed item database
// (https://github.com/0xNeffarion/osrsreboxed-db). Download
// docs/items-complete.json from it and pass its path:
//
//   node scripts/generate-item-categories.mjs path/to/items-complete.json
//
// Items newer than that database fall back to a same-named item. The rest of
// the rules are in src/data/item-category.js. Re-run after cache updates.
import fs from "fs";
import { categorizeItem, ITEM_CATEGORIES } from "../src/data/item-category.js";

const reboxedPath = process.argv[2];
if (!reboxedPath) {
  console.error("Usage: node scripts/generate-item-categories.mjs <items-complete.json>");
  process.exit(1);
}

const itemData = JSON.parse(fs.readFileSync("public/data/item_data.json", "utf8"));
const reboxed = JSON.parse(fs.readFileSync(reboxedPath, "utf8"));

const equipableNames = new Set();
for (const item of Object.values(reboxed)) {
  if (item.equipable_by_player) equipableNames.add(item.name.toLowerCase());
}

// For items too new to be in osrsreboxed and with no same-named older item.
const LIKELY_GEAR =
  /\b(helm|helmet|hat|hood|coif|mask|body|top|platebody|chestplate|legs|platelegs|skirt|chaps|tassets|boots|gloves|gauntlets|vambraces|bracers|cape|cloak|shield|defender|ward|sword|scimitar|longsword|dagger|mace|axe|battleaxe|warhammer|maul|spear|halberd|scythe|whip|claws|bow|crossbow|blowpipe|staff|wand|sceptre|tome|amulet|necklace|ring|bolts|arrows?|darts?|knives|javelins?)$/;

const allNames = new Set(Object.values(itemData).map((item) => item.name.toLowerCase()));

const result = {};
for (const { key } of ITEM_CATEGORIES) {
  if (key !== "other") result[key] = [];
}

for (const [id, item] of Object.entries(itemData)) {
  const known = reboxed[id];
  const lower = item.name.toLowerCase();
  const equipable =
    !!known?.equipable_by_player || equipableNames.has(lower) || (!known && LIKELY_GEAR.test(lower));
  const category = categorizeItem(item.name, equipable, allNames);
  if (category !== "other") result[category].push(parseInt(id));
}

fs.writeFileSync("public/data/item_categories.json", JSON.stringify(result));
for (const [key, ids] of Object.entries(result)) console.log(`${key}: ${ids.length}`);
