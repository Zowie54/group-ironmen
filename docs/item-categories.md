# Item categories and starter tags

The Items page filter (next to the sort dropdown) lists **All items**,
**Best in slot (group)**, and then the group's tags. There are no fixed
categories any more: the site's category rules are used to make a set of
**starter tags**, one per subcategory, which the group then edits like any
other tag (add or remove items, rename, delete).

The first time a group opens the Items page, each starter tag that the group
doesn't already have is made, holding every item in the game that the rules
put in that subcategory (not just the items the group owns). Tags are named
"Category: Subcategory" and the filter lists them under their category; item
cards show the short name, with the full name on hover. Any tag the group
names "Something: Name" is grouped the same way.

| Category | Starter tags |
| --- | --- |
| Gear | Weapons, Ammunition, Head, Body, Legs, Shields, Hands, Feet, Capes, Necklaces, Rings |
| Herblore | Herbs & unfinished, Secondaries, Potions |
| Mining & Smithing | Ores & stone, Bars |
| Wood & Fletching | Logs, Planks, Fletching parts |
| Crafting | Gems (uncut, cut), Hides & leather, Glass, clay & fibres, Jewellery parts, Orbs & battlestaves |
| Cooking & Fishing | Raw fish & meat, Ingredients, Cooked food |
| Farming | Seeds, Saplings, Produce |
| Magic & Runecraft | Essence, Runes, Teleport tablets |
| Prayer | Bones & ashes, Ensouled heads |
| Other | Currency, Clues & caskets, Clue uniques |

Items the rules leave out (the old "Miscellaneous") get no tag. An item can
be on several tags: **Clue uniques** lists everything in the collection log's
Clues tab, and those items keep their own tag too (mostly Gear).

The starter tags are made once per group per browser (a deleted one is not
made again in that browser). After that they don't follow the item data: a
new item released later is only on a tag once someone adds it. The generator
below still runs, so the lists stay current for groups setting up later.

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

Alchables is a normal tag too (see Custom tags below), so the group adds and removes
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
  `category/subcategory`. These are the starter tags' items; items not listed get no starter tag.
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
option in the filter (under **Your tags** unless named "Group: Name"); picking
one shows only those items, **Rename** renames it, and **Delete tag** (click
twice) removes it for everyone. In the **+ Tag** panel the item's own tags
come first, and typing in the box narrows the list. Names are up to 40 characters, and "Sell" and "sell" are the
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
