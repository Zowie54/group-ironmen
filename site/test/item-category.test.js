import { describe, expect, it } from "vitest";
import { categorizeItem, isAlchable } from "../src/data/item-category";
import { GroupData } from "../src/data/group-data";
import { Item } from "../src/data/item";

const names = new Set(["uncut ruby", "ruby", "grimy ranarr weed", "ranarr weed", "raw shark", "shark"]);
const cat = (name, equipable = false) => categorizeItem(name, equipable, names);

describe("item categories", () => {
  it("puts anything wearable in gear", () => {
    expect(cat("Abyssal whip", true)).toBe("gear");
    expect(cat("Rune arrow", true)).toBe("gear");
  });

  it("finds raw resources", () => {
    for (const name of [
      "Raw shark",
      "Grimy ranarr weed",
      "Uncut ruby",
      "Iron ore",
      "Coal",
      "Yew logs",
      "Green dragonhide",
      "Ranarr seed",
      "Pure essence",
      "Potato",
      "Bear fur",
      "Unicorn horn",
    ]) {
      expect(cat(name)).toBe("raw");
    }
  });

  it("finds partly processed resources", () => {
    for (const name of [
      "Runite bar",
      "Oak plank",
      "Ranarr potion (unf)",
      "Yew longbow (u)",
      "Green dragon leather",
      "Ruby",
      "Ranarr weed",
      "Molten glass",
      "Fire orb",
      "Oak pyre logs",
      "Raw summer pie",
      "Magic sapling",
    ]) {
      expect(cat(name)).toBe("partial");
    }
  });

  it("finds processed goods", () => {
    for (const name of ["Prayer potion(4)", "Shark", "Blood rune", "Varrock teleport", "Summer pie"]) {
      expect(cat(name)).toBe("processed");
    }
  });

  it("leaves the rest in other", () => {
    for (const name of [
      "Coins",
      "Watering can(3)",
      "Burnt shark",
      "Dragon bones",
      "Infernal ashes",
      "Clue scroll (hard)",
    ]) {
      expect(cat(name)).toBe("other");
    }
  });

  it("filters group items by category", () => {
    Item.setCategories({ gear: [4151], raw: [383] });
    expect(Item.category(4151)).toBe("gear");
    expect(Item.category(995)).toBe("other");

    const groupData = new GroupData();
    const whip = { id: 4151, name: "Abyssal whip", quantities: { a: 1 } };
    const coins = { id: 995, name: "Coins", quantities: { a: 1 } };
    groupData.applyCategoryFilter("gear");
    expect(groupData.shouldItemBeVisible(whip, [""], "@ALL")).toBe(true);
    expect(groupData.shouldItemBeVisible(coins, [""], "@ALL")).toBe(false);
    groupData.applyCategoryFilter("other");
    expect(groupData.shouldItemBeVisible(coins, [""], "@ALL")).toBe(true);
    groupData.applyCategoryFilter("@ALL");
    expect(groupData.shouldItemBeVisible(whip, [""], "@ALL")).toBe(true);
  });

  it("finds alchables", () => {
    const base = { category: "gear", highAlch: 38400, gePrice: 37000, natureRunePrice: 100 };
    expect(isAlchable(base)).toBe(true);
    expect(isAlchable({ ...base, category: "other" })).toBe(true);
    expect(isAlchable({ ...base, gePrice: 40000 })).toBe(false); // sells for more on the GE
    expect(isAlchable({ ...base, highAlch: 90, gePrice: 50 })).toBe(false); // not worth the nature rune
    expect(isAlchable({ ...base, gePrice: 0 })).toBe(false); // not on the GE
    expect(isAlchable({ ...base, category: "partial" })).toBe(false); // resources are kept
  });

  it("filters group items to alchables using GE prices", () => {
    Item.setCategories({ gear: [1127, 4151] });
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
