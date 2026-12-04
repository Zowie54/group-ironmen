import { describe, expect, it } from "vitest";
import { GroupData } from "../src/data/group-data";
import { ItemTags, itemTags, normalizeTagName } from "../src/data/item-tags";

const memoryStore = () => {
  const data = {};
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) };
};

describe("item tags", () => {
  it("cleans up tag names", () => {
    expect(normalizeTagName("  Keep   for Inferno ")).toBe("Keep for Inferno");
    expect(normalizeTagName("x".repeat(50))).toHaveLength(40);
  });

  it("creates tags and puts items on them, in the browser when not shared", async () => {
    const store = memoryStore();
    const tags = new ItemTags(store);
    await tags.connect({ load: async () => null });
    expect(tags.shared).toBe(false);

    await tags.create("Sell", 4151);
    await tags.create("sell", 995); // same tag, whatever the case
    await tags.create("Keep", 4151);
    expect(tags.names()).toEqual(["Keep", "Sell"]);
    expect(tags.tagsFor(4151)).toEqual(["Keep", "Sell"]);
    expect(tags.has("Sell", 995)).toBe(true);

    await tags.setTagged("Sell", 4151, false);
    expect(tags.tagsFor(4151)).toEqual(["Keep"]);

    await tags.deleteTag("Keep");
    expect(new ItemTags(store).names()).toEqual(["Sell"]);
  });

  it("renames a tag, but not onto another tag's name", async () => {
    const tags = new ItemTags(memoryStore());
    await tags.connect({ load: async () => null });
    await tags.create("Sell", 4151);
    await tags.create("Keep", 995);
    expect(await tags.rename("Sell", "  To sell ")).toBe("To sell");
    expect(tags.names()).toEqual(["Keep", "To sell"]);
    expect(tags.has("To sell", 4151)).toBe(true);
    expect(await tags.rename("To sell", "keep")).toBe(null);
    expect(tags.error).toMatch(/already a tag/);
    expect(tags.names()).toEqual(["Keep", "To sell"]);
  });

  it("saves to the group when shared", async () => {
    const saved = [];
    const removed = [];
    const tags = new ItemTags(memoryStore());
    await tags.connect({
      load: async () => ({ tags: [{ name: "Sell", item_ids: [995] }] }),
      save: async (tag) => saved.push(tag),
      remove: async (name) => removed.push(name),
    });
    expect(tags.shared).toBe(true);
    await tags.setTagged("Sell", 4151, true);
    expect(saved).toEqual([{ name: "Sell", item_ids: [995, 4151] }]);
    await tags.deleteTag("Sell");
    expect(removed).toEqual(["Sell"]);
  });

  it("undoes a change the group save rejected", async () => {
    const tags = new ItemTags(memoryStore());
    await tags.connect({
      load: async () => ({ tags: [] }),
      save: async () => {
        throw new Error("HTTP 500");
      },
    });
    await tags.create("Sell", 4151);
    expect(tags.names()).toEqual([]);
    expect(tags.error).toMatch(/Couldn't save/);
  });

  it("filters group items by tag", async () => {
    await itemTags.connect({ load: async () => ({ tags: [{ name: "Sell", item_ids: [4151] }] }) });
    const groupData = new GroupData();
    groupData.applyCategoryFilter("tag:Sell");
    expect(groupData.shouldItemBeVisible({ id: 4151, name: "Abyssal whip", quantities: { a: 1 } }, [""], "@ALL")).toBe(
      true
    );
    expect(groupData.shouldItemBeVisible({ id: 995, name: "Coins", quantities: { a: 1 } }, [""], "@ALL")).toBe(false);
  });
});
