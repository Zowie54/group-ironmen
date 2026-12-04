// Sorts items into broad categories for the Items page filter. The rules
// below run at build time (scripts/generate-item-categories.mjs) to make
// public/data/item_categories.json, and the site only reads that file.
//
// Categories, checked in this order:
//   gear      - anything a player can wear or wield
//   raw       - resources as they come from gathering (ores, logs, raw
//               fish, grimy herbs, uncut gems, hides, bones, seeds)
//   partial   - resources part way through processing (bars, planks, clean
//               herbs, unfinished potions, cut gems, unstrung bows, leather)
//   processed - finished goods ready to use (potions, cooked food, runes,
//               teleport tablets)
//   other     - everything else (quest items, tools, misc)

export const ITEM_CATEGORIES = [
  { key: "gear", label: "Gear" },
  { key: "raw", label: "Raw resources" },
  { key: "partial", label: "Partly processed" },
  { key: "processed", label: "Processed" },
  { key: "other", label: "Other" },
];

// "Alchables" is not one of the categories above but a filter on top of
// them, worked out on the page from live GE prices: an item is worth casting
// High Level Alchemy on when
//   - it is gear or other (resources and consumables are kept for skilling
//     and combat, even on a maxed account),
//   - it trades on the GE and sells there for less than it alchs for, and
//   - it alchs for more than the nature rune the cast costs (fire runes are
//     assumed to come from a staff).
export const ALCHABLES = { key: "alchables", label: "Alchables" };

export const NATURE_RUNE_ID = 561;

export function isAlchable({ category, highAlch, gePrice, natureRunePrice }) {
  if (category !== "gear" && category !== "other") return false;
  if (!gePrice || !highAlch) return false;
  return highAlch > gePrice && highAlch > (natureRunePrice || 0);
}

// Items that count down in brackets like potions do, but aren't potions.
const NOT_CONSUMABLE_DOSES =
  /^(watering can|shayzien supply|memoriam crystal|twisted|onions|cabbages|potatoes|apples|oranges|bananas|strawberries|tomatoes|basket|sack)\b.*\(\d+\)$/;

// Raw means not processed in any way yet, and able to be processed further.
// Things that are used up as they are (bones, ashes, bird nests, scales) are
// not raw.
const RAW_PATTERNS = [
  /^raw /, // Raw shrimps, Raw beef
  /^grimy /, // Grimy ranarr weed
  /^uncut /, // Uncut diamond
  /\bore$/, // Iron ore, Runite ore
  /^(coal|clay|amethyst|sandstone \(\d+kg\)|granite \(\d+kg\))$/,
  /^(rune|pure|daeyalt) essence$/,
  /^dense essence block$/,
  /\blogs$/, // Logs, Yew logs
  /^(green|blue|red|black) dragonhide$/,
  /^(cowhide|snake hide|snakeskin|yak-hide|hard leather hide)$/,
  /\bfur$/, // Bear fur, Grey wolf fur
  /\bseed$/, // Ranarr seed, Magic seed
  /^(flax|wool|grain|egg|bucket of milk|seaweed|giant seaweed|bucket of sand|sand)$/,
  // farm produce that cooking, brewing or crafting uses
  /^(potato|onion|cabbage|tomato|sweetcorn|strawberry|watermelon|cooking apple|banana|pineapple|coconut|lime|lemon|orange|papaya fruit|grapes|redberries|cadava berries|dwellberries|jute fibre|barley|cotton boll)$/,
  /^(asgarnian|yanillian|krandorian|wildblood|hammerstone) hops$/,
  // herblore secondaries before grinding or mixing
  /^(eye of newt|snape grass|limpwurt root|red spiders' eggs|white berries|wine of zamorak|potato cactus|jangerberries|cactus spine|unicorn horn|blue dragon scale|desert goat horn|kebbit teeth|chocolate bar|mort myre fungus|bird's nest)$/,
];

// Look raw by name but have already been worked on.
const WORKED_RAW_PATTERNS = [
  /\bpyre logs$/, // logs treated with oil
  /^sap-treated /,
  /^trimmed fur$/,
  /^raw .*(pie|gnomebowl|fishcake|cake|paste|crunchies|stuffed snake)$/, // assembled, not yet cooked
];

const PARTIAL_PATTERNS = [
  /\bbar$/, // Iron bar, Runite bar
  /\bplank$/, // Oak plank
  /\(unf\)$/, // Ranarr potion (unf), Adamant bolts(unf)
  / \(u\)$/, // Yew longbow (u)
  /\bleather$/, // Green dragon leather
  /\barrowtips?$/,
  /\bbolt tips$/,
  /\bdart tip$/,
  /\bjavelin heads$/,
  /^(arrow shaft|headless arrow|bow string|crossbow string|ball of wool|molten glass|soft clay|pastry dough|pizza base|bread dough|incomplete pizza|uncooked pizza|soda ash|unpowered orb|battlestaff)$/,
  /^unfired /,
  /\bsapling$/, // grown from a seed, then planted
  /^crushed nest$/,
  /^(air|water|earth|fire) orb$/,
  /^uncooked /,
  /^unfinished /,
  /\bdust$/, // Unicorn horn dust, Dragon scale dust
  /^(ground |crushed )/,
];

const PROCESSED_PATTERNS = [
  /\(\d\)$/, // potions with doses: Prayer potion(4)
  / rune$/, // Fire rune, Blood rune
  /\bteleport$/, // Varrock teleport (tablet)
  /\b(pie|pizza|cake|stew|curry|potato with \w+|bread|wine)$/,
  /^(half an? |2\/3 )/, // part-eaten food
  /\bmix\(\d\)$/,
];

// Gems are named "Sapphire" etc. once cut, and herbs "Ranarr weed" etc. once
// cleaned. Food is "Shrimps" once cooked. The base name of the raw form
// tells us these.
export function categorizeItem(name, equipable, allNames) {
  if (equipable) return "gear";

  const lower = name.toLowerCase();
  if (lower.startsWith("burnt ")) return "other";
  if (NOT_CONSUMABLE_DOSES.test(lower)) return "other";

  if (WORKED_RAW_PATTERNS.some((p) => p.test(lower))) return "partial";
  if (RAW_PATTERNS.some((p) => p.test(lower))) return "raw";
  if (PARTIAL_PATTERNS.some((p) => p.test(lower))) return "partial";

  if (allNames.has(`uncut ${lower}`)) return "partial"; // cut gems
  if (allNames.has(`grimy ${lower}`)) return "partial"; // clean herbs
  if (allNames.has(`raw ${lower}`)) return "processed"; // cooked food

  if (PROCESSED_PATTERNS.some((p) => p.test(lower))) return "processed";

  return "other";
}
