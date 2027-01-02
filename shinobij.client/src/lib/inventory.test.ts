import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Character } from "../types/character";
import {
    addItem,
    addItems,
    removeItem,
    countItem,
    itemCountsById,
    ownsItem,
    totalItemCount,
    unifiedItemStacks,
    normalizeInventory,
    isStackableId,
    MAX_ITEM_STACK,
} from "./inventory";
import { ITEM_STACK_KEY_CAP, STACKED_MATERIAL_IDS } from "../../../shared/stacked-materials";

// Minimal character: the helpers only read/write inventory + itemStacks.
function mk(inventory: string[] = [], itemStacks?: { itemId: string; count: number }[]): Character {
    return { inventory, itemStacks } as unknown as Character;
}

// Known ids: a throwable is stackable; an arbitrary gear id is not.
const STACK = "thrown-shuriken";
const SCROLL = "territory-control-scroll";
const GEAR = "iron-sword-test"; // not in stackableItemIds → unique

describe("inventory — classification", () => {
    it("knows stackable vs unique ids", () => {
        assert.equal(isStackableId(STACK), true);
        assert.equal(isStackableId(SCROLL), true);
        assert.equal(isStackableId(GEAR), false);
    });

    it("the Rejuvenation Potion stacks high and depletes one per use", () => {
        // Stacks like other consumables (counted itemStacks, not one slot each).
        assert.equal(isStackableId("potion-rejuvenation"), true);
        let c = addItem(mk(), "potion-rejuvenation", 9);
        assert.equal(countItem(c, "potion-rejuvenation"), 9);
        // Two in-battle sips (the per-fight cap) each remove one from the supply.
        c = removeItem(c, "potion-rejuvenation", 1);
        c = removeItem(c, "potion-rejuvenation", 1);
        assert.equal(countItem(c, "potion-rejuvenation"), 7);
    });
});

describe("inventory — addItem routing", () => {
    it("routes stackables into itemStacks (one entry, summed count)", () => {
        let c = mk();
        c = addItem(c, STACK, 3);
        c = addItem(c, STACK, 2);
        assert.deepEqual(c.inventory, []);
        assert.deepEqual(c.itemStacks, [{ itemId: STACK, count: 5 }]);
        assert.equal(countItem(c, STACK), 5);
    });

    it("routes uniques into the inventory array", () => {
        let c = mk();
        c = addItem(c, GEAR, 1);
        assert.deepEqual(c.inventory, [GEAR]);
        assert.deepEqual(c.itemStacks ?? [], []); // unique add leaves stacks untouched
        assert.equal(countItem(c, GEAR), 1);
    });

    it("addItems mixes both stores", () => {
        const c = addItems(mk(), [GEAR, STACK, STACK, SCROLL]);
        assert.equal(countItem(c, GEAR), 1);
        assert.equal(countItem(c, STACK), 2);
        assert.equal(countItem(c, SCROLL), 1);
        assert.equal(c.inventory!.length, 1); // only the unique
    });
});

describe("inventory — removeItem", () => {
    it("drains the counted stack and deletes a zeroed key", () => {
        let c = addItem(mk(), STACK, 2);
        c = removeItem(c, STACK, 1);
        assert.deepEqual(c.itemStacks, [{ itemId: STACK, count: 1 }]);
        c = removeItem(c, STACK, 5); // remove more than owned
        assert.deepEqual(c.itemStacks, []);
        assert.equal(countItem(c, STACK), 0);
    });

    it("removes a unique from the array", () => {
        let c = mk([GEAR, GEAR]);
        c = removeItem(c, GEAR, 1);
        assert.deepEqual(c.inventory, [GEAR]);
    });

    it("drains a stackable that straddles BOTH stores (mid-migration)", () => {
        // legacy copy in inventory[] + counted copies in itemStacks
        const c = mk([STACK], [{ itemId: STACK, count: 2 }]);
        assert.equal(countItem(c, STACK), 3);
        const after = removeItem(c, STACK, 3);
        assert.equal(countItem(after, STACK), 0);
        assert.deepEqual(after.inventory, []);
        assert.deepEqual(after.itemStacks, []);
    });
});

