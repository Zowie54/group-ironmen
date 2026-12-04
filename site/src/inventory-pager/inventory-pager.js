import { BaseElement } from "../base-element/base-element";
import { groupData } from "../data/group-data";
import quickselect from "../quick-select";
import { ALCHABLES, BEST_IN_SLOT, ITEM_CATEGORIES } from "../data/item-category";
import { alchBlacklist } from "../data/alch-blacklist";
import { api } from "../data/api";

export class InventoryPager extends BaseElement {
  constructor() {
    super();
    this.pageLimit = 200;
    this.currentPage = 1;
    this.numberOfItems = 0;
    this.compare = this.compareOnQuantity.bind(this);
  }

  connectedCallback() {
    super.connectedCallback();
    this.pageTarget = document.querySelector(".items-page__list");
    this.sortTarget = document.querySelector(".items-page__sort");
    this.itemCount = document.querySelector(".items-page__item-count");
    this.totalGeValue = document.querySelector(".items-page__total-ge-price");
    this.totalHaValue = document.querySelector(".items-page__total-ha-price");
    this.searchElement = document.querySelector(".items-page__search");
    this.showIndividualPricesInput = document.querySelector("#items-page__individual-items");
    this.showIndividualPrices = this.showIndividualPricesInput.checked;
    this.playerFilter = document.querySelector(".items-page__player-filter");
    this.categoryFilter = document.querySelector(".items-page__category-filter");
    this.subcategoryFilter = document.querySelector(".items-page__subcategory-filter");
    this.subcategoryContainer = document.querySelector(".items-page__subcategory-container");
    const [category] = groupData.categoryFilter.split("/");
    this.categoryFilter.value = category;
    this.updateSubcategoryOptions(groupData.categoryFilter);
    this.eventListener(this.searchElement, "input", this.handleSearch.bind(this));
    this.eventListener(this.sortTarget, "change", this.handleSortChange.bind(this));
    this.eventListener(this, "click", this.handleClick.bind(this));
    this.eventListener(this.showIndividualPricesInput, "change", this.handleIndividualPricesChange.bind(this));
    this.eventListener(this.playerFilter, "change", this.handlePlayerFilterChange.bind(this));
    this.eventListener(this.categoryFilter, "change", this.handleCategoryFilterChange.bind(this));
    this.eventListener(this.subcategoryFilter, "change", this.handleSubcategoryFilterChange.bind(this));
    this.blacklistToggle = document.querySelector(".items-page__blacklist-toggle");
    this.blacklistPanel = document.querySelector(".items-page__blacklist");
    this.blacklistEntries = document.querySelector(".items-page__blacklist-entries");
    this.blacklistInput = document.querySelector(".items-page__blacklist-input");
    this.blacklistStatus = document.querySelector(".items-page__blacklist-status");
    this.eventListener(this.blacklistToggle, "click", this.toggleBlacklist.bind(this));
    this.eventListener(
      document.querySelector(".items-page__blacklist-add"),
      "submit",
      this.handleBlacklistAdd.bind(this),
      // Listeners are passive by default, which would ignore preventDefault.
      { passive: false }
    );
    this.eventListener(document.querySelector(".items-page__blacklist-reset"), "click", () => alchBlacklist.reset());
    this.eventListener(this.blacklistEntries, "click", this.handleBlacklistRemove.bind(this));
    this.subscribe("alch-blacklist-updated", this.handleBlacklistUpdated.bind(this));
    this.renderBlacklist();
    this.subscribe("items-updated", this.handleUpdatedItems.bind(this));

    this.searchElement.searchInput.value = groupData.textFilter;
  }

  /* eslint-disable no-unused-vars */
  html() {
    let pageButtonsHtml = "";
    const numberOfPages = this.numberOfPages;
    for (let i = 0; i < numberOfPages; ++i) {
      const active = i === this.currentPage - 1 ? "active" : "";
      pageButtonsHtml += `<button class="${active} inventory-pager__button men-button">${i + 1}</button>`;
    }
    return `{{inventory-pager.html}}`;
  }
  /* eslint-enable no-unused-vars */

  render() {
    super.render();
    if (this.numberOfItems !== undefined) {
      this.itemCount.innerHTML = this.numberOfItems.toLocaleString();
    }
  }

  handlePlayerFilterChange() {
    const player = this.playerFilter.value;
    groupData.applyPlayerFilter(player);
    this.maybeRenderPage(this.currentPage, true);
    this.render();
  }

  handleCategoryFilterChange() {
    const category = this.categoryFilter.value;
    this.updateSubcategoryOptions(category);
    this.applyCategoryFilter(category);
  }

  handleSubcategoryFilterChange() {
    const subcategory = this.subcategoryFilter.value;
    this.applyCategoryFilter(subcategory === "@ALL" ? this.categoryFilter.value : subcategory);
  }

