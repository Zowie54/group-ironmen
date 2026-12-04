import { BaseElement } from "../base-element/base-element";
import { itemTags } from "../data/item-tags";
import { categoryEdits, EDITABLE_SUBCATEGORIES } from "../data/category-edits";
import { Item } from "../data/item";

export class InventoryItem extends BaseElement {
  constructor() {
    super();
  }

  connectedCallback() {
    super.connectedCallback();
    const itemId = this.getAttribute("item-id");
    this.showIndividualItemPrices = this.hasAttribute("individual-prices");
    this.playerFilter = this.getAttribute("player-filter");
    this.isPotionStorage = this.hasAttribute("potion-storage");

    const updateTopic = this.isPotionStorage ? `potion-storage-item-update:${itemId}` : `item-update:${itemId}`;

    const top = this.offsetTop;
    const bottomOfPage = document.body.clientHeight;
    if (top < bottomOfPage) {
      this.subscribe(updateTopic, this.handleUpdatedItem.bind(this));
    } else {
      this.intersectionObserver = new IntersectionObserver((entries) => {
        for (const x of entries) {
          if (x.isIntersecting && x.target === this) {
            this.intersectionObserver.disconnect();
            this.subscribe(updateTopic, this.handleUpdatedItem.bind(this));
            return;
          }
        }
      }, {});
      this.intersectionObserver.observe(this);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.intersectionObserver) {
      this.intersectionObserver.disconnect();
    }
  }

  /* eslint-disable no-unused-vars */
  html() {
    const item = this.item;
    let playerHtml = "";
    const totalQuantity = this.quantity;

    if (this.playerFilter) {
      playerHtml = this.playerHtml(this.playerFilter);
    } else {
      for (const [playerName, quantity] of Object.entries(item.quantities)) {
        if (quantity === 0) continue;
        playerHtml += this.playerHtml(playerName);
      }
    }

    // Item names open the item history page. Potion storage cards count doses,
    // which item history does not track, so they keep the wiki link.
    const nameLink = this.isPotionStorage
      ? `<a class="rstext" href="${item.wikiLink}" target="_blank">${item.name}</a>`
      : `<men-link class="rstext" link-href="/group/item-history?id=${item.id}">${item.name}</men-link>`;
    const badge = this.isPotionStorage ? '<span class="inventory-item__badge">Potion storage</span>' : "";
    const quantityLabel = this.isPotionStorage ? "Doses" : "Quantity";
    const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    // Subcategories show as tags too, styled apart from the group's own.
    const categoryTags = Item.categoriesOf(item.id)
      .filter((key) => EDITABLE_SUBCATEGORIES.has(key))
      .map(
        (key) =>
          `<span class="inventory-item__tag inventory-item__tag--category" title="${escape(
            categoryEdits.label(key.split("/")[0])
          )}">${escape(categoryEdits.label(key))}</span>`
      );
    const groupTags = itemTags.tagsFor(item.id).map((tag) => `<span class="inventory-item__tag">${escape(tag)}</span>`);
    const tagsHtml = [...categoryTags, ...groupTags].join("");

    return `{{inventory-item.html}}`;
  }
  /* eslint-enable no-unused-vars */

  playerHtml(playerName) {
    const quantity = this.item.quantities[playerName];
    const totalQuantity = this.quantity;
    const quantityPercent = Math.round((quantity / totalQuantity) * 100);
    return `
<span class="${quantity === 0 ? "inventory-item__no-quantity" : ""}">${playerName}</span>
<span>${quantity.toLocaleString()}</span>
<div class="inventory-item__quantity-bar"
     style="transform: scaleX(${quantityPercent}%); background: hsl(${quantityPercent}, 100%, 40%);">
</div>
`;
  }

  handleUpdatedItem(item) {
    this.item = item;
    this.render();
    this.classList.add("rendered");
  }

  get quantity() {
    if (this.playerFilter) {
      return this.item.quantities[this.playerFilter];
    }

    return this.item.quantity;
  }

  get highAlch() {
    const highAlch = this.item.highAlch;
    if (highAlch === 0) return "N/A";

    if (this.showIndividualItemPrices) {
      return highAlch.toLocaleString() + "gp";
    }

    return (this.quantity * highAlch).toLocaleString() + "gp";
  }

  get gePrice() {
    const gePrice = this.item.gePrice;
    if (gePrice === 0) return "N/A";

    if (this.showIndividualItemPrices) {
      return gePrice.toLocaleString() + "gp";
    }

    return (this.quantity * gePrice).toLocaleString() + "gp";
  }
}
customElements.define("inventory-item", InventoryItem);
