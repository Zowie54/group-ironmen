# Item categories

The Items page has a category dropdown next to the sort dropdown. It works
together with search and the player filter.

| Category | What goes in it |
| --- | --- |
| Gear | Anything a player can wear or wield, including ammo, jewellery and cosmetics |
| Raw resources | Anything not processed yet that can be processed further: ores, logs, essence, seeds, raw fish and meat, grimy herbs, uncut gems, hides and furs, farm produce, herblore secondaries |
| Partly processed | Bars, planks, pyre and sap-treated logs, uncooked pies, clean herbs, unfinished potions, cut gems, unstrung bows and amulets, leather, molten glass, bolt and arrow tips |
| Processed | Potions, cooked food, runes, teleport tablets |
| Other | Everything else: coins, bones and ashes, quest items, tools, clue scrolls |

## How it works

`site/public/data/item_categories.json` lists the item ids in each category.
Items not listed are Other. It is made by
`site/scripts/generate-item-categories.mjs`, which uses the rules in
`site/src/data/item-category.js` plus the osrsreboxed item database to know
which items can be worn:

```sh
cd site
curl -L -o /tmp/items-complete.json https://raw.githubusercontent.com/0xNeffarion/osrsreboxed-db/master/docs/items-complete.json
node scripts/generate-item-categories.mjs /tmp/items-complete.json
```

Re-run it after a cache update adds new items. osrsreboxed stops at late 2024,
so newer items are matched by name: a same-named older item first, then
names that end like gear ("... bow", "... helm"). To move an item, change the
rules in `item-category.js` and re-run the script.

## Alchables

The dropdown also has **Alchables**: items worth casting High Level Alchemy
on. It is a filter on top of the categories, so an item can be Gear and an
alchable. It uses the live GE prices the site already loads, so it changes as
prices move. An item is alchable when:

* it is Gear or Other (resources and consumables are kept for skilling and
  combat, even on a maxed account),
* it trades on the GE and sells there for less than its high alch value, and
* its high alch value is more than a nature rune costs (fire runes are assumed
  to come from a staff).

The rule is `isAlchable` in `site/src/data/item-category.js`.
