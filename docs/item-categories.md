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

### Blacklist

With Alchables picked, a **Blacklist** button opens the list of items to
leave out even when alching pays. Each entry hides every item whose name
contains it, ignoring case ("cannonball" covers every cannonball). Add,
remove or reset entries from that panel. The defaults are amethyst arrows,
broad bolts, darts and javelins, cannonballs and repair kits.

The list is shared by the whole group: the server keeps it in
`groupironman.alch_blacklist` (one row per group) behind
`GET`/`PUT /api/group/{group}/alch-blacklist` (`{"entries": [...]}`; `null`
until the group saves one, which means the defaults). A server without that
endpoint, such as groupiron.men today, and the demo keep the list in the
browser instead, and the panel says so.

## How it is built

`site/scripts/generate-item-categories.mjs` writes two files:

* `site/public/data/item_categories.json`: item ids per
  `category/subcategory`. Items not listed are Other > Miscellaneous.
* `site/public/data/item_equipment.json`: slot and equipment bonuses per
  item, for best in slot.

Which items can be worn, their slot and their bonuses come from the OSRS
Wiki's Bucket API (`site/scripts/wiki-equipment.mjs`, the same query the
wiki's DPS calculator uses). The rest of the rules are in
`site/src/data/item-category.js`.

The **Update item stats from the wiki** GitHub Action
(`.github/workflows/item-stats-update.yml`) runs this every Monday at 09:00
UTC, and can be started by hand from the Actions tab. When anything changed
it opens a pull request from the `item-stats-update` branch (or updates the
one already open). It needs Actions turned on for the repository, and
"Allow GitHub Actions to create and approve pull requests" ticked under
Settings > Actions > General.

To run it by hand:

```sh
cd site
node scripts/generate-item-categories.mjs
```

## Custom tags

Every item card on the Items page has a **+ Tag** button. It opens a small
panel to tick the group's tags for that item, or type a new tag name to make
one and put the item on it. Tags show as labels on the card. Each tag is an
option under **Your tags** at the bottom of the category dropdown; picking
one shows only those items, and a **Delete tag** button (click twice) removes
it for everyone. Names are up to 40 characters, and "Sell" and "sell" are the
same tag.

Tags are shared by the whole group: the server keeps them in
`groupironman.item_tags` (one row per group and tag) behind
`/api/group/{group}/item-tags`:

* `GET` returns `{"tags": [{"name", "item_ids"}]}`
* `PUT` with `{"name", "item_ids"}` creates a tag or replaces its items
* `DELETE` with `{"name"}` removes it

A group can have up to 100 tags of up to 5,000 items each. A server without
that endpoint, such as groupiron.men today, and the demo keep tags in the
browser instead, and the panel says so.
