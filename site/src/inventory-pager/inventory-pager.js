import { BaseElement } from "../base-element/base-element";
import { groupData } from "../data/group-data";
import quickselect from "../quick-select";
import { ALCHABLES_TAG, BEST_IN_SLOT, ITEM_CATEGORIES, pickAlchables } from "../data/item-category";
import { Item } from "../data/item";
import { api } from "../data/api";
import { itemTags, TAG_FILTER_PREFIX } from "../data/item-tags";
import { categoryEdits, EDITABLE_SUBCATEGORIES } from "../data/category-edits";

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
    this.subcategoryFilter = document.querySelector(".items-page__subcategory-filter");
    this.subcategoryContainer = document.querySelector(".items-page__subcategory-container");
    const [category] = groupData.categoryFilter.split("/");
    this.tagOptions = document.querySelector(".items-page__tag-options");
    this.categoryOptions = document.querySelector(".items-page__category-options");
    this.renderCategoryOptions();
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
    this.deleteTagButton = document.querySelector(".items-page__delete-tag");
    this.renameButton = document.querySelector(".items-page__rename");
    this.renameForm = document.querySelector(".items-page__rename-form");
    this.renameInput = document.querySelector(".items-page__rename-input");
    this.resetCategoryButton = document.querySelector(".items-page__reset-category");
    this.filterError = document.querySelector(".items-page__filter-error");
    this.tagPopoverCategories = document.querySelector(".items-page__tag-popover-categories");
    this.tagPopoverAddCategory = document.querySelector(".items-page__tag-popover-add-category");
    this.tagPopover = document.querySelector(".items-page__tag-popover");
    this.tagPopoverList = document.querySelector(".items-page__tag-popover-list");
    this.tagPopoverInput = document.querySelector(".items-page__tag-popover-input");
    this.tagPopoverStatus = document.querySelector(".items-page__tag-popover-status");
    this.eventListener(this.pageTarget, "click", this.handleTagButtonClick.bind(this));
    this.eventListener(this.deleteTagButton, "click", this.handleDeleteTag.bind(this));
    this.eventListener(this.tagPopoverList, "change", this.handleTagToggle.bind(this));
    this.eventListener(this.tagPopoverCategories, "change", this.handleCategoryToggle.bind(this));
    this.eventListener(this.tagPopoverAddCategory, "change", this.handleAddCategory.bind(this));
    this.eventListener(this.renameButton, "click", this.handleRenameClick.bind(this));
    this.eventListener(this.renameForm, "submit", this.handleRename.bind(this), { passive: false });
    this.eventListener(document.querySelector(".items-page__rename-cancel"), "click", () => this.closeRenameForm());
    this.eventListener(this.resetCategoryButton, "click", this.handleResetCategory.bind(this));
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
    this.subscribe("category-edits-updated", this.handleCategoryEditsUpdated.bind(this));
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
        .then(() => this.maybeMakeAlchablesTag());
      categoryEdits.connect({
        load: () => api.getCategoryEdits(),
        save: (edit) => api.setCategoryEdit(edit),
        remove: (key) => api.deleteCategoryEdit(key),
      });
    }
  }

  // A group without an Alchables tag gets one, once, holding the items that
  // are worth alching right now (see pickAlchables). After that it is a
  // normal tag. Remembered per browser so a deleted tag stays deleted.
  // The demo has no group name, so its tags live in this browser under "@EXAMPLE".
  tagsGroup() {
    return api.groupName || (api.exampleDataEnabled ? "@EXAMPLE" : null);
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

  renderCategoryOptions() {
    this.categoryOptions.innerHTML = ITEM_CATEGORIES.map(
      ({ key }) => `<option value="${key}">${escape(categoryEdits.label(key))}</option>`
    ).join("");
  }

  renderTagOptions() {
    const names = itemTags.names();
    this.tagOptions.innerHTML = names.length
      ? names.map((name) => `<option value="${escape(TAG_FILTER_PREFIX + name)}">${escape(name)}</option>`).join("")
      : '<option disabled value="">No tags yet: use "+ Tag" on an item</option>';
  }

  // What the Rename, Reset and Delete buttons act on: the tag or category
  // that is the current filter.
  filterTarget() {
    const filter = groupData.categoryFilter;
    if (filter === "@ALL") return null;
    if (filter.startsWith(TAG_FILTER_PREFIX)) return { tag: filter.slice(TAG_FILTER_PREFIX.length) };
    return { category: filter };
  }

  // Rename shows for any tag or category, Delete for tags, and Reset for a
  // category the group has changed. Delete and Reset ask to confirm.
  renderFilterActions() {
    const target = this.filterTarget();
    this.renameButton.hidden = !target || !this.renameForm.hidden;
    this.deleteTagButton.hidden = !target?.tag;
    this.deleteTagButton.dataset.confirm = "";
    this.deleteTagButton.textContent = "Delete tag";
    this.resetCategoryButton.hidden = !target?.category || !categoryEdits.isEdited(target.category);
    this.resetCategoryButton.dataset.confirm = "";
    this.resetCategoryButton.textContent = "Reset to default";
    this.resetCategoryButton.title = "Put back the items and name this category ships with";
    const error = target?.tag ? itemTags.error : categoryEdits.error;
    this.filterError.hidden = !error;
    this.filterError.textContent = error || "";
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

  handleResetCategory() {
    const target = this.filterTarget();
    if (!target?.category) return;
    if (!this.resetCategoryButton.dataset.confirm) {
      this.resetCategoryButton.dataset.confirm = "1";
      this.resetCategoryButton.textContent = "Reset for everyone? Click again";
      return;
    }
    categoryEdits.reset(target.category);
  }

  handleRenameClick() {
    const target = this.filterTarget();
    if (!target) return;
    this.renameInput.value = target.tag || categoryEdits.label(target.category);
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
    const target = this.filterTarget();
    const name = this.renameInput.value;
    this.closeRenameForm();
    if (target?.category) {
      categoryEdits.rename(target.category, name);
    } else if (target?.tag) {
      const renamed = await itemTags.rename(target.tag, name);
      if (renamed && renamed !== target.tag) {
        this.renderTagOptions();
        this.categoryFilter.value = TAG_FILTER_PREFIX + renamed;
        this.applyCategoryFilter(TAG_FILTER_PREFIX + renamed);
      }
    }
  }

  handleCategoryEditsUpdated() {
    const filter = groupData.categoryFilter;
    this.renderCategoryOptions();
    if (!filter.startsWith(TAG_FILTER_PREFIX)) {
      this.categoryFilter.value = filter.split("/")[0];
      this.updateSubcategoryOptions(filter);
    }
    // Membership may have changed, so filter again and redraw the cards.
    this.applyCategoryFilter(filter);
    if (!this.tagPopover.hidden) this.renderTagPopover();
  }

  handleTagsUpdated() {
    const filter = groupData.categoryFilter;
    this.renderTagOptions();
    this.renderFilterActions();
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
    const id = this.tagPopoverItemId;
    this.renderPopoverCategories(id);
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
      categoryEdits.error ||
      (itemTags.shared
        ? "Tags and category changes are shared with your whole group."
        : "Tags and category changes are saved in this browser only.");
  }

  // The item's subcategories, ticked, and a list to add it to another one.
  renderPopoverCategories(id) {
    const keys = Item.categoriesOf(id).filter((key) => EDITABLE_SUBCATEGORIES.has(key));
    const fullLabel = (key) => `${categoryEdits.label(key.split("/")[0])}: ${categoryEdits.label(key)}`;
    this.tagPopoverCategories.innerHTML = keys.length
      ? keys
          .map(
            (key, i) =>
              `<div><input type="checkbox" checked id="category-popover-${i}" data-category="${escape(
                key
              )}"/><label for="category-popover-${i}">${escape(fullLabel(key))}</label></div>`
          )
          .join("")
      : "<span>Not in any category.</span>";
    const groups = ITEM_CATEGORIES.map((category) => {
      const options = category.subs
        .filter((sub) => EDITABLE_SUBCATEGORIES.has(sub.key) && !keys.includes(sub.key))
        .map((sub) => `<option value="${escape(sub.key)}">${escape(categoryEdits.label(sub.key))}</option>`)
        .join("");
      return options ? `<optgroup label="${escape(categoryEdits.label(category.key))}">${options}</optgroup>` : "";
    });
    this.tagPopoverAddCategory.innerHTML = `<option value="">Add to a category…</option>${groups.join("")}`;
  }

  setItemCategory(key, member) {
    const id = this.tagPopoverItemId;
    categoryEdits.setMember(key, id, member, Item.defaultCategoriesOf(id).includes(key));
  }

  handleCategoryToggle(evt) {
    const box = evt.target.closest("input[data-category]");
    if (box) this.setItemCategory(box.dataset.category, box.checked);
  }

  handleAddCategory() {
    const key = this.tagPopoverAddCategory.value;
    if (key) this.setItemCategory(key, true);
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
      `<option value="@ALL">All ${escape(categoryEdits.label(category.key))}</option>`,
      ...category.subs.map(({ key }) => `<option value="${key}">${escape(categoryEdits.label(key))}</option>`),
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
