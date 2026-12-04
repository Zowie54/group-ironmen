import { pubsub } from "./pubsub";

// Tags the group makes itself ("keep for Inferno", "sell"...) and puts on
// items from the Items page. Shared by the whole group through the server
// (/item-tags). When the server doesn't support that (the demo, or an older
// server such as groupiron.men today), they are saved in this browser.

const STORAGE_KEY = "itemTags";

export const MAX_TAG_NAME_LENGTH = 40;

export const TAG_FILTER_PREFIX = "tag:";

export const normalizeTagName = (name) =>
  (name || "").split(/\s+/).filter(Boolean).join(" ").slice(0, MAX_TAG_NAME_LENGTH);

export class ItemTags {
  constructor(store = typeof localStorage === "undefined" ? null : localStorage) {
    this.store = store;
    this.backend = null;
    this.shared = false;
    this.error = null;
    this.tags = this.loadLocal();
  }

  // backend: { load: async () => ({ tags }) | null, save: async ({ name, item_ids }), remove: async (name) }
  async connect(backend) {
    this.backend = backend;
    try {
      const result = await backend.load();
      if (result === null) {
        this.shared = false;
        this.tags = this.loadLocal();
      } else {
        this.shared = true;
        this.tags = ItemTags.fromList(result.tags || []);
      }
      this.error = null;
    } catch (err) {
      console.warn("Could not load the group's item tags", err);
      this.shared = false;
      this.error = "Couldn't load the group's tags, so this browser's tags are shown.";
      this.tags = this.loadLocal();
    }
    this.connected = true;
    this.publish();
  }

  static fromList(list) {
    const tags = new Map();
    for (const { name, item_ids: ids } of list) {
      if (typeof name === "string" && Array.isArray(ids)) tags.set(name, new Set(ids.map(Number)));
    }
    return tags;
  }

  toList() {
    return [...this.tags].map(([name, ids]) => ({ name, item_ids: [...ids].sort((a, b) => a - b) }));
  }

  loadLocal() {
    try {
      const saved = JSON.parse(this.store?.getItem(STORAGE_KEY));
      if (Array.isArray(saved)) return ItemTags.fromList(saved);
    } catch (err) {
      // Nothing saved or unreadable.
    }
    return new Map();
  }

  saveLocal() {
    try {
      this.store?.setItem(STORAGE_KEY, JSON.stringify(this.toList()));
    } catch (err) {
      console.warn("Could not save item tags", err);
    }
  }

  publish() {
    pubsub.publish("item-tags-updated", this.tags);
  }

  names() {
    return [...this.tags.keys()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }

  has(name, itemId) {
    return this.tags.get(name)?.has(Number(itemId)) || false;
  }

  tagsFor(itemId) {
    return this.names().filter((name) => this.has(name, itemId));
  }

  // Finds an existing tag whatever its case, so "Sell" and "sell" are one tag.
  find(name) {
    const lower = normalizeTagName(name).toLowerCase();
    return this.names().find((n) => n.toLowerCase() === lower);
  }

  async saveTag(name, ids) {
    const previous = this.tags.get(name);
    this.tags.set(name, ids);
    this.error = null;
    this.publish();
    if (!this.shared || !this.backend) {
      this.saveLocal();
      return;
    }
    try {
      await this.backend.save({ name, item_ids: [...ids].sort((a, b) => a - b) });
    } catch (err) {
      console.warn("Could not save the tag for the group", err);
      if (previous) this.tags.set(name, previous);
      else this.tags.delete(name);
      this.error = "Couldn't save the change for the group. Try again.";
      this.publish();
    }
  }

  // Creates the tag if needed and puts the item on it. Returns the tag's name.
  async create(name, itemId = null) {
    const existing = this.find(name);
    const tagName = existing || normalizeTagName(name);
    if (!tagName) return null;
    const ids = new Set(this.tags.get(tagName) || []);
    if (itemId !== null) ids.add(Number(itemId));
    await this.saveTag(tagName, ids);
    return tagName;
  }

  setTagged(name, itemId, tagged) {
    const ids = new Set(this.tags.get(name) || []);
    if (tagged) ids.add(Number(itemId));
    else ids.delete(Number(itemId));
    return this.saveTag(name, ids);
  }

  // Renames by saving the items under the new name, then deleting the old
  // tag. Returns the new name, or null when the name is empty or taken.
  async rename(name, newName) {
    const ids = this.tags.get(name);
    const target = normalizeTagName(newName);
    if (!ids || !target) return null;
    if (target === name) return name;
    const existing = this.find(target);
    if (existing && existing !== name) {
      this.error = `There is already a tag called "${existing}".`;
      this.publish();
      return null;
    }
    await this.saveTag(target, new Set(ids));
    if (!this.tags.has(target)) return null;
    await this.deleteTag(name);
    return target;
  }

  async deleteTag(name) {
    const previous = this.tags.get(name);
    if (!previous) return;
    this.tags.delete(name);
    this.error = null;
    this.publish();
    if (!this.shared || !this.backend) {
      this.saveLocal();
      return;
    }
    try {
      await this.backend.remove(name);
    } catch (err) {
      console.warn("Could not delete the tag for the group", err);
      this.tags.set(name, previous);
      this.error = "Couldn't delete the tag for the group. Try again.";
      this.publish();
    }
  }
}

export const itemTags = new ItemTags();
