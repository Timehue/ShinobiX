import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCHEMATIC_ARMOR } from "../../../shared/schematic-roll";
import { TIMBER_NODES } from "../../../shared/resource-nodes";
import { isNodeApproachTile } from "../../../api/_npc-roam";
import { starterItems } from "../data/starter-items";
import { equipSlotForItem } from "./equipment";
import { isArmorOrGloveItem, itemDisplayName } from "./items";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("schematic-built gear in the client", () => {
    it("wears every built pair of gloves in the gloves slot, never the weapon hand", () => {
        let checked = 0;
        for (const [tier, table] of Object.entries(SCHEMATIC_ARMOR)) {
            for (const looks of [table.looks, ...table.specials.map((special) => special.looks)]) {
                if (!looks.hand) continue;
                const look = starterItems.find((item) => item.id === looks.hand);
                assert.ok(look, looks.hand);
                assert.equal(equipSlotForItem({ slot: "hand", name: look.name }), "gloves", `${tier}: ${look.name}`);
                assert.ok(isArmorOrGloveItem({ ...look, slot: "hand", armorQuality: undefined }), look.name);
                checked += 1;
            }
        }
        assert.equal(checked, 7, "rare, epic and the five legendary sets with gloves");
    });

    it("prices a built piece by its tier before the named gear price, as the server does", () => {
        const source = read("../screens/Inventory.tsx");
        const start = source.indexOf("function sellValueForItem");
        const minted = source.indexOf("SCHEMATIC_GEAR_SELL_RYO[minted.tier]", start);
        const named = source.indexOf("return NAMED_GEAR_SELL_RYO", start);
        assert.ok(start > 0 && minted > start && named > minted);
    });

    it("keeps the definition of a finished build, so the bag can show it at once", () => {
        assert.match(read("../components/SchematicForge.tsx"), /onBuilt\(result\.character, result\._saveVersion, result\.item \?\? null\)/);
        const hub = read("../screens/CentralHub.tsx");
        assert.equal(hub.split("onBuilt={keepSchematicBuild}").length, 3);
        assert.match(hub, /keepSchematicBuild = [\s\S]{0,200}setCreatorItems/);
    });
});

describe("trees", () => {
    it("keeps NPCs off every tile a player fells from", () => {
        for (const node of TIMBER_NODES) assert.ok(isNodeApproachTile(node.sector, node.approach), node.id);
    });
});

it('a named weapon called Handwraps stays a weapon', () => {
    assert.equal(equipSlotForItem({ slot: 'hand', name: 'Dragon Handwraps', weaponEp: 170 }), 'hand');
    assert.equal(equipSlotForItem({ slot: 'hand', name: 'Rare Handwraps' }), 'gloves');
    // Unchanged: these names have always meant gloves.
    assert.equal(equipSlotForItem({ slot: 'hand', name: 'Iron Gauntlet', weaponEp: 170 }), 'gloves');
});

it('a forged piece with no definition here is named by tier and kind, never by its id', () => {
    assert.equal(itemDisplayName('forged-epic-armor-0123456789abcdef0123456789abcdef', []), 'Epic armor');
    assert.equal(itemDisplayName('named-weapon-123456781234123412341234567890ab', []), 'Named weapon');
    assert.equal(itemDisplayName('unknown-thing', []), 'unknown-thing');
});
