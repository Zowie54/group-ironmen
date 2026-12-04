import { pubsub } from "./pubsub";

// Items to leave out of the Alchables filter even when alching pays. Each
// entry hides every item whose name contains it (ignoring case), so
// "cannonball" covers every kind of cannonball. Edited from the Items page.
//
// The list is shared by the whole group through the server
// (/alch-blacklist). When the server doesn't support that (the demo, or an
// older server such as groupiron.men today), it is saved in this browser.
export const DEFAULT_ALCH_BLACKLIST = [
  "amethyst arrow",
  "amethyst broad bolts",
  "amethyst dart",
  "amethyst javelin",
  "cannonball",
  "repair kit",
];

const STORAGE_KEY = "alchBlacklist";

const normalize = (entries) =>
  [...new Set(entries.filter((e) => typeof e === "string").map((e) => e.trim().toLowerCase()))]
    .filter((e) => e.length > 0)
    .sort();

export class AlchBlacklist {
  constructor(store = typeof localStorage === "undefined" ? null : localStorage) {
    this.store = store;
    this.backend = null;
    this.shared = false;
    this.error = null;
    this.entries = this.loadLocal();
  }

  // backend: { load: async () => ({ entries }) | null, save: async (entries) => ({ entries }) }
  async connect(backend) {
    this.backend = backend;
    try {
      const result = await backend.load();
      if (result === null) {
        this.shared = false;
        this.entries = this.loadLocal();
      } else {
        this.shared = true;
        this.entries = Array.isArray(result.entries) ? normalize(result.entries) : [...DEFAULT_ALCH_BLACKLIST];
      }
      this.error = null;
    } catch (err) {
      console.warn("Could not load the group's alchables blacklist", err);
      this.shared = false;
      this.error = "Couldn't load the group's list, so this browser's list is shown.";
      this.entries = this.loadLocal();
    }
    this.publish();
  }

  loadLocal() {
    try {
      const saved = JSON.parse(this.store?.getItem(STORAGE_KEY));
      if (Array.isArray(saved)) return normalize(saved);
    } catch (err) {
      // Nothing saved or unreadable: use the defaults.
    }
    return [...DEFAULT_ALCH_BLACKLIST];
  }

  saveLocal() {
    try {
      this.store?.setItem(STORAGE_KEY, JSON.stringify(this.entries));
    } catch (err) {
      console.warn("Could not save the alchables blacklist", err);
    }
  }

  async setEntries(entries) {
    const previous = this.entries;
    this.entries = normalize(entries);
    this.error = null;
    this.publish();

    if (!this.shared || !this.backend) {
      this.saveLocal();
      return;
    }
    try {
      const result = await this.backend.save(this.entries);
      this.entries = normalize(result.entries || []);
    } catch (err) {
      console.warn("Could not save the group's alchables blacklist", err);
      this.entries = previous;
      this.error = "Couldn't save the change for the group. Try again.";
    }
    this.publish();
  }

  publish() {
    pubsub.publish("alch-blacklist-updated", this.entries);
  }

  matches(name) {
    const lower = (name || "").toLowerCase();
    return this.entries.some((entry) => lower.includes(entry));
  }

  add(text) {
    const entry = (text || "").trim().toLowerCase();
    if (!entry || this.entries.includes(entry)) return Promise.resolve();
    return this.setEntries([...this.entries, entry]);
  }

  remove(entry) {
    return this.setEntries(this.entries.filter((e) => e !== entry));
  }

  reset() {
    return this.setEntries([...DEFAULT_ALCH_BLACKLIST]);
  }
}

export const alchBlacklist = new AlchBlacklist();