  applyCategoryFilter(filter) {
    this.renderBlacklist();
    groupData.applyCategoryFilter(filter);
    this.maybeRenderPage(this.currentPage, true);
    this.render();
  }

  toggleBlacklist() {
    const open = this.blacklistPanel.hidden;
    this.blacklistPanel.hidden = !open;
    this.blacklistToggle.setAttribute("aria-expanded", String(open));
    if (open) this.blacklistInput.focus();
  }

  handleBlacklistAdd(evt) {
    evt.preventDefault();
    alchBlacklist.add(this.blacklistInput.value);
    this.blacklistInput.value = "";
  }

  handleBlacklistRemove(evt) {
    const button = evt.target.closest("[data-entry]");
    if (button) alchBlacklist.remove(button.dataset.entry);
  }

  handleBlacklistUpdated() {
    this.renderBlacklist();
    if (groupData.categoryFilter === ALCHABLES.key) this.applyCategoryFilter(ALCHABLES.key);
  }

  // Loads the group's shared list the first time Alchables is used for a
  // group (the API has the group's login by then).
  connectBlacklist() {
    if (!api.groupName || alchBlacklist.groupName === api.groupName) return;
    alchBlacklist.groupName = api.groupName;
    alchBlacklist.connect({
      load: () => api.getAlchBlacklist(),
      save: (entries) => api.setAlchBlacklist(entries),
    });
  }

  // The blacklist button only shows with the Alchables filter.
  renderBlacklist() {
    const showing = this.categoryFilter.value === ALCHABLES.key;
    if (showing) this.connectBlacklist();
    this.blacklistToggle.hidden = !showing;
    if (!showing) {
      this.blacklistPanel.hidden = true;
      this.blacklistToggle.setAttribute("aria-expanded", "false");
    }
    this.blacklistToggle.querySelector(".items-page__blacklist-count").textContent = alchBlacklist.entries.length;
    this.blacklistStatus.textContent =
      alchBlacklist.error ||
      (alchBlacklist.shared
        ? "Shared with your whole group."
        : "Saved in this browser only. This server can't share the list with your group yet.");
    const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    this.blacklistEntries.innerHTML = alchBlacklist.entries.length
      ? alchBlacklist.entries
          .map(
            (entry) =>
              `<li><span>${escape(entry)}</span><button class="men-button" type="button" data-entry="${escape(
                entry
              )}" aria-label="Remove ${escape(entry)}">✕</button></li>`
          )
          .join("")
      : "<li>Nothing blacklisted.</li>";
  }

  // Fills the subcategory dropdown for the chosen category, or hides it when
  // the category has none (All, Alchables).
  updateSubcategoryOptions(filter) {
    const [categoryKey] = filter.split("/");
    const category = ITEM_CATEGORIES.find((c) => c.key === categoryKey);
    this.subcategoryContainer.hidden = !category;
    if (!category) {
      this.subcategoryFilter.innerHTML = "";
      return;
    }

    this.subcategoryFilter.innerHTML = [
      `<option value="@ALL">All ${category.label}</option>`,
      ...category.subs.map(({ key, label }) => `<option value="${key}">${label}</option>`),
    ].join("");
    this.subcategoryFilter.value = filter.includes("/") ? filter : "@ALL";
  }

  handleIndividualPricesChange() {
    this.showIndividualPrices = this.showIndividualPricesInput.checked;
    this.maybeRenderPage(this.currentPage, true);
    this.render();
  }

  handleSearch() {
    const inputText = this.searchElement.value.trim().toLowerCase();
    groupData.applyTextFilter(inputText);
    this.maybeRenderPage(this.currentPage);
    this.render();
  }

  handleSortChange() {
    const selectedSort = this.sortTarget.value;
    if (selectedSort === "totalquantity") {
      this.compare = this.compareOnQuantity.bind(this);
    } else if (selectedSort === "highalch") {
      this.compare = this.compareOnHighAlch.bind(this);
    } else if (selectedSort === "geprice") {
      this.compare = this.compareOnGePrice.bind(this);
    } else if (selectedSort === "alphabetical") {
      this.compare = this.compareAlphabetical.bind(this);
    }

    this.maybeRenderPage(this.currentPage);
    this.render();
  }

  handleClick(evt) {
    const target = evt.target;
    if (target.classList.contains("inventory-pager__button")) {
      const pageNumber = parseInt(target.innerText);
      this.currentPage = pageNumber;
      this.maybeRenderPage(pageNumber);
      this.render();
    }
  }

  compareOnQuantity(a, b) {
    const diff = this.itemQuantity(b) - this.itemQuantity(a);
    if (diff !== 0) return diff;
    return this.sourceTieBreaker(a, b);
  }

