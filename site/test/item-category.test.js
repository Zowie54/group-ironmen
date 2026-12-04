import { describe, expect, it } from "vitest";
import { categorizeItem, isAlchable, ITEM_CATEGORIES } from "../src/data/item-category";
import { GroupData } from "../src/data/group-data";
import { Item } from "../src/data/item";

const names = new Set(["uncut ruby", "ruby", "grimy ranarr weed", "ranarr weed", "raw shark", "shark"]);
const cat = (name, equipable = false, slot = undefined) => categorizeItem({ name, equipable, slot }, names);

describe("item categories", () => {
  it("sorts gear by slot", () => {
    expect(cat("Abyssal whip", true, "weapon")).toBe("gear/weapons");
    expect(cat("Dragon claws", true, "2h")).toBe("gear/weapons");
    expect(cat("Rune arrow", true, "ammo")).toBe("gear/ammo");
    expect(cat("Amulet of glory(4)", true, "neck")).toBe("gear/necklaces");
    expect(cat("Echo venator bow", true, undefined)).toBe("gear/other");
  });

  it("sorts items into categories and subcategories", () => {
    const expected = {
      "Grimy ranarr weed": "herblore/herbs",
      "Ranarr weed": "herblore/herbs",
      "Ranarr potion (unf)": "herblore/herbs",
      "Eye of newt": "herblore/secondaries",
      "Unicorn horn dust": "herblore/secondaries",
      "Prayer potion(4)": "herblore/potions",
      "Iron ore": "smithing/ores",
      Coal: "smithing/ores",
      "Runite bar": "smithing/bars",
      "Yew logs": "wood/logs",
      "Oak pyre logs": "wood/logs",
      "Oak plank": "wood/planks",
      "Yew longbow (u)": "wood/fletching",
      "Rune arrowtips": "wood/fletching",
      "Uncut ruby": "crafting/gems",
      Ruby: "crafting/gems",
      "Green dragonhide": "crafting/hides",
      "Green dragon leather": "crafting/hides",
      "Molten glass": "crafting/materials",
      "Topaz amulet (u)": "crafting/jewellery",
      "Fire orb": "crafting/staves",
      "Raw shark": "cooking/raw",
      Shark: "cooking/food",
      "Raw summer pie": "cooking/ingredients",
      "Ranarr seed": "farming/seeds",
      "Magic sapling": "farming/saplings",
      Potato: "farming/produce",
      "Pure essence": "magic/essence",
      "Blood rune": "magic/runes",
      "Varrock teleport": "magic/teleports",
      "Dragon bones": "prayer/bones",
      "Infernal ashes": "prayer/bones",
      "Ensouled dragon head": "prayer/ensouled",
      Coins: "other/currency",
      "Clue scroll (hard)": "other/clues",
      "Watering can(3)": "other/misc",
      "Burnt shark": "other/misc",
    };
    for (const [name, key] of Object.entries(expected)) {
      expect([name, cat(name)]).toEqual([name, key]);
    }
  });

  it("only uses subcategories that are listed", () => {
    const listed = new Set(ITEM_CATEGORIES.flatMap((c) => c.subs.map((s) => s.key)));
    for (const name of ["Raw shark", "Coins", "Fire rune", "Something new"]) {
      expect(listed.has(cat(name))).toBe(true);
    }
  });

  it("finds alchables", () => {
    const base = { category: "gear/body", highAlch: 38400, gePrice: 37000, natureRunePrice: 100 };
    expect(isAlchable(base)).toBe(true);
    expect(isAlchable({ ...base, category: "other/misc" })).toBe(true);
    expect(isAlchable({ ...base, gePrice: 40000 })).toBe(false); // sells for more on the GE
    expect(isAlchable({ ...base, highAlch: 90, gePrice: 50 })).toBe(false); // not worth the nature rune
    expect(isAlchable({ ...base, gePrice: 0 })).toBe(false); // not on the GE
    expect(isAlchable({ ...base, category: "smithing/bars" })).toBe(false); // resources are kept
  });

  it("filters group items by category and subcategory", () => {
    Item.setCategories({ "gear/weapons": [4151], "herblore/herbs": [257] });
    expect(Item.category(995)).toBe("other/misc");

    const groupData = new GroupData();
    const whip = { id: 4151, name: "Abyssal whip", quantities: { a: 1 } };
    const ranarr = { id: 257, name: "Ranarr weed", quantities: { a: 1 } };
    const coins = { id: 995, name: "Coins", quantities: { a: 1 } };
    const visible = (item) => groupData.shouldItemBeVisible(item, [""], "@ALL");

    groupData.applyCategoryFilter("gear");
    expect([visible(whip), visible(ranarr), visible(coins)]).toEqual([true, false, false]);
    groupData.applyCategoryFilter("herblore/herbs");
    expect([visible(whip), visible(ranarr), visible(coins)]).toEqual([false, true, false]);
    groupData.applyCategoryFilter("herb"); // not a prefix match on partial words
    expect(visible(ranarr)).toBe(false);
    groupData.applyCategoryFilter("other");
    expect(visible(coins)).toBe(true);
    groupData.applyCategoryFilter("@ALL");
    expect(visible(whip)).toBe(true);

    // An item can be in two categories; the first is its main one.
    Item.setCategories({ "gear/legs": [12480], "other/clue-uniques": [12480] });
    const zamorakLegs = { id: 12480, name: "Zamorak d'hide chaps", quantities: { a: 1 } };
    expect(Item.category(12480)).toBe("gear/legs");
    groupData.applyCategoryFilter("gear/legs");
    expect(visible(zamorakLegs)).toBe(true);
    groupData.applyCategoryFilter("other/clue-uniques");
    expect(visible(zamorakLegs)).toBe(true);
  });

  it("filters group items to alchables using GE prices", () => {
    Item.setCategories({ "gear/body": [1127], "gear/weapons": [4151] });
    Item.itemDetails = { 1127: { highalch: 38400 }, 4151: { highalch: 72000 } };
    Item.gePrices = { 561: 100, 1127: 37000, 4151: 1500000 };
    const groupData = new GroupData();
    groupData.applyCategoryFilter("alchables");
    expect(
      groupData.shouldItemBeVisible({ id: 1127, name: "Rune platebody", quantities: { a: 1 } }, [""], "@ALL")
    ).toBe(true);
    expect(groupData.shouldItemBeVisible({ id: 4151, name: "Abyssal whip", quantities: { a: 1 } }, [""], "@ALL")).toBe(
      false
    );
  });
});