describe("inventory — counts & display", () => {
    it("ownsItem / totalItemCount span both stores", () => {
        const c = mk([GEAR], [{ itemId: STACK, count: 4 }]);
        assert.equal(ownsItem(c, GEAR), true);
        assert.equal(ownsItem(c, STACK), true);
        assert.equal(ownsItem(c, "nope"), false);
        assert.equal(totalItemCount(c), 5);
    });

    it("itemCountsById answers exactly what countItem answers, for every id", () => {
        // The Shop and Pet Yard read per-row counts from this map, so it must
        // agree with countItem on every awkward shape a save can carry:
        // duplicate uniques, a stackable straddling both stores, duplicate /
        // zero / negative / fractional / non-numeric / over-cap stack entries,
        // a stack with no itemId, and no itemStacks array at all.
        const fixtures: Character[] = [
            mk(),
            mk([GEAR, GEAR, STACK, SCROLL, ""]),
            mk([STACK], [{ itemId: STACK, count: 2 }]),
            mk([], [
                { itemId: STACK, count: 2 },
                { itemId: STACK, count: 3 },
                { itemId: SCROLL, count: 0 },
                { itemId: "potion-rejuvenation", count: -4 },
                { itemId: "fraction", count: 2.7 },
                { itemId: "garbage", count: "x" as unknown as number },
                { itemId: "", count: 5 },
                { itemId: "over-cap", count: MAX_ITEM_STACK + 50 },
                { itemId: "over-cap", count: 10 },
            ]),
            mk([GEAR, "over-cap"], [{ itemId: "over-cap", count: MAX_ITEM_STACK }]),
            { itemStacks: [{ itemId: STACK, count: 1 }] } as unknown as Character,
        ];
        const ids = [GEAR, STACK, SCROLL, "potion-rejuvenation", "fraction", "garbage", "", "over-cap", "nope"];
        for (const c of fixtures) {
            const counts = itemCountsById(c);
            for (const id of ids) {
                assert.equal(counts.get(id) ?? 0, countItem(c, id), `${id} in ${JSON.stringify(c)}`);
            }
        }
    });

    it("unifiedItemStacks merges both stores", () => {
        const c = mk([GEAR, GEAR], [{ itemId: STACK, count: 3 }]);
        const stacks = unifiedItemStacks(c).sort((a, b) => a.itemId.localeCompare(b.itemId));
        assert.deepEqual(stacks, [
            { itemId: GEAR, count: 2 },
            { itemId: STACK, count: 3 },
        ]);
    });
});

