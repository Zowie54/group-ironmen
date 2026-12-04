import { BaseElement } from "../base-element/base-element";
import { groupData } from "../data/group-data";
import quickselect from "../quick-select";
import { ALCHABLES, BEST_IN_SLOT, ITEM_CATEGORIES } from "../data/item-category";
import { alchBlacklist } from "../data/alch-blacklist";
import { api } from "../data/api";
import { itemTags, TAG_FILTER_PREFIX } from "../data/item-tags";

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
    this.tagOptions = document.querySelector(".items-page__tag-options");
    this.renderTagOptions();
    this.categoryFilter.value = groupData.categoryFilter.startsWith(TAG_FILTER_PREFIX)
      ? groupData.categoryFilter
      : category;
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
    this.deleteTagButton = document.querySelector(".items-page__delete-tag");
    this.tagPopover = document.querySelector(".items-page__tag-popover");
    this.tagPopoverList = document.querySelector(".items-page__tag-popover-list");
    this.tagPopoverInput = document.querySelector(".items-page__tag-popover-input");
    this.tagPopoverStatus = document.querySelector(".items-page__tag-popover-status");
    this.eventListener(this.pageTarget, "click", this.handleTagButtonClick.bind(this));
    this.eventListener(this.deleteTagButton, "click", this.handleDeleteTag.bind(this));
    this.eventListener(this.tagPopoverList, "change", this.handleTagToggle.bind(this));
    this.eventListener(
      document.querySelector(".items-page__tag-popover-new"),
      "submit",
      this.handleNewTag.bind(this),
      // Listeners are passive by default, which would ignore preventDefault.
      { passive: false }
    );
    this.eventListener(document.querySelector(".items-page__tag-popover-close"), "click", () => this.closeTagPopover());
    this.eventListener(document, "click", (evt) => {
      // A click outside the popover closes it.
      if (this.tagPopover.hidden || this.tagPopover.contains(evt.target)) return;
      if (evt.target.closest(".inventory-item__tag-button")) return;
      this.closeTagPopover();
    });
    this.eventListener(document, "keydown", (evt) => {
      if (evt.key === "Escape") this.closeTagPopover();
    });
    this.subscribe("item-tags-updated", this.handleTagsUpdated.bind(this));
    this.renderDeleteTagButton();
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
    groupData.applyCategoryFilter(filter);
    this.renderBlacklist();
    this.renderDeleteTagButton();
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

  // Loads the group's shared blacklist and tags once the API has the group's
  // login, which is not yet the case when the page first connects.
  connectBlacklist() {
    if (!api.groupName) return;
    if (alchBlacklist.groupName !== api.groupName) {
      alchBlacklist.groupName = api.groupName;
      alchBlacklist.connect({
        load: () => api.getAlchBlacklist(),
        save: (entries) => api.setAlchBlacklist(entries),
      });
    }
    if (itemTags.groupName !== api.groupName) {
      itemTags.groupName = api.groupName;
      itemTags.connect({
        load: () => api.getItemTags(),
        save: (tag) => api.setItemTag(tag),
        remove: (name) => api.deleteItemTag(name),
      });
    }
  }

  renderTagOptions() {
    const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const names = itemTags.names();
    this.tagOptions.innerHTML = names.length
      ? names.map((name) => `<option value="${escape(TAG_FILTER_PREFIX + name)}">${escape(name)}</option>`).join("")
      : '<option disabled value="">No tags yet: use "+ Tag" on an item</option>';
  }

  // "Delete tag" shows while a tag is the filter. The first click asks to
  // confirm.
  renderDeleteTagButton() {
    const showing = groupData.categoryFilter.startsWith(TAG_FILTER_PREFIX);
    this.deleteTagButton.hidden = !showing;
    this.deleteTagButton.dataset.confirm = "";
    this.deleteTagButton.textContent = "Delete tag";
  }

  handleDeleteTag() {
    const name = groupData.categoryFilter.slice(TAG_FILTER_PREFIX.length);
    if (!this.deleteTagButton.dataset.confirm) {
      this.deleteTagButton.dataset.confirm = "1";
      this.deleteTagButton.textContent = `Delete "${name}" for everyone? Click again`;
      return;
    }
    itemTags.deleteTag(name);
  }

  handleTagsUpdated() {
    const filter = groupData.categoryFilter;
    this.renderTagOptions();
    if (filter.startsWith(TAG_FILTER_PREFIX)) {
      if (itemTags.tags.has(filter.slice(TAG_FILTER_PREFIX.length))) {
        this.categoryFilter.value = filter;
        this.applyCategoryFilter(filter);
      } else {
        this.categoryFilter.value = "@ALL";
        this.handleCategoryFilterChange();
      }
    } else {
      // Redraw the cards so their tag labels are current.
      this.maybeRenderPage(this.currentPage, true);
    }
    if (!this.tagPopover.hidden) this.renderTagPopover();
  }

  handleTagButtonClick(evt) {
    const button = evt.target.closest(".inventory-item__tag-button");
    if (!button) return;
    const card = button.closest("inventory-item");
    this.tagPopoverItemId = Number(card.getAttribute("item-id"));
    this.tagPopoverItemName = card.querySelector(".inventory-item__name")?.textContent.trim() || "";
    this.renderTagPopover();
    this.tagPopover.hidden = false;
    const rect = button.getBoundingClientRect();
    const width = this.tagPopover.offsetWidth;
    const height = this.tagPopover.offsetHeight;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = rect.bottom + 4;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 4) : below;
    this.tagPopover.style.left = `${left}px`;
    this.tagPopover.style.top = `${top}px`;
    this.tagPopoverInput.focus();
  }

  closeTagPopover() {
    if (this.tagPopover) this.tagPopover.hidden = true;
  }

  renderTagPopover() {
    const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const id = this.tagPopoverItemId;
    this.tagPopover.querySelector(".items-page__tag-popover-title").textContent = this.tagPopoverItemName;
    const names = itemTags.names();
    this.tagPopoverList.innerHTML = names.length
      ? names
          .map(
            // The site styles checkboxes through the label right after them.
            (name, i) =>
              `<div><input type="checkbox" id="tag-popover-${i}" data-tag="${escape(name)}" ${
                itemTags.has(name, id) ? "checked" : ""
              }/><label for="tag-popover-${i}">${escape(name)}</label></div>`
          )
          .join("")
      : "<span>No tags yet. Make one below.</span>";
    this.tagPopoverStatus.textContent =
      itemTags.error ||
      (itemTags.shared ? "Tags are shared with your whole group." : "Tags are saved in this browser only.");
  }

  handleTagToggle(evt) {
    const box = evt.target.closest("input[data-tag]");
    if (box) itemTags.setTagged(box.dataset.tag, this.tagPopoverItemId, box.checked);
  }

  handleNewTag(evt) {
    evt.preventDefault();
    itemTags.create(this.tagPopoverInput.value, this.tagPopoverItemId);
    this.tagPopoverInput.value = "";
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
    this.connectBlacklist();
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
