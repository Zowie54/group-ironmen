// Sorts items into categories and subcategories for the Items page filter.
// The rules below run at build time (scripts/generate-item-categories.mjs)
// to make public/data/item_categories.json, and the site only reads that
// file. An item's category key is "category/subcategory", e.g.
// "herblore/herbs".
//
// Categories group items by what they are used for. Subcategories split them
// by type, and where it matters by how far along processing they are.

export const ITEM_CATEGORIES = [
  {
    key: "gear",
    label: "Gear",
    subs: [
      ["bis", "Best in slot (group)"],
      ["weapons", "Weapons"],
      ["ammo", "Ammunition"],
      ["head", "Head"],
      ["body", "Body"],
      ["legs", "Legs"],
      ["shields", "Shields"],
      ["hands", "Hands"],
      ["feet", "Feet"],
      ["capes", "Capes"],
      ["necklaces", "Necklaces"],
      ["rings", "Rings"],
      ["other", "Other gear"],
    ],
  },
  {
    key: "herblore",
    label: "Herblore",
    subs: [
      ["herbs", "Herbs & unfinished"],
      ["secondaries", "Secondaries"],
      ["potions", "Potions"],
    ],
  },
  {
    key: "smithing",
    label: "Mining & Smithing",
    subs: [
      ["ores", "Ores & stone"],
      ["bars", "Bars"],
    ],
  },
  {
    key: "wood",
    label: "Wood & Fletching",
    subs: [
      ["logs", "Logs"],
      ["planks", "Planks"],
      ["fletching", "Fletching parts"],
    ],
  },
  {
    key: "crafting",
    label: "Crafting",
    subs: [
      ["gems", "Gems (uncut, cut)"],
      ["hides", "Hides & leather"],
      ["materials", "Glass, clay & fibres"],
      ["jewellery", "Jewellery parts"],
      ["staves", "Orbs & battlestaves"],
    ],
  },
  {
    key: "cooking",
    label: "Cooking & Fishing",
    subs: [
      ["raw", "Raw fish & meat"],
      ["ingredients", "Ingredients"],
      ["food", "Cooked food"],
    ],
  },
  {
    key: "farming",
    label: "Farming",
    subs: [
      ["seeds", "Seeds"],
      ["saplings", "Saplings"],
      ["produce", "Produce"],
    ],
  },
  {
    key: "magic",
    label: "Magic & Runecraft",
    subs: [
      ["essence", "Essence"],
      ["runes", "Runes"],
      ["teleports", "Teleport tablets"],
    ],
  },
  {
    key: "prayer",
    label: "Prayer",
    subs: [
      ["bones", "Bones & ashes"],
      ["ensouled", "Ensouled heads"],
    ],
  },
  {
    key: "other",
    label: "Other",
    subs: [
      ["currency", "Currency"],
      ["clues", "Clues & caskets"],
      ["clue-uniques", "Clue uniques"],
      ["misc", "Miscellaneous"],
    ],
  },
].map((category) => ({
  ...category,
  subs: category.subs.map(([key, label]) => ({ key: `${category.key}/${key}`, label })),
}));

export const DEFAULT_CATEGORY = "other/misc";

// The categories aren't shown as categories any more: each group gets a tag
// per subcategory instead ("Herblore: Herbs & unfinished"), filled with the
// subcategory's items, which it then edits like any other tag. Best in slot
// is worked out live and stays a filter of its own; Miscellaneous is just
// "everything else" and gets no tag.
export const STARTER_TAG_SEPARATOR = ": ";

export function starterTags(categoryLists) {
  return ITEM_CATEGORIES.flatMap((category) =>
    category.subs
      .filter((sub) => sub.key !== "gear/bis" && sub.key !== DEFAULT_CATEGORY)
      .map((sub) => ({
        name: `${category.label}${STARTER_TAG_SEPARATOR}${sub.label}`,
        ids: categoryLists[sub.key] || [],
      }))
      .filter((tag) => tag.ids.length > 0)
  );
}