describe("inventory — normalizeInventory (migration)", () => {
    it("moves inline stackables out of inventory[] into itemStacks, keeps uniques", () => {
        const legacy = mk([GEAR, STACK, STACK, SCROLL, GEAR]);
        const norm = normalizeInventory(legacy);
        assert.deepEqual(norm.inventory, [GEAR, GEAR]);
        const stacks = (norm.itemStacks ?? []).sort((a, b) => a.itemId.localeCompare(b.itemId));
        assert.deepEqual(stacks, [
            { itemId: SCROLL, count: 1 },
            { itemId: STACK, count: 2 },
        ]);
    });

    it("is idempotent — re-running changes nothing", () => {
        const once = normalizeInventory(mk([GEAR, STACK, STACK]));
        const twice = normalizeInventory(once);
        assert.deepEqual(twice.inventory, once.inventory);
        assert.deepEqual(twice.itemStacks, once.itemStacks);
    });

    it("is lossless — total count preserved", () => {
        const legacy = mk([GEAR, STACK, STACK, STACK, SCROLL]);
        const before = ["thrown-shuriken", "territory-control-scroll", GEAR]
            .reduce((sum, id) => sum + countItem(legacy, id), 0);
        const after = normalizeInventory(legacy);
        const total = ["thrown-shuriken", "territory-control-scroll", GEAR]
            .reduce((sum, id) => sum + countItem(after, id), 0);
        assert.equal(after.inventory!.length + (after.itemStacks ?? []).reduce((s, x) => s + x.count, 0), 5);
        assert.equal(total, before);
    });

    it("merges inline copies with pre-existing itemStacks counts", () => {
        const mixed = mk([STACK], [{ itemId: STACK, count: 2 }]);
        const norm = normalizeInventory(mixed);
        assert.deepEqual(norm.inventory, []);
        assert.deepEqual(norm.itemStacks, [{ itemId: STACK, count: 3 }]);
    });

    it("folds hunt materials and the Weekly Boss Core into stacks on load (owner ruling A12)", () => {
        for (const id of STACKED_MATERIAL_IDS) assert.equal(isStackableId(id), true, id);
        const legacy = mk([GEAR, ...Array(7).fill("hunt-legendary-material"), "weekly-boss-core", ...Array(3).fill("hunt-torn-hide")],
            [{ itemId: "hunt-legendary-material", count: 5 }]);
        let current = normalizeInventory(legacy);
        assert.deepEqual(current.inventory, [GEAR]);
        for (let load = 0; load < 5; load++) current = normalizeInventory(current);
        assert.equal(countItem(current, "hunt-legendary-material"), 12);
        assert.equal(countItem(current, "weekly-boss-core"), 1);
        assert.equal(countItem(current, "hunt-torn-hide"), 3);
        assert.equal(totalItemCount(current), totalItemCount(legacy), "repeated loads never create or drop a unit");
        // A hunt grant on the client lands in the stack too.
        assert.deepEqual(addItem(mk(), "hunt-titan-bone", 2).itemStacks, [{ itemId: "hunt-titan-bone", count: 2 }]);
    });

    it("leaves new items loose when an old save already uses every stack key", () => {
        const rows = Array.from({ length: ITEM_STACK_KEY_CAP }, (_, index) => ({ itemId: "retired-" + index, count: 1 }));
        rows[0] = { itemId: SCROLL, count: 2 };
        const before = mk([STACK, GEAR, SCROLL, STACK], rows);
        const next = normalizeInventory(before);
        assert.deepEqual(next.inventory, [STACK, GEAR, STACK]);
        assert.equal(next.itemStacks?.length, ITEM_STACK_KEY_CAP);
        assert.equal(countItem(next, STACK), 2);
        assert.equal(countItem(next, SCROLL), 3);
        assert.deepEqual(normalizeInventory(next), next);
        assert.equal(before.itemStacks?.[0].count, 2);
    });

    it("keeps a copy that would overflow a full stack in inventory[] instead of clamping it away", () => {
        const full = mk([STACK, STACK], [{ itemId: STACK, count: MAX_ITEM_STACK - 1 }]);
        const norm = normalizeInventory(full);
        assert.deepEqual(norm.inventory, [STACK]);
        assert.deepEqual(norm.itemStacks, [{ itemId: STACK, count: MAX_ITEM_STACK }]);
        assert.equal(countItem(norm, STACK), MAX_ITEM_STACK + 1);
        assert.deepEqual(normalizeInventory(norm), norm);
    });
});

describe("inventory — clamps", () => {
    it("clamps a stack to MAX_ITEM_STACK", () => {
        const c = addItem(mk(), STACK, MAX_ITEM_STACK + 50);
        assert.equal(countItem(c, STACK), MAX_ITEM_STACK);
    });
});

describe("inventory — damaged saves", () => {
    it("keeps real units visible and spendable beside broken copies, including after a reload", () => {
        for (const bad of ["not a count", "Infinity", true, [7], null]) {
            const damaged = mk([STACK], [
                { itemId: STACK, count: bad as unknown as number },
                { itemId: STACK, count: 3 },
            ]);
            assert.equal(countItem(damaged, STACK), 4);
            assert.equal(itemCountsById(damaged).get(STACK), 4);
            assert.deepEqual(unifiedItemStacks(damaged), [{ itemId: STACK, count: 4 }]);
            const loaded = normalizeInventory(damaged);
            assert.equal(countItem(loaded, STACK), 4);
            assert.equal(countItem(removeItem(loaded, STACK), STACK), 3);
        }
    });

    it("ignores a non-finite adjustment without deleting or filling a good stack", () => {
        const c = mk([GEAR], [{ itemId: STACK, count: 5 }]);
        for (const amount of [NaN, Infinity]) {
            assert.deepEqual(addItem(c, STACK, amount), c);
            assert.deepEqual(removeItem(c, STACK, amount), c);
        }
    });
});
