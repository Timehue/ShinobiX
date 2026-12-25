/**
 * The Crafter used to list fixed weapon and rare armor recipes, filtered so the
 * 55 gear step drops (shared/gear-steps.ts) were never offered as payable
 * recipes. Owner ruling 2026-12-23 retired those recipes: that gear is built
 * from a schematic, and the server refuses the old ids (api/craft/_forge.ts).
 *
 * This is a source scan. It fails if a fixed gear recipe list comes back to
 * CentralHub without this guard being rewritten to cover its filter.
 */
import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { starterItems } from "../data/starter-items";
import { isStepItemId } from "../../../shared/gear-steps";
import { isSchematicOnlyGear } from "../../../shared/schematic-roll";

const source = readFileSync(new URL("./CentralHub.tsx", import.meta.url), "utf8");

describe("the Crafter offers no fixed gear recipes", () => {
    it("builds weapons and armor through SchematicForge only", () => {
        assert.doesNotMatch(source, /const craftable(Weapons|Armor) = /, "a fixed gear recipe list is back; it must exclude gear step drops");
        assert.match(source, /<SchematicForge kind="weapon"/);
        assert.match(source, /<SchematicForge kind="armor"/);
    });

    it("every base piece the old lists offered is schematic-only now", () => {
        const weapons = starterItems.filter((item) => item.slot === "hand" && item.weaponEp != null
            && ["rare", "epic", "legendary"].includes(item.rarity) && !isStepItemId(item.id));
        const armor = starterItems.filter((item) => ["body", "head", "waist", "legs", "feet"].includes(item.slot)
            && item.armorQuality && item.rarity === "rare" && !isStepItemId(item.id));
        assert.equal(weapons.length, 15);
        assert.equal(armor.length, 5);
        for (const item of [...weapons, ...armor]) assert.ok(isSchematicOnlyGear(item), `${item.id} can still be forged by recipe`);
    });
});