// "Herblore: Herbs" is shown under "Herblore" in the filter, and as "Herbs"
// on item cards. Any tag named "Group: Name" is grouped the same way.
export function splitTagName(name) {
  const at = name.indexOf(STARTER_TAG_SEPARATOR);
  if (at <= 0) return { group: null, short: name };
  return { group: name.slice(0, at), short: name.slice(at + STARTER_TAG_SEPARATOR.length) };
}

// Worked out on the page from what the group owns, see best-in-slot.js.
export const BEST_IN_SLOT = "gear/bis";

// Every item in the collection log's Clues tab. These also keep their own
// category (mostly gear), so an item can be in both.
export const CLUE_UNIQUES = "other/clue-uniques";

export const COLLECTION_LOG_CLUES_TAB = 2;

// "Alchables" is a tag (see item-tags.js), not a category. When a group has
// no Alchables tag yet, the Items page makes one from the group's items that
// isAlchable() picks, leaving out names that contain ALCHABLES_SEED_EXCLUDE.
// After that the group edits it like any other tag. An item is picked when
//   - it is gear or other (resources and consumables are kept for skilling
//     and combat, even on a maxed account),
//   - it trades on the GE and sells there for less than it alchs for, and
//   - it alchs for more than the nature rune the cast costs (fire runes are
//     assumed to come from a staff).
export const ALCHABLES_TAG = "Alchables";

export const ALCHABLES_SEED_EXCLUDE = [
  "amethyst arrow",
  "amethyst broad bolts",
  "amethyst dart",
  "amethyst javelin",
  "cannonball",
  "repair kit",
];

// The ids of the items to start the Alchables tag with. items: [{ id, name }].
export function pickAlchables(items, isAlchableId) {
  return items
    .filter((item) => item.source !== "potion-storage")
    .filter((item) => isAlchableId(item.id))
    .filter((item) => !ALCHABLES_SEED_EXCLUDE.some((part) => (item.name || "").toLowerCase().includes(part)))
    .map((item) => item.id);
}

export const NATURE_RUNE_ID = 561;

export function isAlchable({ category, highAlch, gePrice, natureRunePrice }) {
  const top = (category || DEFAULT_CATEGORY).split("/")[0];
  if (top !== "gear" && top !== "other") return false;
  if (!gePrice || !highAlch) return false;
  return highAlch > gePrice && highAlch > (natureRunePrice || 0);
}

const GEAR_SLOTS = {
  weapon: "weapons",
  "2h": "weapons",
  ammo: "ammo",
  head: "head",
  body: "body",
  legs: "legs",
  shield: "shields",
  hands: "hands",
  feet: "feet",
  cape: "capes",
  neck: "necklaces",
  ring: "rings",
};

// Items that count down in brackets like potions do, but aren't potions.
const NOT_POTIONS =
  /^(watering can|shayzien supply|memoriam crystal|twisted|onions|cabbages|potatoes|apples|oranges|bananas|strawberries|tomatoes|basket|sack|sheep bones)\b.*\(\d+\)$/;

const FARM_PRODUCE =
  /^(potato|onion|cabbage|tomato|sweetcorn|strawberry|watermelon|cooking apple|banana|pineapple|coconut|lime|lemon|orange|papaya fruit|grapes|redberries|cadava berries|dwellberries|jangerberries|white berries|jute fibre|barley|cotton boll|potato cactus|snape grass|limpwurt root|(asgarnian|yanillian|krandorian|wildblood|hammerstone) hops)$/;

