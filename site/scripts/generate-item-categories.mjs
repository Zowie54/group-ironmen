// Builds public/data/item_categories.json from public/data/item_data.json.
//
// Whether an item can be worn, and in which slot, comes from the osrsreboxed
// item database (https://github.com/0xNeffarion/osrsreboxed-db). Download
// docs/items-complete.json from it and pass its path:
//
//   node scripts/generate-item-categories.mjs path/to/items-complete.json
//
// Items newer than that database fall back to a same-named item, then to
// names that end like gear. The rest of the rules are in
// src/data/item-category.js. Re-run after cache updates.
import fs from "fs";
import { categorizeItem, CLUE_UNIQUES, COLLECTION_LOG_CLUES_TAB, DEFAULT_CATEGORY } from "../src/data/item-category.js";

const reboxedPath = process.argv[2];
if (!reboxedPath) {
  console.error("Usage: node scripts/generate-item-categories.mjs <items-complete.json>");
  process.exit(1);
}

const itemData = JSON.parse(fs.readFileSync("public/data/item_data.json", "utf8"));
const reboxed = JSON.parse(fs.readFileSync(reboxedPath, "utf8"));

// For items too new to be in osrsreboxed and with no same-named older item.
const LIKELY_GEAR =
  /\b(helm|helmet|hat|hood|coif|mask|body|top|platebody|chestplate|legs|platelegs|skirt|chaps|tassets|boots|gloves|gauntlets|vambraces|bracers|cape|cloak|shield|defender|ward|sword|scimitar|longsword|dagger|mace|axe|battleaxe|warhammer|maul|spear|halberd|scythe|whip|claws|bow|crossbow|blowpipe|staff|wand|sceptre|tome|amulet|necklace|ring|bolts|arrows?|darts?|knives|javelins?)$/;

const slotOf = (item) => item?.equipment?.slot;

const equipableByName = new Map();
for (const item of Object.values(reboxed)) {
  if (item.equipable_by_player) equipableByName.set(item.name.toLowerCase(), slotOf(item));
}

const allNames = new Set(Object.values(itemData).map((item) => item.name.toLowerCase()));

const result = {};
for (const [id, item] of Object.entries(itemData)) {
  const known = reboxed[id];
  const lower = item.name.toLowerCase();
  let equipable = false;
  let slot;
  if (known?.equipable_by_player) {
    equipable = true;
    slot = slotOf(known);
  } else if (equipableByName.has(lower)) {
    equipable = true;
    slot = equipableByName.get(lower);
  } else if (!known && LIKELY_GEAR.test(lower)) {
    equipable = true;
  }

  const category = categorizeItem({ name: item.name, equipable, slot }, allNames);
  if (category === DEFAULT_CATEGORY) continue;
  (result[category] ||= []).push(parseInt(id));
}

// Clue uniques come from the collection log's Clues tab, plus other ids with
// the same name (variants). Written last so an item's own category comes
// first and stays its main one.
const collectionLog = JSON.parse(fs.readFileSync("public/data/collection_log_info.json", "utf8"));
const clueTab = collectionLog.find((tab) => tab.tabId === COLLECTION_LOG_CLUES_TAB);
const clueNames = new Set(clueTab.pages.flatMap((page) => page.items.map((item) => item.name.toLowerCase())));
result[CLUE_UNIQUES] = Object.entries(itemData)
  .filter(([, item]) => clueNames.has(item.name.toLowerCase()))
  .map(([id]) => parseInt(id));

fs.writeFileSync("public/data/item_categories.json", JSON.stringify(result));
for (const [key, ids] of Object.entries(result).sort()) console.log(`${key}: ${ids.length}`);
