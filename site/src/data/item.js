import { utility } from "../utility";
import { pubsub } from "./pubsub";
import { api } from "./api";
import { DEFAULT_CATEGORY, isAlchable, NATURE_RUNE_ID } from "./item-category";
import { categoryEdits } from "./category-edits";

export class Item {
  constructor(id, quantity) {
    if (typeof id === "string") {
      this.id = parseInt(id);
    } else {
      this.id = id;
    }
    this.quantity = quantity;
    this.visible = true;
  }

  static imageUrl(itemId, quantity) {
    const itemDetails = Item.itemDetails[itemId];
    let imageId = itemDetails.id;
    if (itemDetails.stacks) {
      for (const stack of itemDetails.stacks) {
        if (quantity >= stack.count) {
          imageId = stack.id;
        }
      }
    }
    return `/icons/items/${imageId}.webp`;
  }

  static itemName(itemId) {
    return Item.itemDetails[itemId].name;
  }

  static shortQuantity(quantity) {
    return utility.formatShortQuantity(quantity);
  }

  static veryShortQuantity(quantity) {
    return utility.formatVeryShortQuantity(quantity);
  }

  get imageUrl() {
    return Item.imageUrl(this.id, this.quantity);
  }

  get shortQuantity() {
    return Item.shortQuantity(this.quantity);
  }

  get veryShortQuantity() {
    return Item.veryShortQuantity(this.quantity);
  }

  get name() {
    return Item.itemDetails[this.id].name;
  }

  get wikiLink() {
    return `https://oldschool.runescape.wiki/w/Special:Lookup?type=item&id=${this.id}`;
  }

  get highAlch() {
    return Item.itemDetails[this.id].highalch;
  }

  get gePrice() {
    return Item.gePrices[this.id] || 0;
  }

  isValid() {
    return this.id > 0;
  }

  isRunePouch() {
    return this.quantity === 1 && (this.id === 12791 || this.id === 27281);
  }

  static parseItemData(data) {
    const result = [];
    for (let i = 0; i < data.length; ++i) {
      if (data[i].id <= 0) {
        result.push(new Item(0, 0));
        continue;
      }

      if (!Item.itemDetails[data[i].id]) {
        console.warn(`Unrecognized item id: ${data[i].id}`);
        result.push(new Item(0, 0));
        continue;
      }

      const item = new Item(data[i].id, data[i].quantity);
      result.push(item);
    }

    return result;
  }

  static async loadItems() {
    const [response] = await Promise.all([fetch("/data/item_data.json"), Item.loadCategories(), Item.loadEquipment()]);
    Item.itemDetails = await response.json();
    for (const [itemId, itemDetails] of Object.entries(Item.itemDetails)) {
      const stacks = itemDetails.stacks;
      itemDetails.stacks = stacks ? stacks.map((stack) => ({ id: stack[1], count: stack[0] })) : null;
      itemDetails.id = itemId;
    }

    pubsub.publish("item-data-loaded");
  }

  // { id: [slot, ...stats] }, see EQUIPMENT_STATS in best-in-slot.js.
  static async loadEquipment() {
    Item.equipment = {};
    try {
      const response = await fetch("/data/item_equipment.json");
      Item.equipment = await response.json();
    } catch (err) {
      console.warn("Could not load item equipment stats", err);
    }
  }

  static async loadCategories() {
    Item.categories = {};
    try {
      const response = await fetch("/data/item_categories.json");
      Item.setCategories(await response.json());
    } catch (err) {
      console.warn("Could not load item categories", err);
    }
  }

  // data is { "category/subcategory": [item ids] }. An item can be listed
  // under more than one key (clue uniques are also gear); the first is its
  // main category. Items not listed are DEFAULT_CATEGORY.
  static setCategories(data) {
    Item.categories = {};
    for (const [category, ids] of Object.entries(data)) {
      for (const id of ids) {
        if (!Item.categories[id]) Item.categories[id] = [];
        Item.categories[id].push(category);
      }
    }
  }

  static category(itemId) {
    return Item.categoriesOf(itemId)[0] || DEFAULT_CATEGORY;
  }

  // The item's categories as shipped, before the group's changes.
  static defaultCategoriesOf(itemId) {
    return Item.categories?.[itemId] || [DEFAULT_CATEGORY];
  }

  // The item's categories with the group's changes (see category-edits.js).
  static categoriesOf(itemId) {
    return categoryEdits.apply(itemId, Item.defaultCategoriesOf(itemId));
  }

  static isAlchable(itemId) {
    return isAlchable({
      category: Item.category(itemId),
      highAlch: Item.itemDetails?.[itemId]?.highalch,
      gePrice: Item.gePrices?.[itemId],
      natureRunePrice: Item.gePrices?.[NATURE_RUNE_ID],
    });
  }

  static async loadGePrices() {
    const response = await api.getGePrices();
    Item.gePrices = await response.json();
  }

  static randomItem(quantity = null) {
    const keys = Object.keys(Item.itemDetails);
    const key = keys[(keys.length * Math.random()) << 0];
    const item = Item.itemDetails[key];
    return [item.id, quantity ? quantity : Math.round(Math.random() * 100000 + 1)];
  }

  static randomItems(count, quantity) {
    let result = [];
    for (let i = 0; i < count; ++i) {
      result.push(...Item.randomItem(quantity));
    }
    return result;
  }
}