// Checked in order; the first match wins. Each rule is [key, patterns].
const RULES = [
  // Herblore
  ["herblore/herbs", [/^grimy /, /potion \(unf\)$/, /^weapon poison.*\(unf\)$/]],
  [
    "herblore/secondaries",
    [
      /^(eye of newt|red spiders' eggs|wine of zamorak|cactus spine|unicorn horn|blue dragon scale|desert goat horn|kebbit teeth|chocolate bar|mort myre fungus|crushed nest|zulrah's scales|amylase crystal|vial of water|vial|nail beast nails|lava scale|lava scale shard|toad's legs)$/,
      /\bdust$/, // Unicorn horn dust, Dragon scale dust
      /^(ground |crushed )/,
    ],
  ],
  ["herblore/potions", [/\(\d\)$/, /\bmix\(\d\)$/]],

  // Mining & Smithing
  ["smithing/ores", [/\bore$/, /^(coal|amethyst|sandstone \(\d+kg\)|granite \(\d+kg\))$/]],
  ["smithing/bars", [/\bbar$/]],

  // Before fletching, which also matches "(u)"
  ["crafting/jewellery", [/\b(amulet|necklace|bracelet|ring) \(u\)$/, /\bmould$/]],

  // Wood & Fletching
  ["wood/logs", [/\blogs$/]],
  ["wood/planks", [/\bplank$/]],
  [
    "wood/fletching",
    [
      / \(u\)$/, // Yew longbow (u), Rune crossbow (u)
      /\bbolts ?\(unf\)$/,
      /\barrowtips?$/,
      /\bbolt tips$/,
      /\bdart tip$/,
      /\bjavelin heads$/,
      /^(arrow shaft|headless arrow|bow string|crossbow string|feather|ogre arrow shaft|flighted ogre arrow)$/,
      /\b(stock|limbs)$/, // crossbow parts
    ],
  ],

  // Crafting
  ["crafting/gems", [/^uncut /]],
  [
    "crafting/hides",
    [/\bdragonhide$/, /^(cowhide|snake hide|snakeskin|yak-hide|hard leather hide)$/, /\bfur$/, /\bleather$/],
  ],
  [
    "crafting/materials",
    [
      /^(flax|wool|ball of wool|clay|soft clay|molten glass|bucket of sand|sand|seaweed|giant seaweed|soda ash)$/,
      /^unfired /,
    ],
  ],
  ["crafting/staves", [/^(air|water|earth|fire|unpowered) orb$/, /^battlestaff$/]],

  // Farming (before cooking so produce isn't treated as an ingredient)
  ["farming/seeds", [/\bseed$/]],
  ["farming/saplings", [/\bsapling$/]],
  ["farming/produce", [FARM_PRODUCE]],

  // Cooking & Fishing
  [
    "cooking/ingredients",
    [
      /^raw .*(pie|gnomebowl|fishcake|cake|paste|crunchies|stuffed snake)$/, // assembled, not yet cooked
      /^uncooked /,
      /^incomplete (pizza|stew|curry)$/,
      /^unfinished (cocktail|batta|bowl|crunchy|crunchies|gnomebowl)$/,
      /^(egg|bucket of milk|grain|pot of flour|pastry dough|pizza base|bread dough|pie shell)$/,
    ],
  ],
  ["cooking/raw", [/^raw /]],
  ["cooking/food", [/\b(pie|pizza|cake|stew|curry|bread|wine|kebab)$/, /^(half an? |2\/3 )/]],

  // Magic & Runecraft
  ["magic/essence", [/^(rune|pure|daeyalt) essence$/, /^dense essence block$/]],
  ["magic/runes", [/ rune$/]],
  ["magic/teleports", [/\bteleport$/]],

  // Prayer
  ["prayer/bones", [/\bbones$/, /(^| )ashes$/]],
  ["prayer/ensouled", [/^ensouled /]],

  // Other
  ["other/currency", [/^(coins|platinum token|tokkul|trading sticks|mark of grace|numulite|golden nugget|stardust)$/]],
  ["other/clues", [/^clue scroll/, /^casket/, /^reward casket/, /^challenge scroll/, /^scroll box/]],
];

// equipable: the player can wear it. slot: the wiki equipment slot.
export function categorizeItem({ name, equipable, slot }, allNames) {
  if (equipable) return `gear/${GEAR_SLOTS[slot] || "other"}`;

  const lower = name.toLowerCase();
  if (lower.startsWith("burnt ") || NOT_POTIONS.test(lower)) return DEFAULT_CATEGORY;

  // Cut gems, clean herbs and cooked food are named after the raw form.
  if (allNames.has(`uncut ${lower}`)) return "crafting/gems";
  if (allNames.has(`grimy ${lower}`)) return "herblore/herbs";
  if (allNames.has(`raw ${lower}`)) return "cooking/food";

  for (const [key, patterns] of RULES) {
    if (patterns.some((p) => p.test(lower))) return key;
  }

  return DEFAULT_CATEGORY;
}