  compareOnHighAlch(a, b) {
    let diff;
    if (this.showIndividualPrices) {
      diff = b.highAlch - a.highAlch;
    } else {
      diff = this.itemQuantity(b) * b.highAlch - this.itemQuantity(a) * a.highAlch;
    }
    if (diff !== 0) return diff;
    return this.sourceTieBreaker(a, b);
  }

  compareOnGePrice(a, b) {
    let diff;
    if (this.showIndividualPrices) {
      diff = b.gePrice - a.gePrice;
    } else {
      diff = this.itemQuantity(b) * b.gePrice - this.itemQuantity(a) * a.gePrice;
    }
    if (diff !== 0) return diff;
    return this.sourceTieBreaker(a, b);
  }

  compareAlphabetical(a, b) {
    const diff = a.name.localeCompare(b.name);
    if (diff !== 0) return diff;
    return this.sourceTieBreaker(a, b);
  }

  sourceTieBreaker(a, b) {
    const aSource = a.source || "normal";
    const bSource = b.source || "normal";
    if (aSource !== bSource) return aSource.localeCompare(bSource);
    return a.id - b.id;
  }

  handleUpdatedItems() {
    const previousItemCount = this.numberOfItems;
    this.maybeRenderPage(this.currentPage);

    if (this.numberOfItems !== previousItemCount) {
      this.render();
    }
  }

  maybeRenderPage(pageNumber, forceRender = false) {
    const previousPageItems = this.pageItems;

    const items = [...Object.values(groupData.groupItems), ...Object.values(groupData.potionStorageItems)].filter(
      (item) => item.visible
    );
    this.numberOfPages = Math.floor(items.length / this.pageLimit);
    this.numberOfItems = items.length;
    if (items.length - this.pageLimit * this.numberOfPages > 0) this.numberOfPages++;
    if (this.currentPage > this.numberOfPages) {
      this.currentPage = 1;
    }
    const newPageItems = this.getPage(this.currentPage, items);

    if (forceRender || this.pageUpdated(previousPageItems, newPageItems)) {
      this.pageItems = newPageItems;
      this.renderPage(newPageItems);
    }

    this.updateItemValues();
  }

  pageUpdated(previous, current) {
    if (previous === undefined) return true;
    if (previous.length !== current.length) return true;

    for (let i = 0; i < current.length; ++i) {
      if (current[i].id !== previous[i].id) return true;
      const curSource = current[i].source || "normal";
      const prevSource = previous[i].source || "normal";
      if (curSource !== prevSource) return true;
    }
    return false;
  }

  getPage(pageNumber, items) {
    const compare = this.compare;
    for (let i = 0; i < pageNumber; ++i) {
      if (items.length <= this.pageLimit) break;
      quickselect(items, this.pageLimit, 0, items.length - 1, compare);

      if (i !== pageNumber - 1) {
        items = items.slice(this.pageLimit, items.length);
      }
    }

    items = items.slice(0, this.pageLimit);
    items.sort(compare);
    return items;
  }

  renderPage(page) {
    let items = "";
    for (const item of page) {
      const potionAttr = item.source === "potion-storage" ? "potion-storage" : "";
      // Hovering a best-in-slot item names the stats that put it there.
      const bisStats = groupData.categoryFilter === BEST_IN_SLOT ? groupData.bestInSlot().get(item.id) : null;
      const titleAttr = bisStats ? `title="Best in slot for: ${bisStats.join(", ")}"` : "";
      items += `
<inventory-item item-id="${item.id}"
                class="rsborder rsbackground"
                ${this.showIndividualPrices ? "individual-prices" : ""}
                ${groupData.playerFilter !== "@ALL" ? `player-filter="${groupData.playerFilter}"` : ""}
                ${potionAttr}
                ${titleAttr}>
</inventory-item>
`;
    }

    this.pageTarget.innerHTML = items;
  }

  updateItemValues() {
    let totalGeValue = 0;
    let totalHaValue = 0;
    const allItems = [...Object.values(groupData.groupItems), ...Object.values(groupData.potionStorageItems)];
    for (const item of allItems) {
      if (item.visible) {
        const quantity = this.itemQuantity(item);
        totalGeValue += item.gePrice * quantity;
        totalHaValue += item.highAlch * quantity;
      }
    }

    this.totalGeValue.innerHTML = totalGeValue.toLocaleString();
    this.totalHaValue.innerHTML = totalHaValue.toLocaleString();
  }

  itemQuantity(item) {
    if (groupData.playerFilter !== "@ALL") {
      return item.quantities[groupData.playerFilter];
    }

    return item.quantity;
  }
}
customElements.define("inventory-pager", InventoryPager);
