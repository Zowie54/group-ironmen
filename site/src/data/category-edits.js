import { pubsub } from "./pubsub";
import { BEST_IN_SLOT, ITEM_CATEGORIES } from "./item-category";
import { normalizeTagName } from "./item-tags";

// The group's changes to the built-in categories, which makes every
// category and subcategory work like a tag: items can be added to or taken
// out of a subcategory, and any category can be renamed. The site ships the
// default lists (public/data/item_categories.json); only the differences
// are kept here. Shared by the whole group through the server
// (/category-edits), or saved in this browser when the server doesn't
// support that (the demo, or an older server such as groupiron.men today).

const STORAGE_KEY = "categoryEdits";

const DEFAULT_LABELS = new Map(
  ITEM_CATEGORIES.flatMap((category) => [
    [category.key, category.label],
    ...category.subs.map((sub) => [sub.key, sub.label]),
  ])
);

// Subcategories whose items can be changed. Best in slot is worked out from
// what the group owns, so it can only be renamed.
export const EDITABLE_SUBCATEGORIES = new Set(
  ITEM_CATEGORIES.flatMap((category) => category.subs.map((sub) => sub.key)).filter((key) => key !== BEST_IN_SLOT)
);

const emptyEdit = () => ({ label: null, added: new Set(), removed: new Set() });

const isEmpty = (edit) => !edit.label && edit.added.size === 0 && edit.removed.size === 0;

export class CategoryEdits {
  constructor(store = typeof localStorage === "undefined" ? null : localStorage) {
    this.store = store;
    this.backend = null;
    this.shared = false;
    this.connected = false;
    this.error = null;
    this.setEdits(this.loadLocal());
  }

  // backend: { load: async () => ({ edits }) | null, save: async (edit), remove: async (key) }
  async connect(backend) {
    this.backend = backend;
    try {
      const result = await backend.load();
      if (result === null) {
        this.shared = false;
        this.setEdits(this.loadLocal());
      } else {
        this.shared = true;
        this.setEdits(CategoryEdits.fromList(result.edits || []));
      }
      this.error = null;
    } catch (err) {
      console.warn("Could not load the group's category changes", err);
      this.shared = false;
      this.error = "Couldn't load the group's category changes, so this browser's are shown.";
      this.setEdits(this.loadLocal());
    }
    this.connected = true;
    this.publish();
  }

  static fromList(list) {
    const edits = new Map();
    for (const { key, label, added, removed } of list) {
      if (!DEFAULT_LABELS.has(key)) continue;
      edits.set(key, {
        label: typeof label === "string" && label ? label : null,
        added: new Set((Array.isArray(added) ? added : []).map(Number)),
        removed: new Set((Array.isArray(removed) ? removed : []).map(Number)),
      });
    }
    return edits;
  }

  static toEntry(key, edit) {
    const sorted = (ids) => [...ids].sort((a, b) => a - b);
    return { key, label: edit.label, added: sorted(edit.added), removed: sorted(edit.removed) };
  }

  toList() {
    return [...this.edits].map(([key, edit]) => CategoryEdits.toEntry(key, edit));
  }

  setEdits(edits) {
    this.edits = edits;
    // Item id -> keys it was added to, so applying edits per item is quick.
    this.addedById = new Map();
    for (const [key, edit] of edits) {
      for (const id of edit.added) {
        if (!this.addedById.has(id)) this.addedById.set(id, []);
        this.addedById.get(id).push(key);
      }
    }
  }

  loadLocal() {
    try {
      const saved = JSON.parse(this.store?.getItem(STORAGE_KEY));
      if (Array.isArray(saved)) return CategoryEdits.fromList(saved);
    } catch (err) {
      // Nothing saved or unreadable.
    }
    return new Map();
  }

  saveLocal() {
    try {
      this.store?.setItem(STORAGE_KEY, JSON.stringify(this.toList()));
    } catch (err) {
      console.warn("Could not save category changes", err);
    }
  }

  publish() {
    pubsub.publish("category-edits-updated", this.edits);
  }

  defaultLabel(key) {
    return DEFAULT_LABELS.get(key) || key;
  }

  label(key) {
    return this.edits.get(key)?.label || this.defaultLabel(key);
  }

  isEdited(key) {
    return this.edits.has(key);
  }

  // The item's category keys after the group's changes, from its default keys.
  apply(itemId, defaultKeys) {
    const id = Number(itemId);
    const keys = defaultKeys.filter((key) => !this.edits.get(key)?.removed.has(id));
    for (const key of this.addedById.get(id) || []) {
      if (!keys.includes(key)) keys.push(key);
    }
    return keys;
  }

  // Puts the item in the subcategory or takes it out. inDefault says whether
  // the shipped list has it, so only the difference is stored.
  setMember(key, itemId, member, inDefault) {
    if (!EDITABLE_SUBCATEGORIES.has(key)) return Promise.resolve();
    const id = Number(itemId);
    const current = this.edits.get(key) || emptyEdit();
    const edit = { label: current.label, added: new Set(current.added), removed: new Set(current.removed) };
    edit.added.delete(id);
    edit.removed.delete(id);
    if (member && !inDefault) edit.added.add(id);
    if (!member && inDefault) edit.removed.add(id);
    return this.save(key, edit);
  }

  rename(key, label) {
    if (!DEFAULT_LABELS.has(key)) return Promise.resolve();
    const name = normalizeTagName(label);
    const current = this.edits.get(key) || emptyEdit();
    const edit = { ...current, label: name && name !== this.defaultLabel(key) ? name : null };
    return this.save(key, edit);
  }

  // Back to the shipped items and name.
  reset(key) {
    return this.save(key, emptyEdit());
  }

  async save(key, edit) {
    const previous = this.edits.get(key);
    const next = new Map(this.edits);
    if (isEmpty(edit)) next.delete(key);
    else next.set(key, edit);
    this.setEdits(next);
    this.error = null;
    this.publish();
    if (!this.shared || !this.backend) {
      this.saveLocal();
      return;
    }
    try {
      if (isEmpty(edit)) await this.backend.remove(key);
      else await this.backend.save(CategoryEdits.toEntry(key, edit));
    } catch (err) {
      console.warn("Could not save the category change for the group", err);
      const restored = new Map(this.edits);
      if (previous) restored.set(key, previous);
      else restored.delete(key);
      this.setEdits(restored);
      this.error = "Couldn't save the change for the group. Try again.";
      this.publish();
    }
  }
}

export const categoryEdits = new CategoryEdits();
