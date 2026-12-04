import { BaseElement } from "../base-element/base-element";
import { groupData } from "../data/group-data";
import quickselect from "../quick-select";
import { ALCHABLES_TAG, BEST_IN_SLOT, pickAlchables, splitTagName, starterTags } from "../data/item-category";
import { Item } from "../data/item";
import { api } from "../data/api";
import { itemTags, TAG_FILTER_PREFIX } from "../data/item-tags";

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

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
    this.renderTagOptions();
    this.eventListener(this.searchElement, "input", this.handleSearch.bind(this));
    this.eventListener(this.sortTarget, "change", this.handleSortChange.bind(this));
    this.eventListener(this, "click", this.handleClick.bind(this));
    this.eventListener(this.showIndividualPricesInput, "change", this.handleIndividualPricesChange.bind(this));
    this.eventListener(this.playerFilter, "change", this.handlePlayerFilterChange.bind(this));
    this.eventListener(this.categoryFilter, "change", this.handleCategoryFilterChange.bind(this));
    this.deleteTagButton = document.querySelector(".items-page__delete-tag");
    this.renameButton = document.querySelector(".items-page__rename");
    this.renameForm = document.querySelector(".items-page__rename-form");
    this.renameInput = document.querySelector(".items-page__rename-input");
    this.filterError = document.querySelector(".items-page__filter-error");
    this.tagPopover = document.querySelector(".items-page__tag-popover");
    this.tagPopoverList = document.querySelector(".items-page__tag-popover-list");
    this.tagPopoverInput = document.querySelector(".items-page__tag-popover-input");
    this.tagPopoverStatus = document.querySelector(".items-page__tag-popover-status");
    this.eventListener(this.pageTarget, "click", this.handleTagButtonClick.bind(this));
    this.eventListener(this.deleteTagButton, "click", this.handleDeleteTag.bind(this));
    this.eventListener(this.tagPopoverList, "change", this.handleTagToggle.bind(this));
    this.eventListener(this.tagPopoverInput, "input", () => this.filterTagPopover());
    this.eventListener(this.renameButton, "click", this.handleRenameClick.bind(this));
    this.eventListener(this.renameForm, "submit", this.handleRename.bind(this), { passive: false });
    this.eventListener(document.querySelector(".items-page__rename-cancel"), "click", () => this.closeRenameForm());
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
      if (evt.key === "Escape") {
        this.closeTagPopover();
        this.closeRenameForm();
      }
    });
    this.subscribe("item-tags-updated", this.handleTagsUpdated.bind(this));
    this.renderFilterActions();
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
    this.applyCategoryFilter(this.categoryFilter.value);
  }

  applyCategoryFilter(filter) {
    groupData.applyCategoryFilter(filter);
    this.closeRenameForm();
    this.renderFilterActions();
    this.maybeRenderPage(this.currentPage, true);
    this.render();
  }

  // Loads the group's shared tags once the API has the group's login, which
  // is not yet the case when the page first connects.
  connectTags() {
    const group = this.tagsGroup();
    if (!group) return;
    if (itemTags.groupName !== group) {
      itemTags.groupName = group;
      itemTags
        .connect({
          load: () => api.getItemTags(),
          save: (tag) => api.setItemTag(tag),
          remove: (name) => api.deleteItemTag(name),
        })
        .then(() => this.maybeMakeStarterTags())
        .then(() => this.maybeMakeAlchablesTag());
    }
  }

  // A group without an Alchables tag gets one, once, holding the items that
  // are worth alching right now (see pickAlchables). After that it is a
  // normal tag. Remembered per browser so a deleted tag stays deleted.
  // The demo has no group name, so its tags live in this browser under "@EXAMPLE".
  tagsGroup() {
    return api.groupName || (api.exampleDataEnabled ? "@EXAMPLE" : null);
  }

  // The site used to sort items into fixed categories. Now each group gets
  // those as tags instead ("Herblore: Herbs & unfinished"), made once, which
  // it then edits like any other tag. Tags the group already has by those
  // names are left alone.
  async maybeMakeStarterTags() {
    if (!itemTags.connected || !Item.categoryLists) return;
    const doneKey = `starterTagsMade:${this.tagsGroup()}`;
    try {
      if (localStorage.getItem(doneKey)) return;
      localStorage.setItem(doneKey, "1");
    } catch (err) {
      // No storage: make them anyway; existing tags are skipped below.
    }
    for (const tag of starterTags(Item.categoryLists)) {
      if (!itemTags.find(tag.name)) await itemTags.saveTag(tag.name, new Set(tag.ids));
    }
  }

  maybeMakeAlchablesTag() {
    if (!itemTags.connected || itemTags.find(ALCHABLES_TAG)) return;
    const items = Object.values(groupData.groupItems);
    if (items.length === 0 || Object.keys(Item.gePrices || {}).length === 0) return;
    const doneKey = `alchablesTagMade:${this.tagsGroup()}`;
    try {
      if (localStorage.getItem(doneKey)) return;
      localStorage.setItem(doneKey, "1");
    } catch (err) {
      // No storage: make the tag anyway.
    }
    itemTags.saveTag(ALCHABLES_TAG, new Set(pickAlchables(items, (id) => Item.isAlchable(id))));
  }

  // The filter: all items, best in slot, then the group's tags. Tags named
  // "Group: Name" (the starter tags, or any the group names that way) are
  // listed under their group.
  renderTagOptions() {
    const groups = new Map();
    for (const name of itemTags.names()) {
      const { group, short } = splitTagName(name);
      const label = group || "Your tags";
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(`<option value="${escape(TAG_FILTER_PREFIX + name)}">${escape(short)}</option>`);
    }
    // Ungrouped tags go last.
    const ungrouped = groups.get("Your tags");
    groups.delete("Your tags");
    if (ungrouped) groups.set("Your tags", ungrouped);
    const tagGroups = [...groups]
      .map(([label, options]) => `<optgroup label="${escape(label)}">${options.join("")}</optgroup>`)
      .join("");
    const selected = groupData.categoryFilter;
    this.categoryFilter.innerHTML = `
<option value="@ALL">All items</option>
<option value="${BEST_IN_SLOT}">Best in slot (group)</option>
${tagGroups || '<option disabled value="">No tags yet: use "+ Tag" on an item</option>'}`;
    this.categoryFilter.value = selected;
  }

  // Rename and Delete show while a tag is the filter. Delete asks to confirm.
  renderFilterActions() {
    const tag = this.filterTag();
    this.renameButton.hidden = !tag || !this.renameForm.hidden;
    this.deleteTagButton.hidden = !tag;
    this.deleteTagButton.dataset.confirm = "";
    this.deleteTagButton.textContent = "Delete tag";
    this.filterError.hidden = !itemTags.error;
    this.filterError.textContent = itemTags.error || "";
  }

  filterTag() {
    const filter = groupData.categoryFilter;
    return filter.startsWith(TAG_FILTER_PREFIX) ? filter.slice(TAG_FILTER_PREFIX.length) : null;
  }

  handleDeleteTag() {
    const name = this.filterTag();
    if (!name) return;
    if (!this.deleteTagButton.dataset.confirm) {
      this.deleteTagButton.dataset.confirm = "1";
      this.deleteTagButton.textContent = `Delete "${name}" for everyone? Click again`;
      return;
    }
    itemTags.deleteTag(name);
  }

  handleRenameClick() {
    const name = this.filterTag();
    if (!name) return;
    this.renameInput.value = name;
    this.renameForm.hidden = false;
    this.renameButton.hidden = true;
    this.renameInput.focus();
    this.renameInput.select();
  }

  closeRenameForm() {
    if (!this.renameForm || this.renameForm.hidden) return;
    this.renameForm.hidden = true;
    this.renderFilterActions();
  }

  async handleRename(evt) {
    evt.preventDefault();
    const name = this.filterTag();
    const newName = this.renameInput.value;
    this.closeRenameForm();
    if (!name) return;
    const renamed = await itemTags.rename(name, newName);
    if (renamed && renamed !== name) {
      groupData.applyCategoryFilter(TAG_FILTER_PREFIX + renamed);
      this.renderTagOptions();
      this.applyCategoryFilter(TAG_FILTER_PREFIX + renamed);
    }
  }

  handleTagsUpdated() {
    const filter = groupData.categoryFilter;
    this.renderTagOptions();
    if (filter.startsWith(TAG_FILTER_PREFIX) && !itemTags.tags.has(filter.slice(TAG_FILTER_PREFIX.length))) {
      // The tag was deleted or renamed away.
      this.categoryFilter.value = "@ALL";
      this.applyCategoryFilter("@ALL");
    } else {
      // Filter again, since the tag's items may have changed, and redraw the
      // cards so their tag labels are current.
      this.applyCategoryFilter(filter);
    }
    if (!this.tagPopover.hidden) this.renderTagPopover();
  }

  handleTagButtonClick(evt) {
    const button = evt.target.closest(".inventory-item__tag-button");
    if (!button) return;
    const card = button.closest("inventory-item");
    this.tagPopoverItemId = Number(card.getAttribute("item-id"));
    this.tagPopoverItemName = card.querySelector(".inventory-item__name")?.textContent.trim() || "";
    this.tagPopoverInput.value = "";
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

  // The item's tags come first, then the rest; typing in the box narrows
  // the list.
  renderTagPopover() {
    const id = this.tagPopoverItemId;
    this.tagPopover.querySelector(".items-page__tag-popover-title").textContent = this.tagPopoverItemName;
    const names = itemTags.names();
    const ordered = [...names.filter((n) => itemTags.has(n, id)), ...names.filter((n) => !itemTags.has(n, id))];
    this.tagPopoverList.innerHTML = ordered.length
      ? ordered
          .map(
            // The site styles checkboxes through the label right after them.
            (name, i) =>
              `<div data-name="${escape(
                name.toLowerCase()
              )}"><input type="checkbox" id="tag-popover-${i}" data-tag="${escape(name)}" ${
                itemTags.has(name, id) ? "checked" : ""
              }/><label for="tag-popover-${i}">${escape(name)}</label></div>`
          )
          .join("")
      : "<span>No tags yet. Make one below.</span>";
    this.filterTagPopover();
    this.tagPopoverStatus.textContent =
      itemTags.error ||
      (itemTags.shared ? "Tags are shared with your whole group." : "Tags are saved in this browser only.");
  }

  filterTagPopover() {
    const query = this.tagPopoverInput.value.trim().toLowerCase();
    for (const row of this.tagPopoverList.querySelectorAll("[data-name]")) {
      row.hidden = query !== "" && !row.dataset.name.includes(query);
    }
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
    this.connectTags();
    this.maybeMakeAlchablesTag();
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
