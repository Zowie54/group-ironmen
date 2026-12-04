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

## Alchables tag

Alchables is a normal tag (see Custom tags below), so the group adds and removes
items from it like any other tag. The first time a group opens the items
page without an Alchables tag, the site makes one holding the items the
group owns right now that are worth casting High Level Alchemy on: Gear or
Other items that sell on the GE for less than their high alch value and alch
for more than a nature rune costs (fire runes are assumed to come from a
staff). Amethyst arrows, broad bolts, darts and javelins, cannonballs and
repair kits are left out. The rules are `isAlchable` and `pickAlchables` in
`site/src/data/item-category.js`.

The tag is made once per group per browser. Items gained later are not
added on their own, and a deleted Alchables tag is not made again in that
browser.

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
one shows only those items, a **Rename** button renames it, and a **Delete
tag** button (click twice) removes it for everyone. Names are up to 40 characters, and "Sell" and "sell" are the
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

## Editing categories

Categories work like tags too. Each item card shows its subcategories as grey
labels next to the group's own tags. The **+ Tag** panel lists them with a
tick: untick one to take the item out, or pick another subcategory from
**Add to a category…** to put it there as well. With a category or
subcategory chosen as the filter, **Rename** gives it a new name, and
**Reset to default** (click twice, shown once it has been changed) puts back
the items and name it ships with. Best in slot (group) is worked out from
what the group owns, so it can be renamed but its items can't be edited.

Only the differences from the shipped lists are stored, so a refresh of the
wiki data still reaches categories the group has edited. The server keeps
them in `groupironman.category_edits` (one row per group and category key)
behind `/api/group/{group}/category-edits`:

* `GET` returns `{"edits": [{"key", "label", "added", "removed"}]}`
* `PUT` with `{"key", "label", "added", "removed"}` saves one category's
  changes (`label` null means the default name)
* `DELETE` with `{"key"}` resets it

Up to 200 categories can be edited, with up to 5,000 items added and 5,000
removed each. As with tags, the demo and servers without the endpoint keep
the changes in the browser.
