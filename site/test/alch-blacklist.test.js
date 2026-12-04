import { describe, expect, it } from "vitest";
import { AlchBlacklist, DEFAULT_ALCH_BLACKLIST } from "../src/data/alch-blacklist";

const memoryStore = () => {
  const data = {};
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) };
};

describe("alchables blacklist", () => {
  it("starts with the defaults and matches parts of names", () => {
    const list = new AlchBlacklist(memoryStore());
    expect(list.entries).toEqual(DEFAULT_ALCH_BLACKLIST);
    expect(list.matches("Dragon cannonball")).toBe(true);
    expect(list.matches("Amethyst arrow(p++)")).toBe(true);
    expect(list.matches("Oak repair kit")).toBe(true);
    expect(list.matches("Rune platebody")).toBe(false);
  });

  it("saves in the browser when the server can't share it", async () => {
    const store = memoryStore();
    const list = new AlchBlacklist(store);
    await list.connect({ load: async () => null, save: async () => ({}) });
    expect(list.shared).toBe(false);
    await list.add("  Rune Platebody ");
    expect(list.matches("Rune platebody")).toBe(true);
    expect(new AlchBlacklist(store).entries).toContain("rune platebody");
    await list.reset();
    expect(list.entries).toEqual(DEFAULT_ALCH_BLACKLIST);
  });

  it("uses and saves the group's shared list", async () => {
    let saved = null;
    const backend = {
      load: async () => ({ entries: ["cannonball"] }),
      save: async (entries) => {
        saved = entries;
        return { entries };
      },
    };
    const list = new AlchBlacklist(memoryStore());
    await list.connect(backend);
    expect(list.shared).toBe(true);
    expect(list.entries).toEqual(["cannonball"]);
    await list.remove("cannonball");
    expect(saved).toEqual([]);
    expect(list.matches("Dragon cannonball")).toBe(false);
  });

  it("uses the defaults for a group that never saved a list", async () => {
    const list = new AlchBlacklist(memoryStore());
    await list.connect({ load: async () => ({ entries: null }), save: async () => ({}) });
    expect(list.shared).toBe(true);
    expect(list.entries).toEqual(DEFAULT_ALCH_BLACKLIST);
  });

  it("keeps the old list when the group save fails", async () => {
    const list = new AlchBlacklist(memoryStore());
    await list.connect({
      load: async () => ({ entries: ["cannonball"] }),
      save: async () => {
        throw new Error("HTTP 500");
      },
    });
    await list.add("repair kit");
    expect(list.entries).toEqual(["cannonball"]);
    expect(list.error).toMatch(/Couldn't save/);
  });
});
