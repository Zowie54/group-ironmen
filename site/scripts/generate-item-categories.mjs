// Builds public/data/item_categories.json and public/data/item_equipment.json
// from public/data/item_data.json.
//
// Which items can be worn, their slot and their equipment bonuses come from
// the OSRS Wiki (scripts/wiki-equipment.mjs). A GitHub Action
// (.github/workflows/item-stats-update.yml) runs this weekly. To run it by
// hand:
//
//   node scripts/generate-item-categories.mjs
//
// or, offline, with rows saved from an earlier fetch:
//
//   node scripts/generate-item-categories.mjs --rows path/to/rows.json
//
// The rest of the rules are in src/data/item-category.js.
import fs from "fs";
import { categorizeItem, CLUE_UNIQUES, COLLECTION_LOG_CLUES_TAB, DEFAULT_CATEGORY } from "../src/data/item-category.js";
import { targetBonusesFor } from "../src/data/best-in-slot.js";
import { BONUS_FIELDS, fetchWikiEquipment } from "./wiki-equipment.mjs";

const rowsFlag = process.argv.indexOf("--rows");
const rows =
  rowsFlag !== -1 ? JSON.parse(fs.readFileSync(process.argv[rowsFlag + 1], "utf8")) : await fetchWikiEquipment();

const itemData = JSON.parse(fs.readFileSync("public/data/item_data.json", "utf8"));

// [slot, ...stats] in the order of EQUIPMENT_STATS in src/data/best-in-slot.js.
// Two-handed weapons share the weapon slot.
const toEquipment = (row) => {
  const slot = row["infobox_bonuses.equipment_slot"];
  return [
    slot === "2h" ? "weapon" : slot,
    ...BONUS_FIELDS.map((field) => Number(row[`infobox_bonuses.${field}`]) || 0),
  ];
};

// Wiki rows by item id, and by name for ids the wiki doesn't list.
const wikiById = new Map();
const wikiByName = new Map();
for (const row of rows) {
  const ids = []
    .concat(row.item_id || [])
    .map(Number)
    .filter(Number.isInteger);
  const equipment = toEquipment(row);
  for (const id of ids) if (!wikiById.has(id)) wikiById.set(id, equipment);
  for (const name of [row.item_name, row.page_name]) {
    if (name && !wikiByName.has(name.toLowerCase())) wikiByName.set(name.toLowerCase(), equipment);
  }
}

const equipmentData = {};
const allNames = new Set(Object.values(itemData).map((item) => item.name.toLowerCase()));

const result = {};
for (const [id, item] of Object.entries(itemData)) {
  const lower = item.name.toLowerCase();
  const equipment = wikiById.get(parseInt(id)) || wikiByName.get(lower);
  const equipable = !!equipment;
  const slot = equipment?.[0];
  if (equipment) {
    const hasStats = equipment.slice(1).some((value) => value !== 0);
    if (hasStats || Object.keys(targetBonusesFor(item.name)).length > 0) equipmentData[id] = equipment;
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
fs.writeFileSync("public/data/item_equipment.json", JSON.stringify(equipmentData));
console.log(`equipment stats: ${Object.keys(equipmentData).length} items`);
for (const [key, ids] of Object.entries(result).sort()) console.log(`${key}: ${ids.length}`);
