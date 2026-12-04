# Item categories

The Items page has a category dropdown next to the sort dropdown. Picking a
category shows a second dropdown for its subcategories. Both work together
with search and the player filter, and the HA/GE totals follow them.

| Category | Subcategories |
| --- | --- |
| Gear | Best in slot (group), Weapons, Ammunition, Head, Body, Legs, Shields, Hands, Feet, Capes, Necklaces, Rings, Other gear |
| Herblore | Herbs (grimy, clean, unfinished), Secondaries, Potions |
| Mining & Smithing | Ores & stone, Bars |
| Wood & Fletching | Logs, Planks, Fletching parts |
| Crafting | Gems (uncut, cut), Hides & leather, Glass, clay & fibres, Jewellery parts, Orbs & battlestaves |
| Cooking & Fishing | Raw fish & meat, Ingredients, Cooked food |
| Farming | Seeds, Saplings, Produce |
| Magic & Runecraft | Essence, Runes, Teleport tablets |
| Prayer | Bones & ashes, Ensouled heads |
| Other | Currency, Clues & caskets, Clue uniques, Miscellaneous |

An item can be in more than one: **Clue uniques** lists everything in the
collection log's Clues tab, and those items keep their own category too
(mostly Gear).

## Best in slot (group)

Worked out on the page from what the group owns, group storage included. For
every equipment slot and every stat, the group's items are ranked by that
stat and the best are taken until they add up to 5 items, counting every copy
(for example 3 of the best and 2 of the second best). Items tied on a stat go
in together. An item that makes the cut for any stat is best in slot. Hover
an item to see which stats put it there.

Stats are the 14 equipment bonuses (attack, defence, strength, magic damage,
prayer; not weight), plus bonuses against specific targets, which are listed
by hand in `TARGET_BONUSES` in `site/src/data/best-in-slot.js`: slayer task,
undead, dragons, demons, kalphites, kurask and turoth, and wilderness.
Weapons and two-handed weapons share the weapon slot.

## Alchables

The category dropdown also has **Alchables**: items worth casting High Level
Alchemy on, from live GE prices. An item is alchable when it is Gear or
Other, sells on the GE for less than its high alch value, and alchs for more
than a nature rune costs (fire runes are assumed to come from a staff). The
rule is `isAlchable` in `site/src/data/item-category.js`.

## How it is built

`site/scripts/generate-item-categories.mjs` writes two files:

* `site/public/data/item_categories.json`: item ids per
  `category/subcategory`. Items not listed are Other > Miscellaneous.
* `site/public/data/item_equipment.json`: slot and equipment stats per item,
  for best in slot.

It uses the rules in `site/src/data/item-category.js` and the osrsreboxed
item database for wearable items, slots and stats:

```sh
cd site
curl -L -o /tmp/items-complete.json https://raw.githubusercontent.com/0xNeffarion/osrsreboxed-db/master/docs/items-complete.json
node scripts/generate-item-categories.mjs /tmp/items-complete.json
```

Re-run it after a cache update adds new items. osrsreboxed stops at late 2024,
so newer items are matched to a same-named older item, then by names that end
like gear. Newer items with no match have no stats, so they can't be best in
slot until the data catches up.
