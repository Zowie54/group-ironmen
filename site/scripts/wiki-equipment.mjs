// Fetches every wearable item's slot and equipment bonuses from the OSRS
// Wiki's Bucket API (the same query the wiki's own DPS calculator uses).
// Returns the raw rows: { page_name, item_name, item_id: [ids], "infobox_bonuses.<field>": value }.

const API = "https://oldschool.runescape.wiki/api.php";
const PAGE_SIZE = 500;

// The wiki asks scripts to say who they are.
const USER_AGENT = "group-ironmen-tracker item stats script (weekly)";

export const BONUS_FIELDS = [
  "stab_attack_bonus",
  "slash_attack_bonus",
  "crush_attack_bonus",
  "magic_attack_bonus",
  "range_attack_bonus",
  "stab_defence_bonus",
  "slash_defence_bonus",
  "crush_defence_bonus",
  "magic_defence_bonus",
  "range_defence_bonus",
  "strength_bonus",
  "ranged_strength_bonus",
  "magic_damage_bonus",
  "prayer_bonus",
];

const FIELDS = [
  "page_name",
  "page_name_sub",
  "item_name",
  "item_id",
  "infobox_bonuses.equipment_slot",
  ...BONUS_FIELDS.map((field) => `infobox_bonuses.${field}`),
];

export async function fetchWikiEquipment() {
  const rows = [];
  const select = FIELDS.map((field) => `'${field}'`).join(",");
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const query =
      `bucket('infobox_item').select(${select})` +
      `.limit(${PAGE_SIZE}).offset(${offset})` +
      `.where('infobox_bonuses.equipment_slot', '!=', bucket.Null())` +
      `.where('item_id', '!=', bucket.Null())` +
      `.join('infobox_bonuses', 'infobox_bonuses.page_name_sub', 'infobox_item.page_name_sub')` +
      `.orderBy('page_name_sub', 'asc').run()`;
    const url = `${API}?${new URLSearchParams({ action: "bucket", format: "json", query })}`;
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    if (!response.ok) throw new Error(`Wiki Bucket API returned HTTP ${response.status} at offset ${offset}`);
    const data = await response.json();
    if (!Array.isArray(data.bucket)) {
      throw new Error(`Wiki Bucket API answer has no rows at offset ${offset}: ${JSON.stringify(data).slice(0, 500)}`);
    }
    rows.push(...data.bucket);
    console.log(`Fetched ${rows.length} wiki equipment rows`);
    // The API doesn't say when there are no more pages.
    if (data.bucket.length < PAGE_SIZE) break;
  }
  if (rows.length < 3000) throw new Error(`Only ${rows.length} equipment rows from the wiki, expected thousands`);
  return rows;
}
