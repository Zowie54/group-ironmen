import { describe, expect, it } from "vitest";
import { GroupData } from "../src/data/group-data";
import { CategoryEdits, categoryEdits, EDITABLE_SUBCATEGORIES } from "../src/data/category-edits";
import { Item } from "../src/data/item";
import { BEST_IN_SLOT } from "../src/data/item-category";

const memoryStore = () => {
  const data = {};
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) };
};

describe("category edits", () => {
  it("adds and removes items, storing only the difference", async () => {
    const store = memoryStore();
    const edits = new CategoryEdits(store);
    await edits.connect({ load: async () => null });

    // 249 ships in herbs; 227 (vial of water) does not.
    await edits.setMember("herblore/herbs", 227, true, false);
    await edits.setMember("herblore/herbs", 249, false, true);
    expect(edits.apply(227, ["other/misc"])).toEqual(["other/misc", "herblore/herbs"]);
    expect(edits.apply(249, ["herblore/herbs"])).toEqual([]);
    expect(edits.toList()).toEqual([{ key: "herblore/herbs", label: null, added: [227], removed: [249] }]);

    // Putting an item back where it ships clears the change.
    await edits.setMember("herblore/herbs", 249, true, true);
    await edits.setMember("herblore/herbs", 227, false, false);
    expect(edits.isEdited("herblore/herbs")).toBe(false);
    expect(new CategoryEdits(store).toList()).toEqual([]);
  });

  it("renames and resets", async () => {
    const edits = new CategoryEdits(memoryStore());
    await edits.connect({ load: async () => null });
    expect(edits.label("gear")).toBe("Gear");
    await edits.rename("gear", "  Equipment ");
    expect(edits.label("gear")).toBe("Equipment");
    await edits.rename("gear", "Gear"); // the default name is no change
    expect(edits.isEdited("gear")).toBe(false);

    await edits.rename("herblore/herbs", "Herbs and unfs");
    await edits.setMember("herblore/herbs", 227, true, false);
    await edits.reset("herblore/herbs");
    expect(edits.label("herblore/herbs")).toBe("Herbs (grimy, clean, unfinished)");
    expect(edits.apply(227, [])).toEqual([]);
  });

  it("keeps Best in slot's items worked out, but lets it be renamed", async () => {
    const edits = new CategoryEdits(memoryStore());
    await edits.connect({ load: async () => null });
    expect(EDITABLE_SUBCATEGORIES.has(BEST_IN_SLOT)).toBe(false);
    await edits.setMember(BEST_IN_SLOT, 4151, true, false);
    expect(edits.isEdited(BEST_IN_SLOT)).toBe(false);
    await edits.rename(BEST_IN_SLOT, "BiS");
    expect(edits.label(BEST_IN_SLOT)).toBe("BiS");
  });

  it("saves to the group when shared, and undoes a failed save", async () => {
    const saved = [];
    const removed = [];
    const edits = new CategoryEdits(memoryStore());
    await edits.connect({
      load: async () => ({ edits: [{ key: "gear", label: "Equipment", added: [], removed: [] }, { key: "nope" }] }),
      save: async (edit) => saved.push(edit),
      remove: async (key) => removed.push(key),
    });
    expect(edits.shared).toBe(true);
    expect(edits.label("gear")).toBe("Equipment");
    expect(edits.isEdited("nope")).toBe(false); // unknown keys are ignored

    await edits.setMember("prayer/bones", 526, false, true);
    expect(saved).toEqual([{ key: "prayer/bones", label: null, added: [], removed: [526] }]);
    await edits.reset("gear");
    expect(removed).toEqual(["gear"]);

    edits.backend.save = async () => {
      throw new Error("offline");
    };
    await edits.setMember("prayer/bones", 532, false, true);
    expect(edits.apply(532, ["prayer/bones"])).toEqual(["prayer/bones"]);
    expect(edits.error).toMatch(/Couldn't save/);
  });

  it("changes which items a category filter shows", async () => {
    Item.setCategories({ "herblore/herbs": [249], "other/misc": [227] });
    const groupData = new GroupData();
    const herb = { id: 249 };
    const vial = { id: 227 };
    expect(groupData.passesCategoryFilter(herb, "herblore")).toBe(true);
    expect(groupData.passesCategoryFilter(vial, "herblore")).toBe(false);

    await categoryEdits.setMember("herblore/herbs", 227, true, false);
    await categoryEdits.setMember("herblore/herbs", 249, false, true);
    expect(groupData.passesCategoryFilter(vial, "herblore/herbs")).toBe(true);
    expect(groupData.passesCategoryFilter(herb, "herblore")).toBe(false);
    expect(Item.category(227)).toBe("other/misc");
    await categoryEdits.reset("herblore/herbs");
    expect(groupData.passesCategoryFilter(herb, "herblore")).toBe(true);
  });
});
